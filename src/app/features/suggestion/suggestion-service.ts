import {
  computed,
  inject,
  resource,
  type ResourceRef,
  type ResourceStatus,
  Service,
  type Signal,
} from '@angular/core';
import { PlantingUnavailable } from '../../persistence/features/planting-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import {
  type GardenSuggestionRecords,
  type SowingEvidence,
  SuggestionAnswered,
  SuggestionPersistence,
  SuggestionUnavailable,
  WateringBeforeObservation,
} from '../../persistence/features/suggestion-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Activity, type CheckKind, type LoggedWork, type WorkTarget } from '../activity';
import { validLitres } from '../activity/litres.rule';
import {
  type CatalogEvidence,
  type CheckAnswer,
  type CheckInput,
  type EmergenceObservation,
  type EvidenceCopy,
  type GardenSuggestions,
  type SowingPlanting,
  type SowingSuggestion,
  type SowingTiming,
  type SowingTimings,
  type Suggestion,
  type WateringSuggestion,
} from '../suggestion';
import { CatalogEvidenceService } from './catalog-evidence';
import { harvestDue, sowingChain, sowingEvidence, sowingSuggestions } from './sowing-checks.rule';
import { groupSuggestions } from './suggestions.rule';

export type SuggestionFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'planting-unavailable'
  | 'suggestion-unavailable'
  | 'suggestion-answered'
  | 'other-name-blank'
  | 'date-before-observation'
  | 'date-before-sowing'
  | 'date-in-future'
  | 'litres-invalid'
  | 'reminder-not-future';

/** Work saved in the same save as a check, on the check's date. */
export interface CheckWork {
  id: HortinisUuid;
  work: LoggedWork;
  target: WorkTarget;
}

/** Maps an expected persistence error to its failure; anything else is a bug and rethrown. */
function failureOf(error: unknown): SuggestionFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof SpaceUnavailable) {
    return 'space-unavailable';
  }
  if (error instanceof PlantingUnavailable) {
    return 'planting-unavailable';
  }
  if (error instanceof SuggestionUnavailable) {
    return 'suggestion-unavailable';
  }
  if (error instanceof SuggestionAnswered) {
    return 'suggestion-answered';
  }
  if (error instanceof WateringBeforeObservation) {
    return 'date-before-observation';
  }
  throw error;
}

/**
 * A live read combined with the catalog's sowing timings. It has the calls of a resource that
 * views use; `status` is `resolved` once both are read, even when the value is `undefined`.
 */
export interface SuggestionRead<T> {
  readonly value: Signal<T | undefined>;
  readonly status: Signal<ResourceStatus>;
  readonly error: Signal<Error | undefined>;
  hasValue(): boolean;
  /** Reads again what failed. */
  reload(): void;
}

/**
 * Suggestions from the gardener's checks (ADR-0025): watering from the soil check, and the
 * sowing checks, emergence and harvest, which Hortinis dates from each planting and the
 * active catalog. Live reads must be called in an injection context; they stay idle while a
 * parameter returns `undefined`. Commands take IDs their form generated, so a retry never
 * writes twice.
 */
@Service()
export class SuggestionService {
  private readonly persistence = inject(SuggestionPersistence);
  private readonly evidence = inject(CatalogEvidenceService);
  private readonly clock = inject(CLOCK);
  private readonly today = inject(Today);

  /** The active snapshot, live; `null` with no catalog. */
  private readonly snapshot = liveResource({ query: () => this.evidence.snapshot() });
  /**
   * The active snapshot, `null` with no catalog, `undefined` until read. Equal by ID: a write
   * to the catalog state that keeps the same snapshot emits a new object but changes nothing.
   */
  private readonly activeSnapshot = computed(
    () => (this.snapshot.hasValue() ? this.snapshot.value() : undefined),
    { equal: (a, b) => a === b || (!!a && !!b && a.id === b.id) },
  );
  /** The sowing timings of the active snapshot, read once per snapshot ID (ADR-0024). */
  private readonly timings = resource({
    params: () => {
      const snapshot = this.activeSnapshot();
      return snapshot === undefined ? undefined : { snapshot };
    },
    loader: async ({ params: { snapshot } }) =>
      snapshot ? ((await this.evidence.sowingTimings(snapshot)) ?? undefined) : null,
  });

