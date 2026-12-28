import { inject, resource, type ResourceRef, Service } from '@angular/core';
import { CropProjectPersistence } from '../../persistence/features/crop-project-persistence';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import {
  DraftChanged,
  ProjectsChanged,
  RowNotReady,
  RowUnavailable,
  RunOutdated,
  SeasonDraftPersistence,
} from '../../persistence/features/season-draft-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type EstimateBasis } from '../crop-project';
import { cleanName } from '../planting/planting-service';
import {
  type SeasonCreation,
  type SeasonDraft,
  type SeasonRow,
  type SeasonRun,
  type SeedlingsTask,
} from '../season-draft';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { type PlanningInput } from './planning-space.rule';
import { checkRow, projectWindows, sameValue, type SeasonRowProblem } from './season-draft.rule';
import { estimateBasis } from './season-estimate.rule';
import { planSeason } from './season-planning.rule';

export type SeasonFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'crop-blank'
  | SeasonRowProblem
  | 'row-unavailable'
  | 'row-not-ready'
  | 'draft-changed'
  | 'run-outdated'
  | 'no-catalog'
  | 'projects-changed';

/** What a run plans with but for the catalog and the day. */
type GardenInput = Omit<PlanningInput, 'facts' | 'today' | 'rows'> & { rows: SeasonRow[] };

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
  if (error instanceof RunOutdated) {
    return 'run-outdated';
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
  private readonly gardens = inject(GardenPersistence);
  private readonly projects = inject(CropProjectPersistence);
  private readonly evidence = inject(CatalogEvidenceService);
  private readonly clock = inject(CLOCK);
  private readonly today = inject(Today);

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

  /**
   * Fills in what is empty in the draft and what Hortinis filled in before (ADR-0025). The
   * result says what changed, with `runChanges`, and takes the run back, with `undoFill`. A run
   * that changes nothing is not written, so the one before can still be undone.
   */
  async fill(gardenId: HortinisUuid): Promise<CommandResult<SeasonFailure, SeasonRun>> {
    if (!(await this.evidence.snapshot())) {
      return { ok: false, failure: 'no-catalog' };
    }
    const garden = await this.readGarden(gardenId);
    if (!garden) {
      return { ok: false, failure: 'garden-unavailable' };
    }
    const input = await this.withFacts(garden, this.clock.today());
    const run: SeasonRun = {
      id: generateUuidV7(),
      before: garden.rows,
      after: planSeason(input),
    };
    const result = sameValue(run.before, run.after)
      ? ({ ok: true } as const)
      : await this.run(() => this.persistence.applyRun(gardenId, run, this.clock.today()));
    return result.ok ? { ok: true, value: run } : result;
  }

  /** Undoes the draft's last run, of `fill` or `clearFilled`, but for what was edited since. */
  undoFill(gardenId: HortinisUuid, run: SeasonRun): Promise<CommandResult<SeasonFailure>> {
    return this.run(() => this.persistence.undoRun(gardenId, run, this.clock.today()));
  }

  /** Removes every value Hortinis filled in, whatever the run. `undoFill` takes it back. */
  async clearFilled(gardenId: HortinisUuid): Promise<CommandResult<SeasonFailure, SeasonRun>> {
    try {
      const run = await this.persistence.clearFilled(gardenId, this.clock.today());
      return { ok: true, value: run };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /**
   * Live, what a run would plan a garden with, for the reasons and problems the screens show.
   * It loads again after a change of the garden, its crops, the draft or the catalog.
   */
  planning(gardenId: () => HortinisUuid | undefined): ResourceRef<PlanningInput | undefined> {
    const garden = liveResource({ params: gardenId, query: (id) => this.readGarden(id) });
    const snapshot = liveResource({
      query: async () => (await this.evidence.snapshot())?.id ?? null,
    });
    return resource({
      params: ({ chain }) => ({
        garden: chain(garden),
        snapshotId: chain(snapshot),
        today: this.today.date(),
      }),
      loader: async ({ params }) =>
        params.garden ? this.withFacts(params.garden, params.today) : undefined,
    });
  }

  /** The garden's part of what a run plans with; `null` when the garden is gone. */
  private async readGarden(gardenId: HortinisUuid): Promise<GardenInput | null> {
    const gardens = await this.gardens.listEnabledGardens();
    const garden = gardens.find(({ id }) => id === gardenId);
    if (!garden) {
      return null;
    }
    const { projects, spaces, plantings } = await this.projects.listGarden(gardenId);
    const draft = await this.persistence.get(gardenId);
    return {
      rows: draft?.rows ?? [],
      spaces,
      plantings,
      projects: projects.filter(({ recorded }) => !recorded),
      ...(garden.lastFrost ? { lastFrost: garden.lastFrost } : {}),
    };
  }

  private async withFacts(garden: GardenInput, today: LocalDate): Promise<PlanningInput> {
    const crops = [...garden.rows, ...garden.plantings, ...garden.projects];
    const facts = await this.evidence.readPlanningFacts(crops);
    return {
      ...garden,
      today,
      facts: new Map(
        crops.map(({ id }, index) => [id, facts[index] ?? { status: 'no-catalog' as const }]),
      ),
    };
  }

  /**
   * Makes the project IDs of the ready rows to create, and the ID of each seedlings task, by row
   * ID. Keep the result for a retry and Undo.
   */
  prepare(
    rows: readonly SeasonRow[],
    tasks?: ReadonlyMap<HortinisUuid, Omit<SeedlingsTask, 'id'>>,
  ): SeasonCreation {
    return {
      rows: rows.map((row) => {
        const task = tasks?.get(row.id);
        return {
          row,
          projectIds: projectWindows(row).map(generateUuidV7),
          ...(task ? { task: { id: generateUuidV7(), ...task } } : {}),
        };
      }),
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
