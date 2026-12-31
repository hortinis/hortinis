import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type CropProjectRecord } from './crop-project-record';
import { toCropProject } from './crop-project-persistence';
import { toGarden } from './garden-persistence';
import { toPlanting, toPlantName } from './planting-record';
import { type SeasonDraftRecord } from './season-draft-record';
import { GardenUnavailable, SpaceUnavailable, toSpace } from './space-persistence';
import { type TaskRecord } from './task-record';
import { type CropProject, type EstimateBasis } from '../../features/crop-project';
import { type Garden } from '../../features/garden';
import { type Planting } from '../../features/planting';
import {
  type SeasonCreation,
  type SeasonDraft,
  type SeasonRow,
  type SeasonRun,
  type UndoneTasks,
} from '../../features/season-draft';
import {
  projectPlan,
  projectWindows,
  rowNeeds,
  sameValue,
  undoneRows,
  unfilledRows,
} from '../../features/season/season-draft.rule';
import { type Space } from '../../features/space';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

/** The row has left the draft, removed or created in another tab. */
export class RowUnavailable extends Error {}

/** The draft changed since its rows were reviewed, or since a run was worked out from them. */
export class DraftChanged extends Error {}

/** The run to undo is no longer the draft's last one, or was undone already. */
export class RunOutdated extends Error {}

/** A row to create still needs a space, Sow or Plant, dates or its space's size. */
export class RowNotReady extends Error {}

/** A project to undo is missing or recorded. */
export class ProjectsChanged extends Error {}

function toSeasonDraft({ changedOn, ...draft }: SeasonDraftRecord): SeasonDraft {
  return { ...draft, changedOn: changedOn as LocalDate };
}

/** A garden with all that a run plans with, but for the catalog. */
export interface SeasonGarden {
  garden: Garden;
  rows: SeasonRow[];
  spaces: Space[];
  /** Cleared plantings included. */
  plantings: Planting[];
  projects: CropProject[];
}

const taskIds = ({ rows }: SeasonCreation) => rows.flatMap(({ task }) => task?.id ?? []);

/**
 * The season draft of a garden. Without rows it reads as no draft, but an empty one with a last run
 * stays stored, so that the run can be undone once its rows are back. Each write reads and writes
 * the draft in one transaction, by row ID, so two tabs keep each other's rows.
 */
@Service()
export class SeasonDraftPersistence {
  private readonly database = inject(HortinisDatabase);

  async get(gardenId: HortinisUuid): Promise<SeasonDraft | null> {
    const record = await this.database.seasonDraft.get(gardenId);
    return record?.rows.length ? toSeasonDraft(record) : null;
  }

  /**
   * A garden, its crops and its draft in one read, so a crop another tab is turning into a
   * project is always in one of them. No garden, or a removed one, gives nothing.
   */
  async getGarden(gardenId: HortinisUuid): Promise<SeasonGarden | null> {
    const { garden, space, planting, cropProject, seasonDraft } = this.database;
    const tables = [garden, space, planting, cropProject, seasonDraft];
    return this.database.transaction('r', tables, async () => {
      const record = await garden.get(gardenId);
      if (!record?.enabled) {
        return null;
      }
      const [spaces, plantings, projects, draft] = await Promise.all([
        space.where('gardenId').equals(gardenId).sortBy('id'),
        planting.where('gardenId').equals(gardenId).sortBy('id'),
        cropProject.where('gardenId').equals(gardenId).sortBy('id'),
        seasonDraft.get(gardenId),
      ]);
      return {
        garden: toGarden(record),
        rows: draft?.rows ?? [],
        spaces: spaces.map(toSpace),
        plantings: plantings.map(toPlanting),
        projects: projects.map(toCropProject),
      };
    });
  }

  /**
   * Adds rows, all or none, or puts removed ones back in their place. Adding one again changes
   * nothing.
   */
  async addRows(
    gardenId: HortinisUuid,
    added: readonly SeasonRow[],
    today: LocalDate,
  ): Promise<void> {
    await this.writeRows(gardenId, today, async (rows) => {
      const missing = added.filter((row) => !rows.some(({ id }) => id === row.id));
      for (const { spaceId } of missing) {
        await this.requireSpace(gardenId, spaceId);
      }
      return [...rows, ...missing];
    });
  }

  /** Replaces a row that is still in the draft. */
  async changeRow(gardenId: HortinisUuid, row: SeasonRow, today: LocalDate): Promise<void> {
    await this.writeRows(gardenId, today, async (rows) => {
      if (!rows.some(({ id }) => id === row.id)) {
        throw new RowUnavailable('Season row unavailable.');
      }
      await this.requireSpace(gardenId, row.spaceId);
      return rows.map((other) => (other.id === row.id ? row : other));
    });
  }

