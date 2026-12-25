import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type CropProjectRecord } from './crop-project-record';
import { toPlanting, toPlantingRecord, toPlantName } from './planting-record';
import { GardenUnavailable, SpaceUnavailable, toSpace } from './space-persistence';
import {
  type CropProject,
  type CropProjectInput,
  type ProjectWindow,
} from '../../features/crop-project';
import { withWindow } from '../../features/plan/crop-project.rule';
import { isPoint } from '../../features/plan/plan-geometry.rule';
import { type Planting } from '../../features/planting';
import { type Space } from '../../features/space';
import { sameEvidencePlanting } from '../../features/suggestion/catalog-evidence.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The crop project is missing or belongs to another garden. */
export class ProjectUnavailable extends Error {}

/** The crop project is recorded: it can no longer change or be deleted. */
export class ProjectDone extends Error {}

/** A point was given for a space that is not on the plan. */
export class PointWithoutPlan extends Error {}

/** A point is not a pair of fractions from 0 to 1. */
export class PointOutside extends Error {}

/** The project whose remainder to plan is missing, in another garden or not recorded. */
export class RemainderUnavailable extends Error {}

/** Another project already plans what is left of the recorded one. */
export class RemainderPlanned extends Error {}

/** What a garden's project views read: its projects, spaces and all its plantings. */
export interface GardenProjectRecords {
  projects: CropProject[];
  spaces: Space[];
  /** Cleared plantings included, for the projects that wait for them. */
  plantings: Planting[];
}

export function toCropProject(record: CropProjectRecord): CropProject {
  const project: CropProject = {
    id: record.id,
    gardenId: record.gardenId,
    spaceId: record.spaceId,
    crop: toPlantName(record.crop),
    start: record.start,
    earlierWindows: record.earlierWindows.map((window) => ({
      start: window.start as LocalDate,
      end: window.end as LocalDate,
      movedOn: window.movedOn as LocalDate,
    })),
  };
  if (record.variety) {
    project.variety = toPlantName(record.variety);
  }
  if (record.amount !== undefined) {
    project.amount = record.amount;
  }
  if (record.goal) {
    project.goal = { ...record.goal };
  }
  if (record.evidence) {
    project.evidence = record.evidence;
  }
  if (record.repeat) {
    project.repeat = { ...record.repeat };
  }
  if (record.remainderOf) {
    project.remainderOf = record.remainderOf;
  }
  if (record.window) {
    project.window = {
      start: record.window.start as LocalDate,
      end: record.window.end as LocalDate,
    };
  }
  if (record.point) {
    project.point = { ...record.point };
  }
  if (record.waitFor) {
    project.waitFor = [...record.waitFor];
  }
  if (record.plantingId && record.recordedOn) {
    project.recorded = { on: record.recordedOn as LocalDate, plantingId: record.plantingId };
  }
  return project;
}

/** A project record without its recording, as removing its planting leaves it. */
export function reopened(record: CropProjectRecord): CropProjectRecord {
  const result = { ...record };
  delete result.plantingId;
  delete result.recordedOn;
  return result;
}

/**
 * Crop projects of a garden's spaces. Each write is one transaction that checks the garden
 * and the space; recording a project adds its planting in the same transaction.
 */
@Service()
export class CropProjectPersistence {
  private readonly database = inject(HortinisDatabase);

  /** A garden's projects in creation order, with its spaces and plantings. */
  async listGarden(gardenId: HortinisUuid): Promise<GardenProjectRecords> {
    const { cropProject, space, planting } = this.database;
    return this.database.transaction('r', cropProject, space, planting, async () => {
      const [projects, spaces, plantings] = await Promise.all([
        cropProject.where('gardenId').equals(gardenId).sortBy('id'),
        space.where('gardenId').equals(gardenId).sortBy('id'),
        planting.where('gardenId').equals(gardenId).sortBy('id'),
      ]);
      return {
        projects: projects.map(toCropProject),
        spaces: spaces.map(toSpace),
        plantings: plantings.map(toPlanting),
      };
    });
  }

