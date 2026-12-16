import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { reopened, toCropProject } from './crop-project-persistence';
import { type PlantingRecord, toPlanting, toPlantingRecord } from './planting-record';
import { GardenUnavailable, SpaceUnavailable } from './space-persistence';
import { removePlantingSuggestions } from './suggestion-links';
import { type CropProject } from '../../features/crop-project';
import { projectWait } from '../../features/plan/crop-project.rule';
import {
  type GardenPlanting,
  type Planting,
  type PlantingInput,
  type PlantingUsage,
} from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

/** The planting is missing or belongs to another garden. */
export class PlantingUnavailable extends Error {}

/** A cleared day before the planting's sowing or planting day. */
export class ClearedBeforeStart extends Error {}

/** A planting's sowing or planting day after the day it was cleared. */
export class DateAfterCleared extends Error {}

@Service()
export class PlantingPersistence {
  private readonly database = inject(HortinisDatabase);

  /** A space's plantings not cleared, in creation order, which UUIDv7 IDs give. */
  async listBySpace(spaceId: HortinisUuid): Promise<Planting[]> {
    const records = await this.database.planting.where('spaceId').equals(spaceId).sortBy('id');
    return records.filter(({ clearedOn }) => !clearedOn).map(toPlanting);
  }

  /**
   * A garden's plantings not cleared, with their space names, by space then planting
   * creation order.
   */
  async listByGarden(gardenId: HortinisUuid): Promise<GardenPlanting[]> {
    const [spaces, plantings] = await Promise.all([
      this.database.space.where('gardenId').equals(gardenId).sortBy('id'),
      this.database.planting
        .where('gardenId')
        .equals(gardenId)
        .filter(({ clearedOn }) => !clearedOn)
        .sortBy('id'),
    ]);
    return spaces.flatMap((space) =>
      plantings
        .filter(({ spaceId }) => spaceId === space.id)
        .map((record) => ({ planting: toPlanting(record), spaceName: space.name })),
    );
  }

  async usage(id: HortinisUuid): Promise<PlantingUsage> {
    const [historyEntries, openTasks] = await Promise.all([
      this.database.activity.where('plantingId').equals(id).count(),
      this.database.task
        .where('plantingId')
        .equals(id)
        .filter((task) => !task.completedOn)
        .count(),
    ]);
    return { historyEntries, openTasks };
  }

  /** Adds a planting once: a retry with the same ID returns the stored planting. */
  async add(gardenId: HortinisUuid, id: HortinisUuid, input: PlantingInput): Promise<Planting> {
    const { garden, space, planting } = this.database;
    return this.database.transaction('rw', garden, space, planting, async () => {
      const existing = await planting.get(id);
      if (existing) {
        return toPlanting(existing);
      }
      await this.requireGarden(gardenId);
      await this.requireSpace(gardenId, input.spaceId);
      const record = toPlantingRecord(id, gardenId, input);
      await planting.add(record);
      return toPlanting(record);
    });
  }

  /**
   * Changes a planting. A new space may be any space of its garden; its work follows it. A
   * cleared planting keeps its cleared day, which its new start may not come after.
   */
  async change(id: HortinisUuid, input: PlantingInput): Promise<Planting> {
    const { garden, space, planting, cropProject } = this.database;
    return this.database.transaction('rw', garden, space, planting, cropProject, async () => {
      const existing = await planting.get(id);
      if (!existing) {
        throw new PlantingUnavailable('Planting unavailable.');
      }
      await this.requireGarden(existing.gardenId);
      await this.requireSpace(existing.gardenId, input.spaceId);
      const record = toPlantingRecord(id, existing.gardenId, input);
      if (existing.clearedOn) {
        if (input.date > existing.clearedOn) {
          throw new DateAfterCleared('Date after cleared.');
        }
        record.clearedOn = existing.clearedOn;
      }
      if (existing.clearedEntryId) {
        record.clearedEntryId = existing.clearedEntryId;
      }
      await planting.put(record);
      // The crop project that recorded the planting follows its day and space; a point in the
      // old space no longer applies.
      for (const project of await cropProject.where('plantingId').equals(id).toArray()) {
        const followed = { ...project, recordedOn: record.date, spaceId: record.spaceId };
        if (project.spaceId !== record.spaceId) {
          delete followed.point;
        }
        await cropProject.put(followed);
      }
      return toPlanting(record);
    });
  }

  /**
   * Clears a planting on `day`, or changes its cleared day; `undefined` un-clears it. Returns
   * the crop projects that stopped waiting with this write. `entryId` restores the Cleared
   * entry an Undo brings back; any other clear of a planting not cleared gets a new one.
   */
  async setCleared(
    id: HortinisUuid,
    day: LocalDate | undefined,
    entryId?: HortinisUuid,
  ): Promise<CropProject[]> {
    const { garden, planting, cropProject } = this.database;
    return this.database.transaction('rw', garden, planting, cropProject, async () => {
      const existing = await planting.get(id);
      if (!existing) {
        throw new PlantingUnavailable('Planting unavailable.');
      }
      await this.requireGarden(existing.gardenId);
      if (day !== undefined && day < existing.date) {
        throw new ClearedBeforeStart('Cleared before start.');
      }
      const record: PlantingRecord = { ...existing };
      delete record.clearedOn;
      delete record.clearedEntryId;
      if (day !== undefined) {
        record.clearedOn = day;
        // Orders the Cleared entry among the day's work from when it was cleared; a changed
        // day keeps it, and an Undo brings back the one it had.
        record.clearedEntryId = existing.clearedEntryId ?? entryId ?? generateUuidV7();
      }
      const projects = (
        await cropProject.where('gardenId').equals(existing.gardenId).sortBy('id')
      ).map(toCropProject);
      const before = (await planting.where('gardenId').equals(existing.gardenId).toArray()).map(
        toPlanting,
      );
      const after = before.map((other) => (other.id === id ? toPlanting(record) : other));
      await planting.put(record);
      return projects.filter(
        (project) =>
          project.waitFor?.includes(id) &&
          projectWait(project, before).kind === 'waiting' &&
          projectWait(project, after).kind === 'ready',
      );
    });
  }

  /**
   * Removes a planting with its history entries, tasks, suggestions, dismissals and
   * precautions. The crop project that recorded it is open again.
   */
  async remove(id: HortinisUuid): Promise<void> {
    const { garden, planting, task, activity, suggestion, dismissal, precaution, cropProject } =
      this.database;
    const tables = [
      garden,
      planting,
      task,
      activity,
      suggestion,
      dismissal,
      precaution,
      cropProject,
    ];
    await this.database.transaction('rw', tables, async () => {
      const existing = await planting.get(id);
      if (!existing) {
        throw new PlantingUnavailable('Planting unavailable.');
      }
      await this.requireGarden(existing.gardenId);
      await activity.where('plantingId').equals(id).delete();
      await task.where('plantingId').equals(id).delete();
      await precaution.where('plantingId').equals(id).delete();
      await removePlantingSuggestions(this.database, id);
      for (const project of await cropProject.where('plantingId').equals(id).toArray()) {
        await cropProject.put(reopened(project));
      }
      await planting.delete(id);
    });
  }

  private async requireGarden(gardenId: HortinisUuid): Promise<void> {
    if (!(await this.database.garden.get(gardenId))?.enabled) {
      throw new GardenUnavailable('Garden unavailable.');
    }
  }

  private async requireSpace(gardenId: HortinisUuid, spaceId: HortinisUuid): Promise<void> {
    if ((await this.database.space.get(spaceId))?.gardenId !== gardenId) {
      throw new SpaceUnavailable('Space unavailable.');
    }
  }
}
