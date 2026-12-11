import { computed, inject, Injectable, signal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type CommandResult } from '../../utils/command-result';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { plantNameText } from '../planting/crop-search.rule';
import { type Suggestion } from '../suggestion';
import { CatalogEvidenceService } from './catalog-evidence';
import { emergenceAskAgainDays } from './sowing-checks.rule';
import { type SuggestionFailure, SuggestionService } from './suggestion-service';

/**
 * A response to a suggestion: the four watering responses, Came up, Not yet and Nothing came
 * up to an emergence check, and Yes (record harvest) and Not yet to a harvest check.
 */
export type SuggestionResponse =
  'record' | 'accept' | 'remind' | 'dismiss' | 'came-up' | 'not-yet' | 'nothing' | 'harvest';

/**
 * What a suggestion view shows: the suggestion, or a step after a response: Record watering,
 * the reminder, Came up or Ask again later.
 */
export type SuggestionStep = 'view' | 'record' | 'remind' | 'came-up' | 'ask-again';

/** The icon of a suggestion's check: a droplet, a seedling or a basket. */
export function suggestionIcon(suggestion: Suggestion): string {
  return { watering: 'water', emergence: 'sown', harvest: 'harvest' }[suggestion.check];
}

/**
 * The step a response opens: Record watering, the reminder, Came up, or Ask again later for
 * Not yet to a harvest check. Other responses are written at once.
 */
export function stepOf(
  response: SuggestionResponse,
  check: Suggestion['check'] | undefined,
): Exclude<SuggestionStep, 'view'> | undefined {
  if (response === 'record' || response === 'remind' || response === 'came-up') {
    return response;
  }
  return response === 'not-yet' && check === 'harvest' ? 'ask-again' : undefined;
}

/** A failure the view shows above its responses. */
export type SuggestionAlert = 'answerSaveFailed' | 'suggestionAnswered';

/** Failures a form shows on its own field, rather than as an alert. */
const fieldFailures: readonly SuggestionFailure[] = [
  'litres-invalid',
  'date-before-observation',
  'date-before-sowing',
  'date-in-future',
  'reminder-not-future',
];

/** How long a message stays, in milliseconds. */
const messageDuration = 6000;

/**
 * "Water Carrot" (also the title of the task made from it), "Has Carrot come up?" or "Is
 * Radish ready to harvest?".
 */
export function suggestionTitle(suggestion: Suggestion, language: AppLanguage): string {
  const crop = plantNameText(suggestion.target.crop, language.language()).text;
  const key = {
    watering: 'waterCrop',
    emergence: 'emergenceTitle',
    harvest: 'harvestTitle',
  } as const;
  return language.text(key[suggestion.check], { crop });
}

/**
 * One open suggestion and the gardener's responses to it, for the view that shows it: Log
 * work, the suggestion dialog or the Tasks panel. Each of them provides its own instance.
 * A response is written once: a second tap while it is written does nothing, and the IDs it
 * writes are generated once per suggestion, so a retry never writes twice.
 */
@Injectable()
export class SuggestionResponses {
  private readonly service = inject(SuggestionService);
  private readonly language = inject(AppLanguage);
  private readonly snackBar = inject(MatSnackBar);
  private readonly today = inject(Today).date;

  private readonly gardenId = signal<HortinisUuid | undefined>(undefined);
  private readonly suggestionId = signal<string | undefined>(undefined);
  /** The day of the check just saved, for the "Saved" line; `null` for an earlier one. */
  readonly saved = signal<LocalDate | null>(null);
  readonly step = signal<SuggestionStep>('view');
  /** The response being written; every response waits meanwhile. */
  readonly busy = signal<SuggestionResponse | null>(null);
  /** The response whose write failed; its button offers a retry. */
  readonly failed = signal<SuggestionResponse | null>(null);
  readonly alert = signal<SuggestionAlert | null>(null);

  private readonly suggestionResource = this.service.suggestion(
    () => this.gardenId(),
    () => this.suggestionId(),
  );
  readonly suggestion = computed(() =>
    this.suggestionResource.hasValue() ? this.suggestionResource.value() : undefined,
  );
  /** The suggestion is gone, as when its planting was removed. */
  readonly gone = computed(
    () =>
      this.suggestionId() !== undefined &&
      this.suggestionResource.status() === 'resolved' &&
      this.suggestionResource.value() === undefined,
  );
  /** Answered here or elsewhere: it no longer takes a response. */
  readonly answered = computed(() => {
    const kind = this.suggestion()?.state.kind;
    return kind !== undefined && kind !== 'open' && kind !== 'reminded';
  });
  /** The suggestion could not be read; `retryRead` reads it again. */
  readonly failedRead = computed(() => !!this.suggestionResource.error());