  /**
   * Adds a project once: a retry with the same ID returns the stored project. A recorded
   * project has at most one project for its remainder; one no longer recorded has none.
   */
  async create(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: CropProjectInput,
  ): Promise<CropProject> {
    const { garden, space, planting, cropProject } = this.database;
    return this.database.transaction('rw', garden, space, planting, cropProject, async () => {
      const existing = await cropProject.get(id);
      if (existing) {
        return toCropProject(existing);
      }
      await this.requireGarden(gardenId);
      const record: CropProjectRecord = {
        id,
        gardenId,
        spaceId: input.spaceId,
        crop: toPlantName(input.crop),
        start: input.start,
        earlierWindows: [],
      };
      if (input.remainderOf) {
        const recorded = await cropProject.get(input.remainderOf);
        if (recorded?.gardenId !== gardenId || !recorded.plantingId) {
          throw new RemainderUnavailable('Remainder unavailable.');
        }
        if (await this.remainder(gardenId, input.remainderOf)) {
          throw new RemainderPlanned('Remainder planned.');
        }
        record.remainderOf = input.remainderOf;
      }
      await this.applyInput(record, undefined, input);
      if (input.window) {
        record.window = { ...input.window };
      }
      await cropProject.add(record);
      return toCropProject(record);
    });
  }

  /** The project that plans what is left of a recorded one. */
  async remainderProject(
    gardenId: HortinisUuid,
    id: HortinisUuid,
  ): Promise<CropProject | undefined> {
    const record = await this.remainder(gardenId, id);
    return record && toCropProject(record);
  }

  /** The project that plans what is left of the one whose recording added this planting. */
  async remainderOfPlanting(
    gardenId: HortinisUuid,
    plantingId: HortinisUuid,
  ): Promise<CropProject | undefined> {
    const recorded = await this.database.cropProject.where('plantingId').equals(plantingId).first();
    return recorded && this.remainderProject(gardenId, recorded.id);
  }

  /**
   * Changes a project that is not done. An amount replaces its goal; without one the goal
   * stays, and its evidence too while the crop, variety and method do. A new window keeps the
   * one it had as an earlier window. Turning the wait on, or moving the project to another
   * space while it waits, waits for that space's plantings now.
   */
  async change(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: CropProjectInput,
    today: LocalDate,
  ): Promise<CropProject> {
    const { garden, space, planting, cropProject } = this.database;
    return this.database.transaction('rw', garden, space, planting, cropProject, async () => {
      const existing = await this.openProject(gardenId, id);
      const record: CropProjectRecord = {
        id,
        gardenId,
        spaceId: input.spaceId,
        crop: toPlantName(input.crop),
        start: input.start,
        earlierWindows: existing.earlierWindows,
      };
      if (existing.repeat) {
        record.repeat = existing.repeat;
      }
      if (existing.remainderOf) {
        record.remainderOf = existing.remainderOf;
      }
      await this.applyInput(record, existing, input);
      if (existing.goal && input.amount === undefined) {
        record.goal = existing.goal;
        if (
          existing.evidence &&
          existing.start === input.start &&
          sameEvidencePlanting(existing, input)
        ) {
          record.evidence = existing.evidence;
        }
      }
      Object.assign(record, this.windowFields(existing, input.window, today));
      await cropProject.put(record);
      return toCropProject(record);
    });
  }

  /** Changes the window of a project that is not done, keeping the one it had. */
  async reschedule(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    window: ProjectWindow | undefined,
    today: LocalDate,
  ): Promise<CropProject> {
    const { garden, cropProject } = this.database;
    return this.database.transaction('rw', garden, cropProject, async () => {
      const existing = await this.openProject(gardenId, id);
      const record: CropProjectRecord = { ...existing };
      delete record.window;
      Object.assign(record, this.windowFields(existing, window, today));
      await cropProject.put(record);
      return toCropProject(record);
    });
  }

  /** Deletes a project that is not done. Deleting one already gone succeeds. */
  async delete(gardenId: HortinisUuid, id: HortinisUuid): Promise<void> {
    const { garden, cropProject } = this.database;
    await this.database.transaction('rw', garden, cropProject, async () => {
      const existing = await cropProject.get(id);
      if (!existing) {
        return;
      }
      await this.openProject(gardenId, id);
      await cropProject.delete(id);
    });
  }

