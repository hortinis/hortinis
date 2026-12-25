import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type FieldTree,
  form,
  FormField,
  FormRoot,
  hidden,
  validate,
  type ValidationError,
} from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import {
  MatChipAvatar,
  MatChipListbox,
  MatChipOption,
  type MatChipSelectionChange,
} from '@angular/material/chips';
import { MatOption } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatSelect, type MatSelectChange } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AppLanguage } from '../../../localization/app-language';
import { dateLocale, dayText, nearDay } from '../../../utils/day-text.rule';
import { Device } from '../../../utils/device';
import { addDays, type LocalDate } from '../../../utils/local-date.rule';
import { Today } from '../../../utils/today';
import { type HortinisUuid, generateUuidV7 } from '../../../utils/uuid-v7';
import {
  type EmergenceObservation,
  type LoggedWork,
  type SoilObservation,
  type WorkTarget,
} from '../../activity';
import { CropCatalog } from '../../planting/crop-catalog';
import { plantNameText } from '../../planting/crop-search.rule';
import { PastDateField } from '../../planting/planting-form/past-date-field';
import { PlantingFields } from '../../planting/planting-form/planting-fields';
import {
  newPlantingModel,
  plantingFieldError,
  plantingInput,
  plantingSchema,
  plantingText,
} from '../../planting/planting-form/planting-model';
import { PlantingService } from '../../planting/planting-service';
import { type Space } from '../../space';
import {
  type CheckInput,
  type SowingSuggestion,
  type Suggestion,
  type WateringSuggestion,
} from '../../suggestion';
import { emergenceAskAgainDays, harvestAskAgainDays } from '../../suggestion/sowing-checks.rule';
import { RecordWatering, type SaveWatering } from '../../suggestion/record-watering';
import { RemindDate, type SaveReminder } from '../../suggestion/remind-date';
import {
  type SuggestionResponse,
  SuggestionResponses,
  suggestionTitle,
} from '../../suggestion/suggestion-responses';
import { type SuggestionFailure, SuggestionService } from '../../suggestion/suggestion-service';
import { SuggestionView } from '../../suggestion/suggestion-view';
import { closesOnMoist } from '../../suggestion/suggestions.rule';
import { type ActivityFailure, ActivityService } from '../activity-service';
import { parseLitres } from '../litres.rule';

export interface LogWorkData {
  readonly space: Space;
  readonly target: WorkTarget;
  /** Opened from Yes to "Is … ready to harvest?": Harvest is selected and Yes answered. */
  readonly harvest?: boolean;
}

/** An answer to "Has … come up?" in the Check section. */
type EmergenceAnswer = EmergenceObservation | 'not-yet';

type Activity = LoggedWork['kind'];

/** How each answer to "Has … come up?" reads. */
const emergenceKeys = {
  'came-up': 'cameUp',
  'not-yet': 'notYet',
  nothing: 'nothingCameUp',
} as const;

/** The For value of the whole space; any other value is a planting ID. */
const wholeSpace = 'space';
/** The For option that opens the Add a planting step. */
const addPlanting = 'add-planting';

/** The width of Log work and of the suggestion it continues with, on a larger screen. */
const workWidth = '600px';
const suggestionWidth = '860px';

/** How long a message stays, in milliseconds. */
const messageDuration = 6000;

interface WorkModel {
  /** `wholeSpace` or the ID of a planting in the space. */
  target: string;
  activity: Activity | null;
  /** The answer to "Soil near the roots", for a planting only. */
  check: SoilObservation | null;
  /** The answers to the planting's sowing checks due today, when asked. */
  emergence: EmergenceAnswer | null;
  harvest: 'yes' | 'not-yet' | null;
  date: LocalDate;
  litres: string;
  otherName: string;
  note: string;
}

/**
 * Dialog that logs work on a space or on one of its plantings, and checks on a planting. Its
 * Add a planting step adds a missing planting and returns to the work entry with the new
 * planting chosen. After a Dry check, or Show on the banner of an open suggestion, the dialog
 * continues with the suggestion and its responses.
 */