  private readonly evidenceResource = inject(CatalogEvidenceService).evidence(() => {
    const suggestion = this.suggestion();
    if (suggestion?.check !== 'watering') {
      return undefined;
    }
    const { target } = suggestion;
    return { crop: target.crop, ...(target.variety ? { variety: target.variety } : {}) };
  });
  /**
   * The live catalog evidence, or `undefined` while it is read: watering guidance, or the
   * facts a sowing check is counted from.
   */
  readonly evidence = computed(() => {
    const suggestion = this.suggestion();
    if (suggestion && suggestion.check !== 'watering') {
      return this.service.sowingEvidence(suggestion);
    }
    return this.evidenceResource.hasValue() ? this.evidenceResource.value() : undefined;
  });
  readonly evidenceFailed = computed(() => !!this.evidenceResource.error());

  private wateringId = generateUuidV7();
  private taskId = generateUuidV7();
  private emergenceEntryId = generateUuidV7();

  /** Shows a suggestion; `saved` names the day of the check that was just saved. */
  open(gardenId: HortinisUuid, suggestionId: string, saved: LocalDate | null = null): void {
    if (suggestionId !== this.suggestionId()) {
      this.wateringId = generateUuidV7();
      this.taskId = generateUuidV7();
      this.emergenceEntryId = generateUuidV7();
    }
    this.gardenId.set(gardenId);
    this.suggestionId.set(suggestionId);
    this.saved.set(saved);
    this.step.set('view');
    // `busy` stays while an earlier response is written, so one response runs at a time.
    this.failed.set(null);
    this.alert.set(null);
  }

  /** Reads the suggestion again after a failed read. Live reads are never reloaded otherwise. */
  retryRead(): void {
    if (this.suggestionResource.error()) {
      this.suggestionResource.reload();
    }
  }

