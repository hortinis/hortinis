import {
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { form, FormField, FormRoot, validate } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialogActions, MatDialogContent, MatDialogTitle } from '@angular/material/dialog';
import { MatError, MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { NgTemplateOutlet } from '@angular/common';
import { AppLanguage } from '../../localization/app-language';
import { type CommandResult } from '../../utils/command-result';
import { dateLocale, dayText, nearDay } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { parseLitres } from '../activity/litres.rule';
import { targetText } from '../activity/target-text.rule';
import { PastDateField } from '../planting/planting-form/past-date-field';
import { type WateringSuggestion } from '../suggestion';
import { type SuggestionAlert, suggestionTitle } from './suggestion-responses';
import { type SuggestionFailure } from './suggestion-service';

/** Saves the watering; the view that shows the form runs the command. */
export type SaveWatering = (input: {
  date: LocalDate;
  litres?: number;
}) => Promise<CommandResult<SuggestionFailure> | undefined>;

interface WateringModel {
  date: LocalDate;
  litres: string;
}

/**
 * Record watering for a suggestion: a day from its latest Dry check to today, and optional
 * litres. It also covers watering already done.
 */
@Component({
  imports: [
    FormField,
    FormRoot,
    MatButton,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    MatError,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatSuffix,
    NgTemplateOutlet,
    PastDateField,
  ],
  selector: 'hortinis-record-watering',
  styleUrl: './record-watering.scss',
  templateUrl: './record-watering.html',
})
export class RecordWatering {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly suggestion = input.required<WateringSuggestion>();
  readonly save = input.required<SaveWatering>();
  readonly alert = input<SuggestionAlert | null>(null);
  /** `sheet` fills a dialog; `panel` fits the Tasks side panel. */
  readonly layout = input<'sheet' | 'panel'>('sheet');

  readonly back = output();

  private readonly title = viewChild<ElementRef<HTMLElement>>('title');

  private readonly model = signal<WateringModel>({ date: this.today(), litres: '' });
  protected readonly wateringForm = form(
    this.model,
    (watering) => {
      validate(watering.date, ({ value }) => {
        if (value() > this.today()) {
          return { kind: 'date-in-future' };
        }
        const first = this.suggestion().observedOn;
        return value() < first
          ? { kind: 'date-before-observation', message: this.rangeError(first) }
          : undefined;
      });
      validate(watering.litres, ({ value }) =>
        parseLitres(value()).valid ? undefined : { kind: 'litres-invalid' },
      );
    },
    {
      submission: {
        action: async (fields) => {
          const litres = parseLitres(this.model().litres);
          const result = await this.save()({
            date: this.model().date,
            ...(litres.valid && litres.litres !== undefined ? { litres: litres.litres } : {}),
          });
          if (!result || result.ok) {
            return undefined;
          }
          switch (result.failure) {
            case 'litres-invalid':
              return { kind: result.failure, fieldTree: fields.litres };
            case 'date-in-future':
              return { kind: result.failure, fieldTree: fields.date };
            case 'date-before-observation':
              return {
                kind: result.failure,
                fieldTree: fields.date,
                message: this.rangeError(this.suggestion().observedOn),
              };
            default:
              return undefined;
          }
        },
        onInvalid: () => this.wateringForm().errorSummary()[0]?.fieldTree().focusBoundControl(),
      },
    },
  );

  protected readonly saving = computed(() => this.wateringForm().submitting());
  protected readonly failed = computed(() => !!this.alert() && !this.saving());

  protected readonly titleText = computed(() => suggestionTitle(this.suggestion(), this.language));
  protected readonly context = computed(() =>
    targetText(this.suggestion().target, this.language.language()),
  );

  /** "Today only: …" or "From 15 June, the day of your latest observation, to today." */
  protected readonly hint = computed(() => {
    const first = this.suggestion().observedOn;
    return first === this.today()
      ? this.language.text('waterDateToday')
      : this.language.text('waterDateRange', { date: this.day(first) });
  });

  /** "Watering · Spinach · East bed · Yesterday · 2 L". */
  protected readonly summary = computed(() => {
    const parts = [this.language.text('watering'), this.context()];
    const date = this.model().date;
    const near = nearDay(date, this.today());
    parts.push(near ? this.language.text(near) : this.day(date));
    const litres = parseLitres(this.model().litres);
    if (litres.valid && litres.litres !== undefined) {
      parts.push(
        this.language.text('litresAmount', { amount: this.language.number(litres.litres) }),
      );
    }
    return parts.join(' · ');
  });

  /** Moves focus to the step's title once it is shown. */
  focusTitle(): void {
    this.title()?.nativeElement.focus();
  }

  protected leave(): void {
    if (!this.saving()) {
      this.back.emit();
    }
  }

  private rangeError(first: LocalDate): string {
    return this.language.text('dateBeforeObservation', { date: this.day(first) });
  }

  private day(date: LocalDate): string {
    return dayText(date, dateLocale(this.language.language()), this.today());
  }
}
