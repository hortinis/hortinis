import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type PlantingRecord, type PlantNameRecord } from './planting-record';
import { GardenUnavailable, SpaceUnavailable } from './space-persistence';
import { removePlantingSuggestions } from './suggestion-links';
import {
  type GardenPlanting,
  type Planting,
  type PlantingInput,
  type PlantingUsage,
  type PlantName,
} from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The planting is missing or belongs to another garden. */
export class PlantingUnavailable extends Error {}

export function toPlantName(record: PlantNameRecord): PlantName {
  return record.source === 'own'
    ? { source: 'own', name: record.name }
    : {
        source: 'catalog',
        subjectId: record.subjectId,
        release: record.release,
        names: { ...record.names },
      };
}

export function toPlanting(record: PlantingRecord): Planting {
  const planting: Planting = {
    id: record.id,
    gardenId: record.gardenId,
    spaceId: record.spaceId,
    crop: toPlantName(record.crop),
    start: record.start,
    date: record.date as LocalDate,
  };
  if (record.variety) {
    planting.variety = toPlantName(record.variety);
  }
  return planting;
}

function toRecord(id: HortinisUuid, gardenId: HortinisUuid, input: PlantingInput): PlantingRecord {
  const record: PlantingRecord = {
    id,
    gardenId,
    spaceId: input.spaceId,
    crop: toPlantName(input.crop),
    start: input.start,
    date: input.date,
  };
  if (input.variety) {
    record.variety = toPlantName(input.variety);
  }
  return record;
}

@Service()
export class PlantingPersistence {
  private readonly database = inject(HortinisDatabase);

  /** A space's plantings in creation order, which UUIDv7 IDs give. */
  async listBySpace(spaceId: HortinisUuid): Promise<Planting[]> {
    const records = await this.database.planting.where('spaceId').equals(spaceId).sortBy('id');
    return records.map(toPlanting);
  }

  /** A garden's plantings with their space names, by space then planting creation order. */
  async listByGarden(gardenId: HortinisUuid): Promise<GardenPlanting[]> {
    const [spaces, plantings] = await Promise.all([
      this.database.space.where('gardenId').equals(gardenId).sortBy('id'),
      this.database.planting.where('gardenId').equals(gardenId).sortBy('id'),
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
      const record = toRecord(id, gardenId, input);
      await planting.add(record);
      return toPlanting(record);
    });
  }

  /** Changes a planting. A new space may be any space of its garden; its work follows it. */
  async change(id: HortinisUuid, input: PlantingInput): Promise<Planting> {
    const { garden, space, planting } = this.database;
    return this.database.transaction('rw', garden, space, planting, async () => {
      const existing = await planting.get(id);
      if (!existing) {
        throw new PlantingUnavailable('Planting unavailable.');
      }
      await this.requireGarden(existing.gardenId);
      await this.requireSpace(existing.gardenId, input.spaceId);
      const record = toRecord(id, existing.gardenId, input);
      await planting.put(record);
      return toPlanting(record);
    });
  }

  /**
   * Removes a planting with its history entries, tasks, suggestions, dismissals and
   * precautions.
   */
  async remove(id: HortinisUuid): Promise<void> {
    const { garden, planting, task, activity, suggestion, dismissal, precaution } = this.database;
    const tables = [garden, planting, task, activity, suggestion, dismissal, precaution];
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
