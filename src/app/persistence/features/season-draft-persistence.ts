import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type CropProjectRecord } from './crop-project-record';
import { toPlantName } from './planting-record';
import { type SeasonDraftRecord } from './season-draft-record';
import { GardenUnavailable, SpaceUnavailable, toSpace } from './space-persistence';
import { type EstimateBasis } from '../../features/crop-project';
import { type SeasonCreation, type SeasonDraft, type SeasonRow } from '../../features/season-draft';
import { projectPlan, projectWindows, rowNeeds } from '../../features/season/season-draft.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The row has left the draft, removed or created in another tab. */
export class RowUnavailable extends Error {}

/** A row to create has changed or left the draft since the gardener reviewed it. */
export class DraftChanged extends Error {}

/** A row to create still needs a space, dates or its space's size. */
export class RowNotReady extends Error {}

/** A project to undo is missing or recorded. */
export class ProjectsChanged extends Error {}

function toSeasonDraft({ gardenId, rows, changedOn }: SeasonDraftRecord): SeasonDraft {
  return { gardenId, rows, changedOn: changedOn as LocalDate };
}

/**
 * The season draft of a garden, which exists only while it has rows. Each write reads and
 * writes the draft in one transaction, by row ID, so two tabs keep each other's rows.
 */
@Service()
export class SeasonDraftPersistence {
  private readonly database = inject(HortinisDatabase);

  async get(gardenId: HortinisUuid): Promise<SeasonDraft | null> {
    const record = await this.database.seasonDraft.get(gardenId);
    return record ? toSeasonDraft(record) : null;
  }

  /** Adds a row, or puts a removed one back in its place. Adding it again changes nothing. */
  async addRow(gardenId: HortinisUuid, row: SeasonRow, today: LocalDate): Promise<void> {
    await this.writeRows(gardenId, today, async (rows) => {
      if (rows.some(({ id }) => id === row.id)) {
        return rows;
      }
      await this.requireSpace(gardenId, row.spaceId);
      return [...rows, row];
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

  /** Deletes the draft with its rows. */
  async discard(gardenId: HortinisUuid): Promise<void> {
    const { garden, seasonDraft } = this.database;
    await this.database.transaction('rw', garden, seasonDraft, async () => {
      await this.requireGarden(gardenId);
      await seasonDraft.delete(gardenId);
    });
  }

  /**
   * Turns rows into crop projects, one per sowing, and takes them out of the draft, in one
   * transaction. Rows must be ready and as the gardener reviewed them. A retry with the same
   * project IDs succeeds without a second write. `evidence` holds, by row ID, what each goal
   * was estimated with.
   */
  async create(
    gardenId: HortinisUuid,
    creation: SeasonCreation,
    evidence: ReadonlyMap<HortinisUuid, EstimateBasis>,
    today: LocalDate,
  ): Promise<void> {
    const { garden, space, seasonDraft, cropProject } = this.database;
    await this.database.transaction('rw', garden, space, seasonDraft, cropProject, async () => {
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
        if (!stored || JSON.stringify(stored) !== JSON.stringify(row)) {
          throw new DraftChanged('Season draft changed.');
        }
        if (!row.spaceId || rowNeeds(row, spaces).length) {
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
      const created = new Set(creation.rows.map(({ row }) => row.id));
      await this.putRows(
        gardenId,
        rows.filter(({ id }) => !created.has(id)),
        today,
      );
    });
  }

  /**
   * Deletes the projects a creation made and puts its rows back into the draft, or a new one,
   * in one transaction. When any project is missing or recorded, nothing changes.
   */
  async undoCreate(
    gardenId: HortinisUuid,
    creation: SeasonCreation,
    today: LocalDate,
  ): Promise<void> {
    const { garden, seasonDraft, cropProject } = this.database;
    await this.database.transaction('rw', garden, seasonDraft, cropProject, async () => {
      await this.requireGarden(gardenId);
      const ids = creation.rows.flatMap(({ projectIds }) => projectIds);
      const projects = await cropProject.bulkGet(ids);
      if (projects.some((project) => project?.gardenId !== gardenId || project.plantingId)) {
        throw new ProjectsChanged('Crop projects changed.');
      }
      await cropProject.bulkDelete(ids);
      const rows = (await seasonDraft.get(gardenId))?.rows ?? [];
      await this.putRows(gardenId, [...rows, ...creation.rows.map(({ row }) => row)], today);
    });
  }

  private async writeRows(
    gardenId: HortinisUuid,
    today: LocalDate,
    change: (rows: SeasonRow[]) => SeasonRow[] | Promise<SeasonRow[]>,
  ): Promise<void> {
    const { garden, space, seasonDraft } = this.database;
    await this.database.transaction('rw', garden, space, seasonDraft, async () => {
      await this.requireGarden(gardenId);
      const rows = (await seasonDraft.get(gardenId))?.rows ?? [];
      await this.putRows(gardenId, await change(rows), today);
    });
  }

  /** Stores the rows in creation order, which UUIDv7 IDs give; no rows, no draft. */
  private async putRows(
    gardenId: HortinisUuid,
    rows: SeasonRow[],
    today: LocalDate,
  ): Promise<void> {
    if (!rows.length) {
      await this.database.seasonDraft.delete(gardenId);
      return;
    }
    await this.database.seasonDraft.put({
      gardenId,
      rows: [...rows].sort((a, b) => (a.id < b.id ? -1 : 1)),
      changedOn: today,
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