  /** Live suggestions of a garden for Tasks: open, future reminders and dismissed checks. */
  gardenSuggestions(gardenId: () => HortinisUuid | undefined): SuggestionRead<GardenSuggestions> {
    const live = liveResource({
      params: () => gardenId(),
      query: (garden) => this.persistence.listGarden(garden),
    });
    return this.withTimings(live, (records, timings, today) =>
      groupSuggestions(gardenList(records, timings), records.dismissals, today),
    );
  }

  /** Live suggestions asked today of the plantings of a space, for the walk. */
  spaceSuggestions(
    gardenId: () => HortinisUuid | undefined,
    spaceId: () => HortinisUuid | undefined,
  ): SuggestionRead<Suggestion[]> {
    const live = liveResource({
      params: () => {
        const garden = gardenId();
        const space = spaceId();
        return garden && space ? { garden, space } : undefined;
      },
      query: async ({ garden, space }) => ({
        space,
        records: await this.persistence.listGarden(garden),
      }),
    });
    return this.withTimings(live, ({ space, records }, timings, today) =>
      groupSuggestions(gardenList(records, timings), [], today).open.filter(
        ({ target }) => target.spaceId === space,
      ),
    );
  }

  /** Live suggestion in any state; `undefined` once it is gone, as with a removed planting. */
  suggestion(
    gardenId: () => HortinisUuid | undefined,
    suggestionId: () => string | undefined,
  ): SuggestionRead<Suggestion> {
    const live = liveResource({
      params: () => {
        const garden = gardenId();
        const id = suggestionId();
        return garden && id ? { garden, id } : undefined;
      },
      query: async ({ garden, id }) => ({
        id,
        watering: await this.persistence.get(garden, id),
        sowing: await this.persistence.sowingPlanting(garden, id),
      }),
    });
    return this.withTimings(
      live,
      ({ id, watering, sowing }, timings) => watering ?? sowingById(id, sowing, timings),
    );
  }

  /**
   * The catalog facts a sowing check is counted from, from the active snapshot's timings;
   * `undefined` while they are read.
   */
  sowingEvidence(suggestion: SowingSuggestion): CatalogEvidence | undefined {
    const timings = this.loadedTimings();
    if (timings === undefined) {
      return undefined;
    }
    return timings
      ? sowingEvidence(
          suggestion.check,
          sowingChain(suggestion.target, timings),
          suggestion.timing,
          timings.release,
        )
      : { status: 'no-catalog' };
  }

  /**
   * The harvest check an emergence check leads to once the crop came up on `cameUpOn`, with
   * its catalog facts; `null` when the catalog gives no counted harvest time, `undefined`
   * while the timings are read.
   */
  nextHarvest(
    emergence: SowingSuggestion,
    cameUpOn: LocalDate,
  ): { dueOn: LocalDate; timing: SowingTiming; evidence: CatalogEvidence } | null | undefined {
    const timings = this.loadedTimings();
    if (timings === undefined) {
      return undefined;
    }
    if (!timings) {
      return null;
    }
    const chain = sowingChain(emergence.target, timings);
    const due = harvestDue({ ...emergence.record, cameUpOn }, chain);
    return due
      ? { ...due, evidence: sowingEvidence('harvest', chain, due.timing, timings.release) }
      : null;
  }

  /** The active snapshot's timings once read: `null` with no catalog. */
  private loadedTimings(): SowingTimings | null | undefined {
    return this.timings.status() === 'resolved' && this.timings.hasValue()
      ? this.timings.value()
      : this.snapshot.hasValue() && this.snapshot.value() === null
        ? null
        : undefined;
  }

  /** A plain read of one suggestion in any state, for a command that decides what follows. */
  async get(gardenId: HortinisUuid, suggestionId: string): Promise<Suggestion | undefined> {
    const watering = await this.persistence.get(gardenId, suggestionId);
    if (watering) {
      return watering;
    }
    const sowing = await this.persistence.sowingPlanting(gardenId, suggestionId);
    return sowing && sowingById(suggestionId, sowing, await this.readTimings());
  }

  /** Live suggestion a task was made from, with the evidence copy that explains the task. */
  taskSuggestion(
    gardenId: () => HortinisUuid | undefined,
    taskId: () => HortinisUuid | undefined,
  ): ResourceRef<WateringSuggestion | undefined> {
    return liveResource({
      params: () => {
        const garden = gardenId();
        const task = taskId();
        return garden && task ? { garden, task } : undefined;
      },
      query: ({ garden, task }) => this.persistence.forTask(garden, task),
    });
  }