@Component({
  imports: [
    FormField,
    FormRoot,
    MatButton,
    MatChipAvatar,
    MatChipListbox,
    MatChipOption,
    MatDialogModule,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatOption,
    MatSelect,
    MatSuffix,
    PastDateField,
    PlantingFields,
    RecordWatering,
    RemindDate,
    SuggestionView,
  ],
  providers: [SuggestionResponses],
  selector: 'hortinis-log-work',
  styleUrl: './log-work.scss',
  templateUrl: './log-work.html',
})
export class LogWork {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly data = inject<LogWorkData>(MAT_DIALOG_DATA);

  private readonly dialog = inject<MatDialogRef<LogWork, boolean>>(MatDialogRef);
  private readonly snackBar = inject(MatSnackBar);
  private readonly activities = inject(ActivityService);
  private readonly suggestions = inject(SuggestionService);
  protected readonly flow = inject(SuggestionResponses);
  private readonly plantingService = inject(PlantingService);
  private readonly today = inject(Today).date;
  private readonly injector = inject(Injector);

  protected readonly activityKinds = [
    { kind: 'watering', icon: 'water' },
    { kind: 'weeding', icon: 'weed' },
    { kind: 'feeding', icon: 'feed' },
    { kind: 'harvest', icon: 'harvest' },
    { kind: 'other', icon: 'other' },
  ] as const;
  protected readonly soilAnswers: readonly SoilObservation[] = ['dry', 'moist'];
  protected readonly emergenceAnswers = [
    { value: 'came-up', label: 'cameUp' },
    { value: 'not-yet', label: 'notYet' },
    { value: 'nothing', label: 'nothingCameUp' },
  ] as const;
  protected readonly harvestAnswers = [
    { value: 'yes', label: 'yes' },
    { value: 'not-yet', label: 'notYet' },
  ] as const;
  protected readonly wholeSpace = wholeSpace;
  protected readonly addPlanting = addPlanting;

  private readonly plantingsResource = this.plantingService.plantings(() => this.data.space.id);
  /** This space's plantings: the only plantings For offers. */
  protected readonly plantings = computed(() =>
    this.plantingsResource.hasValue() ? (this.plantingsResource.value() ?? []) : [],
  );
  private readonly catalog = inject(CropCatalog).crops();
  protected readonly catalogState = computed(() =>
    this.catalog.hasValue() ? this.catalog.value() : undefined,
  );

  private readonly gardenSuggestions = this.suggestions.gardenSuggestions(
    () => this.data.space.gardenId,
  );

  protected readonly step = signal<'work' | 'planting' | 'suggestion'>('work');
  /** The suggestion step was opened from the banner, so Back returns to the work entry. */
  protected readonly fromBanner = signal(false);
  /** Whether the work entry was saved, for the result once the suggestion closes. */
  private logged = false;
  /** The suggestion's title takes focus once its view is shown, after its live read. */
  private readonly focusSuggestion = signal(false);
  /** A planting added in the step, marked under For while it stays chosen. */
  protected readonly newPlantingId = signal<HortinisUuid | null>(null);

  /** Generated when the dialog opens, so Save again never logs the work or check twice. */
  private readonly id = generateUuidV7();
  private readonly checkId = generateUuidV7();
  protected readonly failed = signal(false);
  /** The garden or the space is gone: logging cannot succeed, so only Close remains. */
  protected readonly gone = signal<'gardenUnavailable' | 'spaceUnavailable' | null>(null);
  protected readonly plantingGone = signal(false);