  /** Removes a row. Removing one already gone succeeds. */
  async removeRow(gardenId: HortinisUuid, rowId: HortinisUuid, today: LocalDate): Promise<void> {
    await this.writeRows(gardenId, today, (rows) => rows.filter(({ id }) => id !== rowId));
  }

  /**
   * Writes what a run filled in. The draft must still be the one the run was worked out from:
   * its crops share the spaces, so any change makes the run out of date.
   */
  async applyRun(gardenId: HortinisUuid, run: SeasonRun, today: LocalDate): Promise<void> {
    const apply = async (rows: SeasonRow[]) => {
      if (!sameValue(rows, run.before)) {
        throw new DraftChanged('Season draft changed.');
      }
      for (const { spaceId } of run.after) {
        await this.requireSpace(gardenId, spaceId);
      }
      return run.after;
    };
    await this.writeRows(gardenId, today, apply, run.id);
  }

  /**
   * Undoes the draft's last run value by value; what changed since stays, and so do rows added
   * since. Once another run was applied, also in another tab, nothing changes.
   */
  async undoRun(gardenId: HortinisUuid, run: SeasonRun, today: LocalDate): Promise<void> {
    const undo = (rows: SeasonRow[], lastRun?: HortinisUuid) => {
      if (lastRun !== run.id) {
        throw new RunOutdated('Season run outdated.');
      }
      return undoneRows(rows, run);
    };
    await this.writeRows(gardenId, today, undo, null);
  }

  /** Removes every value Hortinis filled in. `undoRun` takes the result back. */
  async clearFilled(gardenId: HortinisUuid, today: LocalDate): Promise<SeasonRun> {
    const run: SeasonRun = { id: generateUuidV7(), before: [], after: [] };
    const clear = (rows: SeasonRow[]) => {
      run.before = rows;
      run.after = unfilledRows(rows);
      return run.after;
    };
    await this.writeRows(gardenId, today, clear, run.id);
    return run;
  }

  /** Deletes the draft with its rows. */
  async discard(gardenId: HortinisUuid): Promise<void> {
    const { garden, seasonDraft } = this.database;
    await this.database.transaction('rw', garden, seasonDraft, async () => {
      await this.requireGarden(gardenId);
      await seasonDraft.delete(gardenId);
    });
  }

  /**
   * Turns rows into crop projects, one per sowing, adds their seedlings tasks and takes them out
   * of the draft, in one transaction. Rows must be ready and as the gardener reviewed them. A retry with the same
   * project IDs succeeds without a second write. `evidence` holds, by row ID, what each goal
   * was estimated with.
   */
  async create(
    gardenId: HortinisUuid,
    creation: SeasonCreation,
    evidence: ReadonlyMap<HortinisUuid, EstimateBasis>,
    today: LocalDate,
  ): Promise<void> {
    const { garden, space, seasonDraft, cropProject, task } = this.database;
    const tables = [garden, space, seasonDraft, cropProject, task];
    await this.database.transaction('rw', tables, async () => {
      await this.requireGarden(gardenId);
      const ids = creation.rows.flatMap(({ projectIds }) => projectIds);
      const existing = await cropProject.bulkGet(ids);
      if (existing.every((project) => project?.gardenId === gardenId)) {
        return;
      }
      const rows = (await seasonDraft.get(gardenId))?.rows ?? [];
      const spaces = (await space.where('gardenId').equals(gardenId).toArray()).map(toSpace);
      const projects = creation.rows.flatMap(({ row, projectIds }) => {
        const stored = rows.find(({ id }) => id === row.id);
        if (!stored || !sameValue(stored, row)) {
          throw new DraftChanged('Season draft changed.');
        }
        if (!row.spaceId || !row.start || rowNeeds(row, spaces).length) {
          throw new RowNotReady('Season row not ready.');
        }
        const base: Omit<CropProjectRecord, 'id'> = {
          gardenId,
          spaceId: row.spaceId,
          crop: toPlantName(row.crop),
          start: row.start,
          earlierWindows: [],
          ...(row.variety ? { variety: toPlantName(row.variety) } : {}),
          ...projectPlan(
            row,
            spaces.find(({ id }) => id === row.spaceId),
          ),
        };
        const copy = evidence.get(row.id);
        if (base.goal && copy) {
          base.evidence = copy;
        }
        const windows = projectWindows(row);
        return projectIds.map((id, index): CropProjectRecord => {
          const window = windows[index];
          return {
            ...base,
            id,
            ...(window ? { window } : {}),
            ...(row.repeat ? { repeat: { index: index + 1, count: row.repeat.count } } : {}),
          };
        });
      });
      await cropProject.bulkAdd(projects);
      await this.addTasks(gardenId, creation);
      const created = new Set(creation.rows.map(({ row }) => row.id));
      await this.putRows(
        gardenId,
        rows.filter(({ id }) => !created.has(id)),
        today,
      );
    });
  }