  /** Records watering for the suggestion and settles it. */
  recordWatering(input: {
    date: LocalDate;
    litres?: number;
  }): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.run('record', async (gardenId, suggestion) => {
      const result = await this.service.recordWatering(
        gardenId,
        suggestion.id,
        this.wateringId,
        input,
      );
      if (result.ok) {
        this.message('wateringRecorded', { crop: this.crop(suggestion) });
      }
      return result;
    });
  }

  /** Adds "Water …" to today's tasks; Undo deletes the task and reopens the suggestion. */
  accept(undone?: () => void): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.run('accept', async (gardenId, suggestion) => {
      const taskId = this.taskId;
      const title = suggestionTitle(suggestion, this.language);
      const result = await this.service.accept(gardenId, suggestion.id, taskId, title);
      if (result.ok) {
        this.withUndo('addedToTasks', { title }, async () => {
          const undo = await this.service.undoAccept(gardenId, suggestion.id, taskId);
          this.afterUndo(undo, undone);
        });
      }
      return result;
    });
  }

  /** Hides the suggestion until `on`, or moves its reminder there. */
  remind(on: LocalDate): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.run('remind', async (gardenId, suggestion) => {
      const result = await this.service.remind(gardenId, suggestion.id, on);
      if (result.ok) {
        const locale = dateLocale(this.language.language());
        this.message('reminderSet', { date: dayText(on, locale, this.today(), false, 'long') });
      }
      return result;
    });
  }

  /** "Doesn't apply here", at once with Undo. */
  dismiss(undone?: () => void): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.run('dismiss', async (gardenId, suggestion) => {
      const result = await this.service.dismiss(gardenId, suggestion.id);
      if (result.ok) {
        this.withUndo('suggestionsStopped', { crop: this.crop(suggestion) }, async () => {
          const undo = await this.service.undoDismiss(gardenId, suggestion.id);
          this.afterUndo(undo, undone);
        });
      }
      return result;
    });
  }

  /** The harvest check that follows when the emergence check's crop came up on `cameUpOn`. */
  nextHarvest(cameUpOn: LocalDate) {
    const suggestion = this.suggestion();
    return suggestion?.check === 'emergence'
      ? this.service.nextHarvest(suggestion, cameUpOn)
      : null;
  }

  /** Came up on `date`: a history entry; Undo deletes it and asks again. */
  cameUp(
    date: LocalDate,
    undone?: () => void,
  ): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.answerEmergence('came-up', date, undone);
  }

  /** Nothing came up, today: ends the emergence and harvest checks; Undo asks again. */
  nothingCameUp(undone?: () => void): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.answerEmergence('nothing', this.today(), undone);
  }

  /**
   * Not yet: asks again on `on`, by default 3 days from today for the emergence check. Undo
   * asks again at once.
   */
  askAgain(
    on: LocalDate = addDays(this.today(), emergenceAskAgainDays),
    undone?: () => void,
  ): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.run('not-yet', async (gardenId, suggestion) => {
      const result = await this.service.askAgain(gardenId, suggestion.id, on);
      if (result.ok) {
        const locale = dateLocale(this.language.language());
        const date = dayText(on, locale, this.today(), false, 'long');
        this.withUndo('askAgainSet', { date }, async () => {
          const undo = await this.service.undoAskAgain(gardenId, suggestion.id);
          this.afterUndo(undo, undone);
        });
      }
      return result;
    });
  }

  private answerEmergence(
    answer: 'came-up' | 'nothing',
    date: LocalDate,
    undone?: () => void,
  ): Promise<CommandResult<SuggestionFailure> | undefined> {
    return this.run(answer, async (gardenId, suggestion) => {
      const entryId = this.emergenceEntryId;
      const result = await this.service.answerEmergence(
        gardenId,
        suggestion.id,
        entryId,
        answer,
        date,
      );
      if (result.ok) {
        const crop = this.crop(suggestion);
        const today = this.today();
        const [key, parameters] =
          answer === 'nothing'
            ? (['nothingRecorded', { crop }] as const)
            : date === today
              ? (['cameUpRecordedToday', { crop }] as const)
              : ([
                  'cameUpRecordedOn',
                  { crop, date: dayText(date, dateLocale(this.language.language()), today) },
                ] as const);
        this.withUndo(key, parameters, async () => {
          const undo = await this.service.undoEmergence(gardenId, suggestion.id, entryId);
          this.afterUndo(undo, undone);
        });
      }
      return result;
    });
  }

  /**
   * Writes one response. Failures a form shows on a field are returned as they are; others
   * become the view's alert. A thrown storage error leaves everything unchanged.
   */
  private async run(
    response: SuggestionResponse,
    write: (
      gardenId: HortinisUuid,
      suggestion: Suggestion,
    ) => Promise<CommandResult<SuggestionFailure>>,
  ): Promise<CommandResult<SuggestionFailure> | undefined> {
    const gardenId = this.gardenId();
    const suggestion = this.suggestion();
    if (!gardenId || !suggestion || this.busy()) {
      return undefined;
    }
    this.busy.set(response);
    this.failed.set(null);
    this.alert.set(null);
    // Another suggestion may be shown by the time the write ends; its view keeps its own state.
    const shown = () => this.suggestionId() === suggestion.id;
    try {
      const result = await write(gardenId, suggestion);
      if (!result.ok && !fieldFailures.includes(result.failure) && shown()) {
        this.failed.set(response);
        this.alert.set(
          result.failure === 'suggestion-answered' ? 'suggestionAnswered' : 'answerSaveFailed',
        );
      }
      return result;
    } catch {
      if (shown()) {
        this.failed.set(response);
        this.alert.set('answerSaveFailed');
      }
      return undefined;
    } finally {
      this.busy.set(null);
    }
  }

  private crop(suggestion: Suggestion): string {
    return plantNameText(suggestion.target.crop, this.language.language()).text;
  }

  private message(key: MessageKey, parameters: Record<string, string>): void {
    this.snackBar.open(this.language.text(key, parameters), undefined, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  private withUndo(
    key: MessageKey,
    parameters: Record<string, string>,
    undo: () => Promise<void>,
  ): void {
    const message = this.snackBar.open(
      this.language.text(key, parameters),
      this.language.text('undo'),
      { duration: messageDuration, panelClass: 'hortinis-snackbar' },
    );
    message.onAction().subscribe(() => void undo().catch(() => this.message('undoFailed', {})));
  }

  private afterUndo(result: CommandResult<SuggestionFailure>, undone?: () => void): void {
    if (result.ok) {
      undone?.();
    } else {
      this.message('undoFailed', {});
    }
  }
}
