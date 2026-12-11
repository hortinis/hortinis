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
import { NgTemplateOutlet } from '@angular/common';
import { form, FormField, FormRoot, validate } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialogActions, MatDialogContent, MatDialogTitle } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type CommandResult } from '../../utils/command-result';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { targetText } from '../activity/target-text.rule';
import { plantNameText } from '../planting/crop-search.rule';
import { PastDateField } from '../planting/planting-form/past-date-field';
import { type CatalogEvidence, type SowingSuggestion, type SowingTiming } from '../suggestion';
import { EvidenceBlocks } from './evidence-blocks';
import { type SuggestionAlert } from './suggestion-responses';
import { type SuggestionFailure } from './suggestion-service';

/** Saves the day the crop came up; the view that shows the step runs the command. */
export type SaveCameUp = (date: LocalDate) => Promise<CommandResult<SuggestionFailure> | undefined>;

/**
 * The harvest check that follows when the crop came up on a day: `null` when the catalog
 * gives no counted harvest time, `undefined` while it is read.
 */
export type NextHarvest = (
  cameUpOn: LocalDate,
) => { dueOn: LocalDate; timing: SowingTiming; evidence: CatalogEvidence } | null | undefined;

/**
 * Came up: the day the crop came up, from its sowing day to today, and what follows: the
 * harvest check and the catalog time it is counted from.
 */
@Component({
  imports: [
    EvidenceBlocks,
    FormField,
    FormRoot,
    MatButton,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    MatIcon,
    MatIconButton,
    NgTemplateOutlet,
    PastDateField,
  ],
  selector: 'hortinis-came-up',
  styleUrl: './came-up.scss',
  templateUrl: './came-up.html',
})
export class CameUp {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly suggestion = input.required<SowingSuggestion>();
  readonly save = input.required<SaveCameUp>();
  readonly next = input.required<NextHarvest>();
  readonly alert = input<SuggestionAlert | null>(null);
  /** `sheet` fills a dialog; `panel` fits the Tasks side panel. */
  readonly layout = input<'sheet' | 'panel'>('sheet');

  readonly back = output();

  private readonly title = viewChild<ElementRef<HTMLElement>>('title');

  private readonly model = signal({ date: this.today() });
  protected readonly cameUpForm = form(
    this.model,
    (fields) => {
      validate(fields.date, ({ value }) => {
        if (value() > this.today()) {
          return { kind: 'date-in-future' };
        }
        const sown = this.suggestion().record.date;
        return value() < sown
          ? { kind: 'date-before-sowing', message: this.beforeSowing(sown) }
          : undefined;
      });
    },
    {
      submission: {
        action: async (fields) => {
          const result = await this.save()(this.model().date);
          if (result?.ok === false && result.failure === 'date-before-sowing') {
            return {
              kind: result.failure,
              fieldTree: fields.date,
              message: this.beforeSowing(this.suggestion().record.date),
            };
          }
          if (result?.ok === false && result.failure === 'date-in-future') {
            return { kind: result.failure, fieldTree: fields.date };
          }
          return undefined;
        },
        onInvalid: () => this.cameUpForm.date().focusBoundControl(),
      },
    },
  );

  protected readonly saving = computed(() => this.cameUpForm().submitting());
  protected readonly failed = computed(() => !!this.alert() && !this.saving());
  protected readonly context = computed(() =>
    targetText(this.suggestion().target, this.language.language()),
  );
  /** What follows the chosen day. */
  protected readonly harvest = computed(() => this.next()(this.model().date));
  /** "Next: “Is Carrot ready to harvest?” from 8 October." or why nothing follows. */
  protected readonly nextLine = computed(() => {
    const harvest = this.harvest();
    if (harvest === undefined) {
      return '';
    }
    const crop = plantNameText(this.suggestion().target.crop, this.language.language()).text;
    return harvest
      ? this.language.text('nextHarvest', {
          title: this.language.text('harvestTitle', { crop }),
          date: this.day(harvest.dueOn),
        })
      : this.language.text('noHarvestNext', { crop });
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

  private beforeSowing(sown: LocalDate): string {
    return this.language.text('dateBeforeSowing', { date: this.day(sown) });
  }

  private day(date: LocalDate): string {
    return dayText(date, dateLocale(this.language.language()), this.today());
  }
}
