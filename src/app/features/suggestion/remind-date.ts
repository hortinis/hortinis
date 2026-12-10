import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  type ElementRef,
  inject,
  Injectable,
  Injector,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { form, FormRoot, validate } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import {
  DateAdapter,
  type ErrorStateMatcher,
  MAT_DATE_FORMATS,
  MAT_DATE_LOCALE,
  MAT_NATIVE_DATE_FORMATS,
  NativeDateAdapter,
} from '@angular/material/core';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
  MatDatepickerToggleIcon,
} from '@angular/material/datepicker';
import { MatDialogActions, MatDialogContent, MatDialogTitle } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { type CommandResult } from '../../utils/command-result';
import { dateLocale, dateOf, dayText } from '../../utils/day-text.rule';
import { addDays, type LocalDate, toLocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { targetText } from '../activity/target-text.rule';
import { type Suggestion } from '../suggestion';
import { type SuggestionAlert, suggestionTitle } from './suggestion-responses';
import { type SuggestionFailure } from './suggestion-service';

/** Saves the reminder date; the view that shows the step runs the command. */
export type SaveReminder = (on: LocalDate) => Promise<CommandResult<SuggestionFailure> | undefined>;

/** The display format of the reminder field: "Friday 19 June". */
const reminderInput = 'hortinis-reminder-day';

/** A native date adapter that writes the reminder day with its weekday in the app language. */
@Injectable()
class ReminderDayAdapter extends NativeDateAdapter {
  private readonly language = inject(AppLanguage);
  private readonly todayService = inject(Today);

  override format(date: Date, displayFormat: object | string): string {
    if (displayFormat !== reminderInput) {
      return super.format(date, displayFormat as object);
    }
    const locale = dateLocale(this.language.language());
    return dayText(toLocalDate(date), locale, this.todayService.date(), false, 'long');
  }
}

/** The reminder shortcuts, in days from today, and the day chosen first. */
const reminderShortcuts = {
  remind: {
    days: [
      { key: 'tomorrow', days: 1 },
      { key: 'inThreeDays', days: 3 },
      { key: 'inAWeek', days: 7 },
    ],
    first: 3,
  },
  'ask-again': {
    days: [
      { key: 'inThreeDays', days: 3 },
      { key: 'inAWeek', days: 7 },
      { key: 'inTwoWeeks', days: 14 },
    ],
    first: 7,
  },
} as const;

/**
 * Remind me later, Ask again later (Not yet to a harvest check), and Change reminder date: a
 * day after today, from a shortcut or the calendar. `sheet` fills a dialog, `panel` fits the
 * Tasks side panel and `small` is the Change reminder date dialog.
 */
@Component({
  imports: [
    FormRoot,
    MatButton,
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatDatepickerToggleIcon,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatSuffix,
    NgTemplateOutlet,
  ],
  providers: [
    { provide: DateAdapter, useClass: ReminderDayAdapter },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        ...MAT_NATIVE_DATE_FORMATS,
        display: { ...MAT_NATIVE_DATE_FORMATS.display, dateInput: reminderInput },
      },
    },
    { provide: MAT_DATE_LOCALE, useFactory: () => dateLocale(inject(AppLanguage).language()) },
  ],
  selector: 'hortinis-remind-date',
  styleUrl: './remind-date.scss',
  templateUrl: './remind-date.html',
})
export class RemindDate {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly suggestion = input.required<Suggestion>();
  readonly save = input.required<SaveReminder>();
  readonly alert = input<SuggestionAlert | null>(null);
  readonly layout = input<'sheet' | 'panel' | 'small'>('sheet');
  /** `ask-again` asks when Hortinis should ask a sowing check again. */
  readonly mode = input<'remind' | 'ask-again'>('remind');

  readonly back = output();

  private readonly title = viewChild<ElementRef<HTMLElement>>('title');
  private readonly dateInput = viewChild<ElementRef<HTMLInputElement>>('dateInput');
  private readonly matInput = viewChild(MatInput);
  private readonly injector = inject(Injector);

  protected readonly shortcuts = computed(() => reminderShortcuts[this.mode()].days);
  /** The suggestion's ID; a computed, so a live read of the same suggestion leaves it as is. */
  private readonly suggestionId = computed(() => this.suggestion().id);
  /**
   * The chosen day: the reminder's own date when it has one, else in 3 days. Seeded once per
   * suggestion: a live read emits the same suggestion again after unrelated writes, and must
   * not reset the day the gardener picked.
   */
  private readonly model = linkedSignal({
    source: this.suggestionId,
    computation: () => {
      const state = untracked(() => this.suggestion().state);
      const today = untracked(() => this.today());
      const first = reminderShortcuts[untracked(() => this.mode())].first;
      return {
        on: state.kind === 'reminded' && state.on > today ? state.on : addDays(today, first),
      };
    },
  });
  protected readonly reminderForm = form(
    this.model,
    (reminder) => {
      validate(reminder.on, ({ value }) =>
        value() > this.today() ? undefined : { kind: 'reminder-not-future' },
      );
    },
    {
      submission: {
        action: async (fields) => {
          const result = await this.save()(this.model().on);
          if (result?.ok === false && result.failure === 'reminder-not-future') {
            afterNextRender(() => this.focusField(), { injector: this.injector });
            return { kind: result.failure, fieldTree: fields.on };
          }
          return undefined;
        },
        onInvalid: () => this.focusField(),
      },
    },
  );
  protected readonly on = computed(() => this.model().on);
  protected readonly saving = computed(() => this.reminderForm().submitting());
  /** The form refuses the day: it is not after today. */
  protected readonly refused = computed(
    () => this.reminderForm.on().touched() && this.reminderForm.on().invalid(),
  );

  /** Shows the refused day's error: the field has no forms control of its own. */
  protected readonly errorState: ErrorStateMatcher = { isErrorState: () => this.refused() };

  constructor() {
    // Without a forms control, Material's input reads its error state only when asked.
    afterRenderEffect(() => {
      this.refused();
      this.matInput()?.updateErrorState();
    });
  }

  protected readonly selected = computed(() => dateOf(this.on()));
  protected readonly earliest = computed(() => dateOf(addDays(this.today(), 1)));
  protected readonly titleText = computed(() => suggestionTitle(this.suggestion(), this.language));
  protected readonly context = computed(() =>
    targetText(this.suggestion().target, this.language.language()),
  );
  protected readonly failed = computed(() => !!this.alert() && !this.saving());
  protected readonly askAgain = computed(() => this.mode() === 'ask-again');
  protected readonly heading = computed(() =>
    this.language.text(this.askAgain() ? 'askAgainLater' : 'remindLater'),
  );
  protected readonly question = computed(() =>
    this.askAgain()
      ? this.language.text('askAgainQuestion')
      : this.language.text('remindQuestion', { title: this.titleText() }),
  );

  /** Moves focus to the day, for a refused day. */
  private focusField(): void {
    this.dateInput()?.nativeElement.focus();
  }

  /** Moves focus to the step's title once it is shown. */
  focusTitle(): void {
    this.title()?.nativeElement.focus();
  }

  protected pressed(days: number): boolean {
    return this.on() === addDays(this.today(), days);
  }

  protected choose(days: number): void {
    this.setDay(addDays(this.today(), days));
  }

  protected pick(date: Date | null): void {
    if (date) {
      this.setDay(toLocalDate(date));
    }
  }

  private setDay(on: LocalDate): void {
    const field = this.reminderForm.on();
    field.value.set(on);
    field.markAsTouched();
  }

  protected leave(): void {
    if (!this.saving()) {
      this.back.emit();
    }
  }
}
