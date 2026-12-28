import { inject, type ResourceRef, Service } from '@angular/core';
import {
  DraftChanged,
  ProjectsChanged,
  RowNotReady,
  RowUnavailable,
  SeasonDraftPersistence,
} from '../../persistence/features/season-draft-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type EstimateBasis } from '../crop-project';
import { cleanName } from '../planting/planting-service';
import { type SeasonCreation, type SeasonDraft, type SeasonRow } from '../season-draft';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { checkRow, projectWindows, type SeasonRowProblem } from './season-draft.rule';
import { estimateBasis } from './season-estimate.rule';

export type SeasonFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'crop-blank'
  | SeasonRowProblem
  | 'row-unavailable'
  | 'row-not-ready'
  | 'draft-changed'
  | 'projects-changed';

/** Maps an expected persistence error to its failure; anything else is a bug and rethrown. */
function failureOf(error: unknown): SeasonFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof SpaceUnavailable) {
    return 'space-unavailable';
  }
  if (error instanceof RowUnavailable) {
    return 'row-unavailable';
  }
  if (error instanceof RowNotReady) {
    return 'row-not-ready';
  }
  if (error instanceof DraftChanged) {
    return 'draft-changed';
  }
  if (error instanceof ProjectsChanged) {
    return 'projects-changed';
  }
  throw error;
}

/** The row to write, with its names trimmed, or the first thing wrong with it. */
function checkedRow(row: SeasonRow): CommandResult<SeasonFailure, SeasonRow> {
  const crop = cleanName(row.crop);
  if (!crop) {
    return { ok: false, failure: 'crop-blank' };
  }
  const problem = checkRow(row);
  if (problem) {
    return { ok: false, failure: problem };
  }
  const checked: SeasonRow = { ...row, crop };
  const variety = cleanName(row.variety);
  if (variety) {
    checked.variety = variety;
  } else {
    delete checked.variety;
  }
  return { ok: true, value: checked };
}

/**
 * A garden's season draft: the crops the gardener lists, and turning the ready ones into crop
 * projects. The live read must be called in an injection context.
 */
@Service()
export class SeasonService {
  private readonly persistence = inject(SeasonDraftPersistence);
  private readonly evidence = inject(CatalogEvidenceService);
  private readonly clock = inject(CLOCK);

  /** The live draft of a garden; `null` when it has none. */
  draft(gardenId: () => HortinisUuid | undefined): ResourceRef<SeasonDraft | null | undefined> {
    return liveResource({ params: gardenId, query: (id) => this.persistence.get(id) });
  }

  /** Adds a row with the ID its form generated, or puts back one just removed. */
  addRow(gardenId: HortinisUuid, row: SeasonRow): Promise<CommandResult<SeasonFailure>> {
    return this.addRows(gardenId, [row]);
  }

  /** Adds several rows at once, all or none. */
  async addRows(
    gardenId: HortinisUuid,
    rows: readonly SeasonRow[],
  ): Promise<CommandResult<SeasonFailure>> {
    const checked: SeasonRow[] = [];
    for (const row of rows) {
      const result = checkedRow(row);
      if (!result.ok) {
        return result;
      }
      checked.push(result.value);
    }
    return this.run(() => this.persistence.addRows(gardenId, checked, this.clock.today()));
  }

  /** Changes a row. One that has left the draft is not brought back. */
  async changeRow(gardenId: HortinisUuid, row: SeasonRow): Promise<CommandResult<SeasonFailure>> {
    const checked = checkedRow(row);
    return checked.ok
      ? this.run(() => this.persistence.changeRow(gardenId, checked.value, this.clock.today()))
      : checked;
  }

  /** Removes a row; the draft goes with its last one. `addRow` puts it back. */
  removeRow(gardenId: HortinisUuid, rowId: HortinisUuid): Promise<CommandResult<SeasonFailure>> {
    return this.run(() => this.persistence.removeRow(gardenId, rowId, this.clock.today()));
  }

  /** Deletes the draft. Projects already created stay. */
  discard(gardenId: HortinisUuid): Promise<CommandResult<SeasonFailure>> {
    return this.run(() => this.persistence.discard(gardenId));
  }

  /** Makes the project IDs of the ready rows to create. Keep the result for a retry and Undo. */
  prepare(rows: readonly SeasonRow[]): SeasonCreation {
    return {
      rows: rows.map((row) => ({ row, projectIds: projectWindows(row).map(generateUuidV7) })),
    };
  }

  /** Creates the prepared projects, all or none, each goal with a copy of its evidence. */
  async create(
    gardenId: HortinisUuid,
    creation: SeasonCreation,
  ): Promise<CommandResult<SeasonFailure>> {
    const evidence = new Map<HortinisUuid, EstimateBasis>();
    for (const { row } of creation.rows) {
      if (row.entry && row.entry.kind !== 'count') {
        evidence.set(row.id, estimateBasis(row, await this.evidence.readSeasonFacts(row)));
      }
    }
    return this.run(() =>
      this.persistence.create(gardenId, creation, evidence, this.clock.today()),
    );
  }

  /** Undoes a creation while none of its projects is missing or recorded. */
  undoCreate(
    gardenId: HortinisUuid,
    creation: SeasonCreation,
  ): Promise<CommandResult<SeasonFailure>> {
    return this.run(() => this.persistence.undoCreate(gardenId, creation, this.clock.today()));
  }

  private async run(write: () => Promise<void>): Promise<CommandResult<SeasonFailure>> {
    try {
      await write();
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }
}