  private readonly emergenceId = generateUuidV7();
  private readonly model = signal<WorkModel>({
    target: this.data.target.kind === 'space' ? wholeSpace : this.data.target.plantingId,
    activity: this.data.harvest ? 'harvest' : null,
    check: null,
    emergence: null,
    harvest: this.data.harvest ? 'yes' : null,
    date: this.today(),
    litres: '',
    otherName: '',
    note: '',
  });
  protected readonly workForm = form(
    this.model,
    (work) => {
      hidden(work.check, { when: ({ valueOf }) => valueOf(work.target) === wholeSpace });
      validate(work.activity, ({ value, valueOf }) =>
        value() ||
        (valueOf(work.target) !== wholeSpace &&
          (valueOf(work.check) || valueOf(work.emergence) || valueOf(work.harvest)))
          ? undefined
          : { kind: 'activity-required' },
      );
      // Not yet writes only a reminder: a note needs an activity, a soil check or an emergence
      // entry to be kept with, so Save refuses rather than drop it.
      validate(work.note, ({ value, valueOf }) =>
        value().trim() && this.onlyNotYet() && !valueOf(work.activity) && !valueOf(work.check)
          ? { kind: 'note-without-entry' }
          : undefined,
      );
      hidden(work.otherName, { when: ({ valueOf }) => valueOf(work.activity) !== 'other' });
      validate(work.otherName, ({ value }) =>
        value().trim() ? undefined : { kind: 'other-name-blank' },
      );
      hidden(work.litres, { when: ({ valueOf }) => valueOf(work.activity) !== 'watering' });
      validate(work.litres, ({ value }) =>
        parseLitres(value()).valid ? undefined : { kind: 'litres-invalid' },
      );
      validate(work.date, ({ value }) =>
        value() > this.today() ? { kind: 'date-in-future' } : undefined,
      );
    },
    {
      submission: {
        action: async (fields) => {
          this.failed.set(false);
          this.plantingGone.set(false);
          try {
            const check = this.checkInput();
            if (!check) {
              const result = await this.activities.logWork(
                this.data.space.gardenId,
                this.id,
                this.workInput(),
              );
              if (result.ok) {
                this.dialog.close(true);
                return undefined;
              }
              return this.saveFailure(result.failure, fields);
            }
            const result = await this.suggestions.recordCheck(
              this.data.space.gardenId,
              this.checkId,
              check,
              this.model().activity ? { id: this.id, ...this.workInput() } : undefined,
            );
            if (!result.ok) {
              return this.saveFailure(result.failure, fields);
            }
            this.logged = true;
            if (result.value && check.observation === 'dry') {
              const next = await this.afterDry(result.value);
              if (next === 'show') {
                this.showSuggestion(result.value, check.date);
                return undefined;
              }
            }
            // A Moist check names the suggestion it closed: the message says what the save did.
            if (result.value && check.observation === 'moist') {
              this.message('moistSaved', { title: this.waterTitle() });
            }
            this.dialog.close(true);
            return undefined;
          } catch {
            this.failed.set(true);
            afterNextRender(() => this.alert()?.nativeElement.focus(), {
              injector: this.injector,
            });
            return undefined;
          }
        },
        onInvalid: () => this.focusFirstInvalid(),
      },
    },
  );

  private readonly plantingId = signal(generateUuidV7());
  private readonly plantingModel = signal(newPlantingModel(this.data.space.id, this.today()));
  protected readonly plantingForm = form(
    this.plantingModel,
    plantingSchema(this.today, this.language.language),
    {
      submission: {
        action: async (fields) => {
          this.failed.set(false);
          try {
            const result = await this.plantingService.add(
              this.data.space.gardenId,
              this.plantingId(),
              plantingInput(this.plantingModel(), this.language.language()),
            );
            if (result.ok) {
              this.newPlantingId.set(result.value.id);
              this.workForm.target().value.set(result.value.id);
              this.showWork();
              return undefined;
            }
            const error = plantingFieldError(result.failure, fields);
            if (!error) {
              this.gone.set(
                result.failure === 'garden-unavailable' ? 'gardenUnavailable' : 'spaceUnavailable',
              );
            }
            return error;
          } catch {
            this.failed.set(true);
            return undefined;
          }
        },
        onInvalid: () => this.plantingFields()?.focusFirstInvalid(),
      },
    },
  );

  private readonly chips = viewChild('activityChips', { read: MatChipListbox });
  private readonly suggestionView = viewChild(SuggestionView);
  private readonly recordStep = viewChild(RecordWatering);
  private readonly remindStep = viewChild(RemindDate);
  private readonly forSelect = viewChild(MatSelect);
  private readonly stepTitle = viewChild<ElementRef<HTMLElement>>('stepTitle');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');
  private readonly plantingFields = viewChild(PlantingFields);

  protected readonly submitting = computed(
    () => this.workForm().submitting() || this.plantingForm().submitting(),
  );

  /** The planting For names, or `undefined` for the whole space. */
  protected readonly planting = computed(() =>
    this.plantings().find(({ id }) => id === this.model().target),
  );