  /**
   * Records a check on a planting, with work from the same save when given. Returns the
   * suggestion a Dry check is counted in, so the view can continue with it, or the one a
   * Moist check closed.
   */
  async recordCheck(
    gardenId: HortinisUuid,
    checkId: HortinisUuid,
    input: CheckInput,
    work?: CheckWork,
  ): Promise<CommandResult<SuggestionFailure, string | undefined>> {
    if (input.date > this.clock.today()) {
      return { ok: false, failure: 'date-in-future' };
    }
    let workEntry: Activity | undefined;
    if (work) {
      const checked = checkedWork(work.work);
      if (typeof checked === 'string') {
        return { ok: false, failure: checked };
      }
      workEntry = { id: work.id, gardenId, work: checked, target: work.target, date: input.date };
    }
    const note = input.note?.trim();
    const check: CheckInput = { ...input };
    delete check.note;
    if (note && workEntry) {
      workEntry.note = note;
    } else if (note) {
      check.note = note;
    }
    const sowing: SowingEvidence = { today: this.clock.today() };
    if (input.emergence || input.harvest) {
      const read = await this.sowingChecks(gardenId, input.plantingId);
      if (!read) {
        return { ok: false, failure: 'planting-unavailable' };
      }
      // Came up and Nothing came up are history entries dated in Log work; Not yet is not.
      const dated = input.emergence && input.emergence.answer !== 'not-yet';
      if (dated && input.date < read.planting.date) {
        return { ok: false, failure: 'date-before-sowing' };
      }
      for (const suggestion of read.suggestions) {
        const answer = suggestion.check === 'emergence' ? input.emergence?.answer : input.harvest;
        if (answer) {
          sowing[suggestion.check] = this.sowingCopy(suggestion, read.timings, answer, input.date);
        }
      }
    }
    try {
      const value = await this.persistence.recordCheck(gardenId, checkId, check, workEntry, sowing);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /**
   * Came up or Nothing came up to an emergence check, as a history entry dated `date`, from
   * the sowing day to today.
   */
  async answerEmergence(
    gardenId: HortinisUuid,
    suggestionId: string,
    entryId: HortinisUuid,
    answer: EmergenceObservation,
    date: LocalDate,
  ): Promise<CommandResult<SuggestionFailure>> {
    if (date > this.clock.today()) {
      return { ok: false, failure: 'date-in-future' };
    }
    const suggestion = await this.get(gardenId, suggestionId);
    if (suggestion?.check !== 'emergence') {
      return { ok: false, failure: 'suggestion-unavailable' };
    }
    if (date < suggestion.record.date) {
      return { ok: false, failure: 'date-before-sowing' };
    }
    const evidence = this.sowingCopy(suggestion, await this.readTimings(), answer, date);
    return this.run(() =>
      this.persistence.answerEmergence(gardenId, suggestionId, entryId, answer, date, evidence),
    );
  }

  /** Undoes Came up or Nothing came up: deletes the entry and asks again. */
  undoEmergence(
    gardenId: HortinisUuid,
    suggestionId: string,
    entryId: HortinisUuid,
  ): Promise<CommandResult<SuggestionFailure>> {
    return this.run(() => this.persistence.undoEmergence(gardenId, suggestionId, entryId));
  }

  /** Not yet to a sowing check: asks again on `on`, a day after today. */
  async askAgain(
    gardenId: HortinisUuid,
    suggestionId: string,
    on: LocalDate,
  ): Promise<CommandResult<SuggestionFailure>> {
    if (on <= this.clock.today()) {
      return { ok: false, failure: 'reminder-not-future' };
    }
    const suggestion = await this.get(gardenId, suggestionId);
    if (!suggestion || suggestion.check === 'watering') {
      return { ok: false, failure: 'suggestion-unavailable' };
    }
    const timings = await this.readTimings();
    const evidence = this.sowingCopy(suggestion, timings, 'not-yet', this.clock.today());
    return this.run(() => this.persistence.askAgain(gardenId, suggestionId, on, evidence));
  }

  /** Undoes Not yet: the sowing check is asked again at once. */
  undoAskAgain(
    gardenId: HortinisUuid,
    suggestionId: string,
  ): Promise<CommandResult<SuggestionFailure>> {
    return this.run(() => this.persistence.undoAskAgain(gardenId, suggestionId));
  }

  /**
   * Records watering for a suggestion, dated from its latest Dry check to today, and settles
   * it with a copy of its evidence.
   */
  async recordWatering(
    gardenId: HortinisUuid,
    suggestionId: string,
    id: HortinisUuid,
    input: { date: LocalDate; litres?: number },
  ): Promise<CommandResult<SuggestionFailure>> {
    if (input.litres !== undefined && !validLitres(input.litres)) {
      return { ok: false, failure: 'litres-invalid' };
    }
    if (input.date > this.clock.today()) {
      return { ok: false, failure: 'date-in-future' };
    }
    return this.respond(gardenId, suggestionId, async (evidence, suggestion) => {
      const watering: Activity = {
        id,
        gardenId,
        work:
          input.litres === undefined
            ? { kind: 'watering' }
            : { kind: 'watering', litres: input.litres },
        target: { kind: 'planting', plantingId: suggestion.plantingId },
        date: input.date,
      };
      await this.persistence.recordWatering(gardenId, suggestionId, watering, evidence);
    });
  }

  /** Adds the suggestion to today's tasks as `title`, with a copy of its evidence. */
  accept(
    gardenId: HortinisUuid,
    suggestionId: string,
    taskId: HortinisUuid,
    title: string,
  ): Promise<CommandResult<SuggestionFailure>> {
    return this.respond(gardenId, suggestionId, (evidence) =>
      this.persistence.accept(gardenId, suggestionId, taskId, title, this.clock.today(), evidence),
    );
  }

  /** Undoes `accept`: deletes its task and opens the suggestion again. */
  undoAccept(
    gardenId: HortinisUuid,
    suggestionId: string,
    taskId: HortinisUuid,
  ): Promise<CommandResult<SuggestionFailure>> {
    return this.run(() => this.persistence.undoAccept(gardenId, suggestionId, taskId));
  }

  /** Hides the suggestion until a day after today; also changes a reminder's date. */
  remind(
    gardenId: HortinisUuid,
    suggestionId: string,
    on: LocalDate,
  ): Promise<CommandResult<SuggestionFailure>> {
    if (on <= this.clock.today()) {
      return Promise.resolve({ ok: false, failure: 'reminder-not-future' });
    }
    return this.run(() => this.persistence.remind(gardenId, suggestionId, on));
  }

  /** Brings a reminder back to the suggestions at once. */
  showNow(gardenId: HortinisUuid, suggestionId: string): Promise<CommandResult<SuggestionFailure>> {
    return this.run(() => this.persistence.showNow(gardenId, suggestionId));
  }

  /** "Doesn't apply here": stops this check's suggestions for the planting until restored. */
  dismiss(gardenId: HortinisUuid, suggestionId: string): Promise<CommandResult<SuggestionFailure>> {
    return this.respond(gardenId, suggestionId, (evidence) =>
      this.persistence.dismiss(gardenId, suggestionId, this.clock.today(), evidence),
    );
  }

  /** Undoes `dismiss` and opens the suggestion again. */
  undoDismiss(
    gardenId: HortinisUuid,
    suggestionId: string,
  ): Promise<CommandResult<SuggestionFailure>> {
    return this.run(() => this.persistence.undoDismiss(gardenId, suggestionId));
  }

  /** Allows a dismissed check again for the planting. Only a later check can open one. */
  restore(
    gardenId: HortinisUuid,
    plantingId: HortinisUuid,
    check: CheckKind,
  ): Promise<CommandResult<SuggestionFailure>> {
    return this.run(() => this.persistence.restore(gardenId, plantingId, check));
  }

  /**
   * Builds the evidence copy of a response from the suggestion and the active catalog, then
   * writes the response. The copy is read before the write; the write checks the state again.
   */
  private async respond(
    gardenId: HortinisUuid,
    suggestionId: string,
    write: (evidence: EvidenceCopy, suggestion: WateringSuggestion) => Promise<void>,
  ): Promise<CommandResult<SuggestionFailure>> {
    const suggestion = await this.persistence.get(gardenId, suggestionId);
    if (!suggestion) {
      return { ok: false, failure: 'suggestion-unavailable' };
    }
    const evidence: EvidenceCopy = {
      observation: { check: suggestion.check, observation: 'dry', date: suggestion.observedOn },
      planting: {
        crop: suggestion.target.crop,
        ...(suggestion.target.variety ? { variety: suggestion.target.variety } : {}),
      },
      catalog: await this.evidence.read(suggestion.target),
      savedOn: this.clock.today(),
    };
    return this.run(() => write(evidence, suggestion));
  }

  /**
   * Combines a live read with the sowing timings once both are read. A catalog change shows
   * the read as loading until the new timings are read.
   */
  private withTimings<I, T>(
    live: ResourceRef<I | undefined>,
    derive: (inputs: I, timings: SowingTimings | null, today: LocalDate) => T | undefined,
  ): SuggestionRead<T> {
    const timings = computed(() => {
      const value = this.timings.hasValue() ? this.timings.value() : undefined;
      return this.timings.status() === 'resolved' && value !== undefined ? { value } : undefined;
    });
    const status = computed<ResourceStatus>(() => {
      if (live.error() || this.snapshot.error() || this.timings.error()) {
        return 'error';
      }
      if (live.status() === 'idle') {
        return 'idle';
      }
      return live.status() === 'resolved' && timings() ? 'resolved' : 'loading';
    });
    const value = computed(() => {
      const read = timings();
      return status() === 'resolved' && live.hasValue() && read
        ? derive(live.value() as I, read.value, this.today.date())
        : undefined;
    });
    return {
      value,
      status,
      error: computed(() => live.error() ?? this.snapshot.error() ?? this.timings.error()),
      hasValue: () => value() !== undefined,
      reload: () => {
        for (const read of [live, this.snapshot, this.timings]) {
          if (read.error()) {
            read.reload();
          }
        }
      },
    };
  }

  /** A plain read of the active snapshot's sowing timings, for commands. */
  private async readTimings(): Promise<SowingTimings | null> {
    for (;;) {
      const snapshot = await this.evidence.snapshot();
      if (!snapshot) {
        return null;
      }
      const timings = await this.evidence.sowingTimings(snapshot);
      // `undefined` means another snapshot became active during the read: read it instead.
      if (timings) {
        return timings;
      }
    }
  }

  /** A planting's sowing checks, with the timings they come from, for a Log work save. */
  private async sowingChecks(gardenId: HortinisUuid, plantingId: HortinisUuid) {
    const planting = await this.persistence.sowingPlantingOf(gardenId, plantingId);
    if (!planting) {
      return undefined;
    }
    const timings = await this.readTimings();
    return { planting, timings, suggestions: sowingSuggestions(planting, timings) };
  }

  /** The evidence copy saved with an answer to a sowing check. */
  private sowingCopy(
    suggestion: SowingSuggestion,
    timings: SowingTimings | null,
    answer: CheckAnswer,
    date: LocalDate,
  ): EvidenceCopy {
    const { target } = suggestion;
    return {
      observation: { check: suggestion.check, observation: answer, date },
      planting: { crop: target.crop, ...(target.variety ? { variety: target.variety } : {}) },
      catalog: timings
        ? sowingEvidence(
            suggestion.check,
            sowingChain(target, timings),
            suggestion.timing,
            timings.release,
          )
        : { status: 'no-catalog' },
      savedOn: this.clock.today(),
    };
  }

  private async run(write: () => Promise<void>): Promise<CommandResult<SuggestionFailure>> {
    try {
      await write();
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }
}

/** A garden's watering suggestions and its dated sowing checks. */
function gardenList(records: GardenSuggestionRecords, timings: SowingTimings | null): Suggestion[] {
  return [
    ...records.suggestions,
    ...records.sowing.flatMap((planting) => sowingSuggestions(planting, timings)),
  ];
}

/** The sowing check a suggestion ID names, in any state. */
function sowingById(
  id: string,
  planting: SowingPlanting | undefined,
  timings: SowingTimings | null,
): SowingSuggestion | undefined {
  return (
    planting && sowingSuggestions(planting, timings).find((suggestion) => suggestion.id === id)
  );
}

/** Trims a named Other and checks litres, as Log work does. */
function checkedWork(work: LoggedWork): LoggedWork | SuggestionFailure {
  if (work.kind === 'other') {
    const name = work.name.trim();
    return name ? { kind: 'other', name } : 'other-name-blank';
  }
  if (work.kind === 'watering' && work.litres !== undefined && !validLitres(work.litres)) {
    return 'litres-invalid';
  }
  return work;
}
