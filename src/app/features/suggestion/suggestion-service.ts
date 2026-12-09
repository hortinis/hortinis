import { inject, type ResourceRef, Service } from '@angular/core';
import { PlantingUnavailable } from '../../persistence/features/planting-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import {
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
  type CheckInput,
  type EvidenceCopy,
  type GardenSuggestions,
  type Suggestion,
} from '../suggestion';
import { CatalogEvidenceService } from './catalog-evidence';
import { groupSuggestions } from './suggestions.rule';

export type SuggestionFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'planting-unavailable'
  | 'suggestion-unavailable'
  | 'suggestion-answered'
  | 'other-name-blank'
  | 'date-before-observation'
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
 * Suggestions from the gardener's checks: the watering check for now (ADR-0025). Live reads
 * must be called in an injection context; they stay idle while a parameter returns
 * `undefined`. Commands take IDs their form generated, so a retry never writes twice.
 */
@Service()
export class SuggestionService {
  private readonly persistence = inject(SuggestionPersistence);
  private readonly evidence = inject(CatalogEvidenceService);
  private readonly clock = inject(CLOCK);
  private readonly today = inject(Today);

  /** Live suggestions of a garden for Tasks: open, future reminders and dismissed checks. */
  gardenSuggestions(
    gardenId: () => HortinisUuid | undefined,
  ): ResourceRef<GardenSuggestions | undefined> {
    return liveResource({
      params: () => {
        const garden = gardenId();
        return garden && { garden, today: this.today.date() };
      },
      query: async ({ garden, today }) => {
        const { suggestions, dismissals } = await this.persistence.listGarden(garden);
        return groupSuggestions(suggestions, dismissals, today);
      },
    });
  }

  /** Live open suggestions, with reminders due, of the plantings of a space, for the walk. */
  spaceSuggestions(
    gardenId: () => HortinisUuid | undefined,
    spaceId: () => HortinisUuid | undefined,
  ): ResourceRef<Suggestion[] | undefined> {
    return liveResource({
      params: () => {
        const garden = gardenId();
        const space = spaceId();
        return garden && space ? { garden, space, today: this.today.date() } : undefined;
      },
      query: async ({ garden, space, today }) => {
        const { suggestions } = await this.persistence.listGarden(garden);
        return groupSuggestions(suggestions, [], today).open.filter(
          ({ target }) => target.spaceId === space,
        );
      },
    });
  }

  /** Live suggestion in any state; `undefined` once it is gone, as with a removed planting. */
  suggestion(
    gardenId: () => HortinisUuid | undefined,
    suggestionId: () => string | undefined,
  ): ResourceRef<Suggestion | undefined> {
    return liveResource({
      params: () => {
        const garden = gardenId();
        const id = suggestionId();
        return garden && id ? { garden, id } : undefined;
      },
      query: ({ garden, id }) => this.persistence.get(garden, id),
    });
  }

  /** A plain read of one suggestion in any state, for a command that decides what follows. */
  get(gardenId: HortinisUuid, suggestionId: string): Promise<Suggestion | undefined> {
    return this.persistence.get(gardenId, suggestionId);
  }

  /** Live suggestion a task was made from, with the evidence copy that explains the task. */
  taskSuggestion(
    gardenId: () => HortinisUuid | undefined,
    taskId: () => HortinisUuid | undefined,
  ): ResourceRef<Suggestion | undefined> {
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
    try {
      const value = await this.persistence.recordCheck(gardenId, checkId, check, workEntry);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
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
    write: (evidence: EvidenceCopy, suggestion: Suggestion) => Promise<void>,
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

  private async run(write: () => Promise<void>): Promise<CommandResult<SuggestionFailure>> {
    try {
      await write();
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }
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