  /**
   * What Save records, one line each: "Watering · Basil · Patio container · Today · 2 L" and
   * "Soil near the roots: Dry · Basil · Patio container · Today". Empty before a choice.
   */
  protected readonly summary = computed(() => {
    const work = this.model();
    const text = this.language;
    const planting = this.planting();
    const where = [
      ...(planting ? [plantingText(planting, text.language())] : []),
      this.data.space.name,
      this.dateText(work.date),
    ];
    const lines: string[] = [];
    if (work.activity) {
      const name = work.otherName.trim();
      const parts = [work.activity === 'other' && name ? name : text.text(work.activity), ...where];
      const litres = parseLitres(work.litres);
      if (work.activity === 'watering' && litres.valid && litres.litres !== undefined) {
        parts.push(text.text('litresAmount', { amount: text.number(litres.litres) }));
      }
      lines.push(parts.join(' · '));
    }
    if (work.check && planting) {
      const answer = text.text('checkSummary', { answer: text.text(work.check) });
      lines.push([answer, ...where].join(' · '));
    }
    const { emergence, harvest } = this.answers();
    if (emergence) {
      lines.push([text.text(emergenceKeys[emergence.answer]), ...where].join(' · '));
    }
    if (harvest === 'not-yet') {
      lines.push([`${text.text('harvestQuestion')} ${text.text('notYet')}`, ...where].join(' · '));
    }
    return lines;
  });

  /**
   * The planting's watering suggestions: the open one the banner shows, and the one a Moist
   * check would close.
   */
  private readonly plantingSuggestions = computed(() => {
    const id = this.planting()?.id;
    const all = this.gardenSuggestions.hasValue() ? this.gardenSuggestions.value() : undefined;
    const watering = (list: readonly Suggestion[] = []) =>
      list.filter(
        (suggestion): suggestion is WateringSuggestion =>
          suggestion.check === 'watering' && suggestion.plantingId === id,
      );
    return {
      open: watering(all?.open)[0],
      unanswered: [...watering(all?.open), ...watering(all?.reminders)][0],
    };
  });

  /** The sowing checks asked today for the planting For names, as Check questions. */
  protected readonly sowingChecks = computed(() => {
    const id = this.planting()?.id;
    const all = this.gardenSuggestions.hasValue() ? this.gardenSuggestions.value() : undefined;
    const asked = (all?.open ?? []).filter(
      (suggestion): suggestion is SowingSuggestion =>
        suggestion.check !== 'watering' && suggestion.plantingId === id,
    );
    return {
      emergence: asked.find(({ check }) => check === 'emergence'),
      harvest: asked.find(({ check }) => check === 'harvest'),
    };
  });

  /** The sowing check answers Save records: only those to questions shown now. */
  private readonly answers = computed(() => {
    const work = this.model();
    const asked = this.sowingChecks();
    return {
      emergence:
        asked.emergence && work.emergence
          ? { answer: work.emergence, entryId: this.emergenceId }
          : undefined,
      harvest: asked.harvest ? work.harvest : null,
    };
  });

  /** Not yet is the only sowing check answer: it writes no history entry. */
  private onlyNotYet(): boolean {
    const { emergence, harvest } = this.answers();
    const notYet = emergence?.answer === 'not-yet' || harvest === 'not-yet';
    return notYet && (!emergence || emergence.answer === 'not-yet');
  }

  /** "Due since 14 June" for a sowing check question. */
  protected dueSince(suggestion: SowingSuggestion): string {
    return this.language.text('dueSince', {
      date: dayText(suggestion.dueOn, dateLocale(this.language.language()), this.today()),
    });
  }

  /** The note under a sowing check question, for the answer chosen. */
  protected readonly emergenceNote = computed(() =>
    this.model().emergence === 'not-yet' ? this.asksAgain(emergenceAskAgainDays) : '',
  );
  protected readonly harvestNote = computed(() => {
    const work = this.model();
    if (work.harvest === 'not-yet') {
      return this.asksAgain(harvestAskAgainDays);
    }
    return work.harvest === 'yes' && work.activity === 'harvest'
      ? this.language.text('harvestSelected')
      : '';
  });

  /** Not yet asks again a fixed number of days after today, the day the answer is given. */
  private asksAgain(days: number): string {
    const on = addDays(this.today(), days);
    const locale = dateLocale(this.language.language());
    return this.language.text('asksAgainOn', {
      date: dayText(on, locale, this.today(), false, 'long'),
    });
  }

  /** The open suggestion of the planting For names, for the banner. */
  protected readonly bannerSuggestion = computed(() => this.plantingSuggestions().open);