  /**
   * Adds the project's planting in its space, sown or planted on `day`, and marks the project
   * done, in one transaction. The planting takes the real `amount`; the project keeps its
   * planned one, so reopening it restores the plan. A project already recorded returns its
   * planting unchanged, so a double tap or a second tab records once.
   */
  async record(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    plantingId: HortinisUuid,
    day: LocalDate,
    amount?: number,
  ): Promise<{ project: CropProject; planting: Planting }> {
    const { garden, space, planting, cropProject } = this.database;
    return this.database.transaction('rw', garden, space, planting, cropProject, async () => {
      const existing = await cropProject.get(id);
      if (existing?.gardenId !== gardenId) {
        throw new ProjectUnavailable('Crop project unavailable.');
      }
      const done = existing.plantingId && (await planting.get(existing.plantingId));
      if (done) {
        return { project: toCropProject(existing), planting: toPlanting(done) };
      }
      await this.requireGarden(gardenId);
      await this.requireSpace(gardenId, existing.spaceId);
      const plantingRecord = toPlantingRecord(plantingId, gardenId, {
        spaceId: existing.spaceId,
        crop: toPlantName(existing.crop),
        ...(existing.variety ? { variety: toPlantName(existing.variety) } : {}),
        start: existing.start,
        date: day,
        ...(amount === undefined ? {} : { amount }),
      });
      await planting.add(plantingRecord);
      const record: CropProjectRecord = { ...existing, plantingId, recordedOn: day };
      await cropProject.put(record);
      return { project: toCropProject(record), planting: toPlanting(plantingRecord) };
    });
  }

  /**
   * Sets the variety, amount, point and wait of `record` from the input. A point is kept while
   * its space is off the plan, hidden until the space is redrawn; only a new or changed point
   * needs the space on the plan. The wait list is frozen once, even when empty, and kept on
   * later changes; moving the project to another space freezes that space's plantings.
   */
  private async applyInput(
    record: CropProjectRecord,
    existing: CropProjectRecord | undefined,
    input: CropProjectInput,
  ): Promise<void> {
    const space = await this.requireSpace(record.gardenId, input.spaceId);
    if (input.variety) {
      record.variety = toPlantName(input.variety);
    }
    if (input.amount !== undefined) {
      record.amount = input.amount;
    }
    const sameSpace = existing?.spaceId === input.spaceId;
    const kept = sameSpace && !space.rectangle ? existing?.point : undefined;
    const point = input.point ?? kept;
    if (point) {
      const unchanged = kept?.across === point.across && kept.down === point.down;
      if (!space.rectangle && !unchanged) {
        throw new PointWithoutPlan('Point without plan.');
      }
      if (!isPoint(point)) {
        throw new PointOutside('Point outside.');
      }
      record.point = { across: point.across, down: point.down };
    }
    if (!input.wait) {
      return;
    }
    const waitFor =
      existing?.waitFor && sameSpace
        ? existing.waitFor
        : ((await this.database.planting
            .where('spaceId')
            .equals(input.spaceId)
            .filter(({ clearedOn }) => !clearedOn)
            .primaryKeys()) as HortinisUuid[]);
    record.waitFor = [...waitFor].sort();
  }

  private windowFields(
    existing: CropProjectRecord,
    window: ProjectWindow | undefined,
    today: LocalDate,
  ): Pick<CropProjectRecord, 'window' | 'earlierWindows'> {
    const project = toCropProject(existing);
    const result = withWindow(project, window, today);
    const fields: Pick<CropProjectRecord, 'window' | 'earlierWindows'> = {
      earlierWindows: result.earlierWindows,
    };
    if (result.window) {
      fields.window = result.window;
    }
    return fields;
  }

  /** A project of the garden that is not done. Call inside a transaction. */
  private async openProject(gardenId: HortinisUuid, id: HortinisUuid) {
    const existing = await this.database.cropProject.get(id);
    if (existing?.gardenId !== gardenId) {
      throw new ProjectUnavailable('Crop project unavailable.');
    }
    await this.requireGarden(gardenId);
    if (existing.plantingId) {
      throw new ProjectDone('Crop project done.');
    }
    return existing;
  }

  private remainder(gardenId: HortinisUuid, id: HortinisUuid) {
    return this.database.cropProject
      .where('gardenId')
      .equals(gardenId)
      .filter(({ remainderOf }) => remainderOf === id)
      .first();
  }

  private async requireGarden(gardenId: HortinisUuid): Promise<void> {
    if (!(await this.database.garden.get(gardenId))?.enabled) {
      throw new GardenUnavailable('Garden unavailable.');
    }
  }

  private async requireSpace(gardenId: HortinisUuid, spaceId: HortinisUuid): Promise<Space> {
    const record = await this.database.space.get(spaceId);
    if (record?.gardenId !== gardenId) {
      throw new SpaceUnavailable('Space unavailable.');
    }
    return toSpace(record);
  }
}