  /**
   * Deletes the projects a creation made, with its tasks not done, and puts its rows back into
   * the draft, or a new one, in one transaction. When any project is missing or recorded, nothing
   * changes. The result counts the tasks taken away and those kept.
   */
  async undoCreate(
    gardenId: HortinisUuid,
    creation: SeasonCreation,
    today: LocalDate,
  ): Promise<UndoneTasks> {
    const { garden, seasonDraft, cropProject, task } = this.database;
    const tables = [garden, seasonDraft, cropProject, task];
    return this.database.transaction('rw', tables, async () => {
      await this.requireGarden(gardenId);
      const ids = creation.rows.flatMap(({ projectIds }) => projectIds);
      const projects = await cropProject.bulkGet(ids);
      if (projects.some((project) => project?.gardenId !== gardenId || project.plantingId)) {
        throw new ProjectsChanged('Crop projects changed.');
      }
      await cropProject.bulkDelete(ids);
      const tasks = (await task.bulkGet(taskIds(creation))).filter((item) => !!item);
      const open = tasks.filter(({ completedOn }) => !completedOn);
      await task.bulkDelete(open.map(({ id }) => id));
      const rows = (await seasonDraft.get(gardenId))?.rows ?? [];
      await this.putRows(gardenId, [...rows, ...creation.rows.map(({ row }) => row)], today);
      return { removed: open.length, kept: tasks.length - open.length };
    });
  }

  /** Adds the seedlings tasks. One marked done before the creation was undone stays as it is. */
  private async addTasks(gardenId: HortinisUuid, creation: SeasonCreation): Promise<void> {
    const { task } = this.database;
    const stored = await task.bulkGet(taskIds(creation));
    const tasks = creation.rows
      .flatMap((row) => row.task ?? [])
      .filter((_, index) => !stored[index])
      .map(({ id, title, due, until }): TaskRecord => ({ id, gardenId, title, due, until }));
    await task.bulkAdd(tasks);
  }

  /** `run` is the ID of the run this write applies, or `null` when it undoes the last one. */
  private async writeRows(
    gardenId: HortinisUuid,
    today: LocalDate,
    change: (rows: SeasonRow[], lastRun?: HortinisUuid) => SeasonRow[] | Promise<SeasonRow[]>,
    run?: HortinisUuid | null,
  ): Promise<void> {
    const { garden, space, seasonDraft } = this.database;
    await this.database.transaction('rw', garden, space, seasonDraft, async () => {
      await this.requireGarden(gardenId);
      const draft = await seasonDraft.get(gardenId);
      await this.putRows(gardenId, await change(draft?.rows ?? [], draft?.lastRun), today, run);
    });
  }

  /**
   * Stores the rows in creation order, which UUIDv7 IDs give. A draft without rows is kept only
   * for its last run, in case they come back. The draft keeps that run unless `run` replaces it.
   */
  private async putRows(
    gardenId: HortinisUuid,
    rows: SeasonRow[],
    today: LocalDate,
    run?: HortinisUuid | null,
  ): Promise<void> {
    const { seasonDraft } = this.database;
    const stored = await seasonDraft.get(gardenId);
    const lastRun = run === undefined ? stored?.lastRun : run;
    if (!rows.length && !(stored && lastRun)) {
      await seasonDraft.delete(gardenId);
      return;
    }
    await seasonDraft.put({
      gardenId,
      rows: [...rows].sort((a, b) => (a.id < b.id ? -1 : 1)),
      changedOn: today,
      ...(lastRun ? { lastRun } : {}),
    });
  }

  private async requireGarden(gardenId: HortinisUuid): Promise<void> {
    if (!(await this.database.garden.get(gardenId))?.enabled) {
      throw new GardenUnavailable('Garden unavailable.');
    }
  }

  private async requireSpace(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid | undefined,
  ): Promise<void> {
    if (spaceId && (await this.database.space.get(spaceId))?.gardenId !== gardenId) {
      throw new SpaceUnavailable('Space unavailable.');
    }
  }
}