  /**
   * The note under the check: what Moist closes, or why Dry suggests nothing. With Watering
   * selected, the watering is saved first and answers the open suggestion itself.
   */
  protected readonly checkNote = computed(() => {
    const work = this.model();
    if (work.check === 'dry' && work.activity === 'watering') {
      // A watering dated before the open suggestion's latest Dry check settles nothing, and the
      // Dry check then counts in that suggestion.
      const open = this.plantingSuggestions().unanswered;
      return !open || work.date >= open.observedOn ? this.language.text('dryWithWatering') : '';
    }
    const closing = work.check === 'moist' ? this.closedByMoist() : undefined;
    if (!closing) {
      return '';
    }
    const title = suggestionTitle(closing, this.language);
    return this.language.text(
      work.activity === 'watering' ? 'answersSuggestion' : 'moistClosesSuggestion',
      { title },
    );
  });

  protected readonly saveWatering: SaveWatering = async (input) => {
    const result = await this.flow.recordWatering(input);
    if (result?.ok) {
      // The watering is in history, so closing Log work afterwards reports logged work.
      this.logged = true;
      this.answered();
    }
    return result;
  };

  protected readonly saveReminder: SaveReminder = async (on) => {
    const result = await this.flow.remind(on);
    if (result?.ok) {
      this.answered();
    }
    return result;
  };

  protected readonly summaryIcon = computed(
    () =>
      this.activityKinds.find(({ kind }) => kind === this.model().activity)?.icon ??
      (this.model().check ? 'eye' : this.answers().emergence ? 'sown' : 'info'),
  );

  constructor() {
    // Escape and the backdrop leave the step first, then close the dialog; never while saving.
    this.dialog.disableClose = true;
    this.dialog.keydownEvents().subscribe((event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.dismiss();
      }
    });
    this.dialog.backdropClick().subscribe(() => this.dismiss());

    afterRenderEffect(() => {
      const view = this.suggestionView();
      if (view && this.focusSuggestion()) {
        this.focusSuggestion.set(false);
        view.focusTitle();
      }
    });

    // Closes the dialog, which lives outside Angular's signal graph, once another tab or
    // window answered the suggestion shown after a check. One opened from the banner stays, so
    // the work entry is never lost; its responses then say it was already answered.
    effect(() => {
      if (
        this.step() === 'suggestion' &&
        !this.fromBanner() &&
        this.flow.answered() &&
        !this.flow.busy()
      ) {
        untracked(() => this.dialog.close(this.logged));
      }
    });
  }

  protected chooseActivity(kind: Activity, change: MatChipSelectionChange): void {
    const activity = this.workForm.activity().value;
    if (change.selected) {
      activity.set(kind);
    } else if (change.isUserInput && activity() === kind) {
      activity.set(null);
    }
    // Yes to "Ready to harvest?" is the Harvest activity; another activity takes Yes back.
    if (activity() !== 'harvest' && this.model().harvest === 'yes') {
      this.workForm.harvest().value.set(null);
    }
  }

  protected chooseEmergence(answer: EmergenceAnswer, change: MatChipSelectionChange): void {
    const emergence = this.workForm.emergence().value;
    if (change.selected) {
      emergence.set(answer);
    } else if (change.isUserInput && emergence() === answer) {
      emergence.set(null);
    }
  }

  /** Yes selects Harvest, so Save records the harvest, which ends the check. */
  protected chooseHarvest(answer: 'yes' | 'not-yet', change: MatChipSelectionChange): void {
    const harvest = this.workForm.harvest().value;
    if (change.selected) {
      harvest.set(answer);
      if (answer === 'yes') {
        this.workForm.activity().value.set('harvest');
      }
    } else if (change.isUserInput && harvest() === answer) {
      harvest.set(null);
    }
  }

  protected chooseCheck(answer: SoilObservation, change: MatChipSelectionChange): void {
    const check = this.workForm.check().value;
    if (change.selected) {
      check.set(answer);
    } else if (change.isUserInput && check() === answer) {
      check.set(null);
    }
  }

  protected chooseTarget(change: MatSelectChange<string>): void {
    if (change.value === addPlanting) {
      // "Add a planting…" is not a target: the select keeps the previous one.
      change.source.value = this.model().target;
      this.showStep();
    } else {
      this.workForm.target().value.set(change.value);
      // Sowing check answers belong to the planting they were asked for.
      this.workForm.emergence().value.set(null);
      if (this.model().harvest === 'not-yet') {
        this.workForm.harvest().value.set(null);
      }
    }
  }

  protected plantingName(id: string): string {
    const planting = this.plantings().find((candidate) => candidate.id === id);
    return planting ? plantingText(planting, this.language.language()) : '';
  }

  protected suggestionTitle(suggestion: Suggestion): string {
    return suggestionTitle(suggestion, this.language);
  }

  protected activityName(): string {
    const activity = this.model().activity;
    return activity ? this.language.text(activity) : '';
  }

  protected close(): void {
    if (!this.submitting() && !this.flow.busy()) {
      this.dialog.close(this.logged);
    }
  }

  /** Show on the banner: the open suggestion, with Back to the work entry. */
  protected showBannerSuggestion(suggestion: Suggestion): void {
    this.fromBanner.set(true);
    this.showSuggestion(suggestion.id, null);
  }

  protected async respond(response: SuggestionResponse): Promise<void> {
    if (response === 'record' || response === 'remind') {
      this.flow.step.set(response);
      this.resize(workWidth);
      afterNextRender(
        () => (response === 'record' ? this.recordStep() : this.remindStep())?.focusTitle(),
        { injector: this.injector },
      );
      return;
    }
    // Log work continues only with a watering suggestion; sowing checks are Check questions.
    if (response !== 'accept' && response !== 'dismiss') {
      return;
    }
    const result = await (response === 'accept' ? this.flow.accept() : this.flow.dismiss());
    if (result?.ok) {
      this.answered();
    }
  }

  /**
   * After a response: back to the work entry as it was when the suggestion came from the
   * banner, else the dialog closes, its check saved.
   */
  private answered(): void {
    if (this.fromBanner()) {
      this.leaveSuggestion();
    } else {
      this.dialog.close(true);
    }
  }

  /** Back from a response step to the suggestion. */
  protected showSuggestionView(): void {
    this.flow.alert.set(null);
    this.flow.failed.set(null);
    this.flow.step.set('view');
    this.resize(suggestionWidth);
    this.focusSuggestion.set(true);
  }

  /** Back from a suggestion opened from the banner, to the work entry as it was. */
  protected leaveSuggestion(): void {
    if (!this.flow.busy()) {
      this.fromBanner.set(false);
      this.resize(workWidth);
      this.showWork();
    }
  }

  private showSuggestion(suggestionId: string, saved: LocalDate | null): void {
    this.flow.open(this.data.space.gardenId, suggestionId, saved);
    this.step.set('suggestion');
    this.resize(suggestionWidth);
    this.focusSuggestion.set(true);
  }

  private resize(width: string): void {
    if (this.device.wide()) {
      this.dialog.updateSize(width);
    }
  }

  /** Leaves the step unchanged, back to the work entry; not while the planting is saved. */
  protected leaveStep(): void {
    if (!this.plantingForm().submitting()) {
      this.showWork();
    }
  }

  private showWork(): void {
    this.failed.set(false);
    this.step.set('work');
    afterNextRender(() => this.forSelect()?.focus(), { injector: this.injector });
  }

  private showStep(): void {
    this.failed.set(false);
    this.plantingId.set(generateUuidV7());
    this.plantingForm().reset(newPlantingModel(this.data.space.id, this.today()));
    this.step.set('planting');
    afterNextRender(() => this.stepTitle()?.nativeElement.focus(), { injector: this.injector });
  }

  private dismiss(): void {
    if (this.step() === 'planting') {
      this.leaveStep();
    } else if (this.step() === 'suggestion' && this.flow.step() !== 'view') {
      if (!this.flow.busy()) {
        this.showSuggestionView();
      }
    } else if (this.step() === 'suggestion' && this.fromBanner()) {
      this.leaveSuggestion();
    } else {
      this.close();
    }
  }

  private focusFirstInvalid(): void {
    if (this.workForm.activity().invalid()) {
      this.chips()?.focus();
    } else {
      this.workForm().errorSummary()[0]?.fieldTree().focusBoundControl();
    }
  }

  /**
   * The unanswered suggestion a Moist check on the planting would close: one whose latest Dry
   * check is on or before the check's day.
   */
  private closedByMoist(): Suggestion | undefined {
    const suggestion = this.plantingSuggestions().unanswered;
    return suggestion &&
      closesOnMoist(
        { state: suggestion.state, observedOn: suggestion.observedOn },
        this.model().date,
      )
      ? suggestion
      : undefined;
  }

  /**
   * What follows a saved Dry check: its suggestion, unless the check joined one already added
   * to tasks. The check is saved either way, so a failed read still shows the suggestion step,
   * which says the read failed and offers Try again.
   */
  private async afterDry(suggestionId: string): Promise<'show' | 'close'> {
    try {
      const joined = await this.suggestions.get(this.data.space.gardenId, suggestionId);
      return joined && (joined.state.kind === 'open' || joined.state.kind === 'reminded')
        ? 'show'
        : 'close';
    } catch {
      return 'show';
    }
  }

  /**
   * The check answers to record, when any is given for a planting: the soil near the roots,
   * and the sowing checks asked. Yes to harvest is the Harvest activity itself.
   */
  private checkInput(): CheckInput | undefined {
    const work = this.model();
    const { emergence, harvest } = this.answers();
    if (work.target === wholeSpace || (!work.check && !emergence && harvest !== 'not-yet')) {
      return undefined;
    }
    const note = work.note.trim();
    return {
      plantingId: work.target as HortinisUuid,
      date: work.date,
      ...(work.check ? { observation: work.check } : {}),
      ...(emergence ? { emergence } : {}),
      ...(harvest === 'not-yet' ? { harvest } : {}),
      ...(note ? { note } : {}),
    };
  }

  /** Shows a failed save on its field or as a dialog error. */
  private saveFailure(
    failure: ActivityFailure | SuggestionFailure,
    fields: FieldTree<WorkModel>,
  ): ValidationError.WithOptionalFieldTree | undefined {
    switch (failure) {
      case 'other-name-blank':
        return { kind: failure, fieldTree: fields.otherName };
      case 'litres-invalid':
        return { kind: failure, fieldTree: fields.litres };
      case 'date-in-future':
        return { kind: failure, fieldTree: fields.date };
      case 'date-before-sowing': {
        const sown = this.planting()?.date;
        return {
          kind: failure,
          fieldTree: fields.date,
          ...(sown
            ? { message: this.language.text('dateBeforeSowing', { date: this.dateText(sown) }) }
            : {}),
        };
      }
      case 'planting-unavailable':
        this.plantingGone.set(true);
        return undefined;
      case 'garden-unavailable':
        this.gone.set('gardenUnavailable');
        return undefined;
      case 'space-unavailable':
        this.gone.set('spaceUnavailable');
        return undefined;
      default:
        this.failed.set(true);
        afterNextRender(() => this.alert()?.nativeElement.focus(), { injector: this.injector });
        return undefined;
    }
  }

  /** "Water Basil": the watering suggestion of the planting For names. */
  private waterTitle(): string {
    const planting = this.planting();
    const crop = planting ? plantNameText(planting.crop, this.language.language()).text : '';
    return this.language.text('waterCrop', { crop });
  }

  private message(key: 'moistSaved', parameters: Record<string, string>): void {
    this.snackBar.open(this.language.text(key, parameters), undefined, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  private dateText(date: LocalDate): string {
    const today = this.today();
    const near = nearDay(date, today);
    return near
      ? this.language.text(near)
      : dayText(date, dateLocale(this.language.language()), today);
  }

  private workInput() {
    const work = this.model();
    let logged: LoggedWork;
    if (work.activity === 'watering') {
      const litres = parseLitres(work.litres);
      logged =
        litres.valid && litres.litres !== undefined
          ? { kind: 'watering', litres: litres.litres }
          : { kind: 'watering' };
    } else if (work.activity === 'other') {
      logged = { kind: 'other', name: work.otherName };
    } else {
      logged = { kind: work.activity ?? 'weeding' };
    }
    const target: WorkTarget =
      work.target === wholeSpace
        ? { kind: 'space', spaceId: this.data.space.id }
        : { kind: 'planting', plantingId: work.target as HortinisUuid };
    const note = work.note.trim();
    return { work: logged, target, date: work.date, ...(note ? { note } : {}) };
  }
}
