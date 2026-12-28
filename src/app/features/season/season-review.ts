import { Component, computed, inject, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { windowText } from '../plan/project-text';
import { plantingText } from '../planting/planting-form/planting-model';
import { type SeasonRow } from '../season-draft';
import { calendarBar, calendarMonths, reviewMonths } from './season-review.rule';
import {
  countedText,
  entryText,
  mainEstimate,
  methodText,
  needsText,
  repeatOfText,
  type SeasonRowView,
} from './season-text';

/** The tasks that will be added with the projects, and why some crop gets none. */
export interface SeedlingsPlan {
  added: { title: string; due: string }[];
  notes: string[];
}

/**
 * The crop projects the draft would create, by the month they start, every repeat on its own
 * line, after the crops that still need something. A larger screen adds a calendar.
 */
@Component({
  imports: [MatButton, MatIcon, MatIconButton, NgTemplateOutlet],
  selector: 'hortinis-season-review',
  styleUrl: './season-review.scss',
  templateUrl: './season-review.html',
})
export class SeasonReview {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly rows = input.required<readonly SeasonRowView[]>();
  readonly wide = input(false);
  readonly gardenName = input('');
  readonly creating = input(false);
  /** The seedlings tasks to add; `undefined` while the catalog is read for them. */
  readonly tasks = input<SeedlingsPlan | undefined>({ added: [], notes: [] });
  /** Why nothing was created. */
  readonly problem = input<MessageKey | null>(null);
  readonly back = output();
  readonly finish = output<SeasonRow>();
  readonly create = output();

  private readonly ready = computed(() => this.rows().filter(({ needs }) => !needs.length));
  protected readonly unfinished = computed(() =>
    this.rows()
      .filter(({ needs }) => needs.length)
      .map(({ row, needs, marks }) => ({
        left: marks.left,
        row,
        name: plantingText(row, this.language.language()),
        needs: needsText(needs, this.language),
      })),
  );
  private readonly reviewed = computed(() => reviewMonths(this.ready().map(({ row }) => row)));
  protected readonly count = computed(() =>
    this.reviewed().reduce((count, { projects }) => count + projects.length, 0),
  );

  /** "9 crop projects from 6 crops" or "8 crop projects ready · 1 crop to finish". */
  protected readonly summary = computed(() => {
    const [count, left] = [this.count(), this.unfinished().length];
    return left
      ? [
          countedText(count, 'projectsReadyOne', 'projectsReadyOther', this.language),
          ...this.taskCount(),
          countedText(left, 'cropsToFinishOne', 'cropsToFinishOther', this.language),
        ].join(' · ')
      : [
          this.language.text('projectsFromCrops', {
            projects: countedText(count, 'projectCountOne', 'projectCountOther', this.language),
            crops: countedText(this.rows().length, 'cropCountOne', 'cropCountOther', this.language),
          }),
          ...this.taskCount(),
        ].join(' · ');
  });
  protected readonly tasksHeading = computed(() =>
    countedText(this.tasks()?.added.length ?? 0, 'tasksAddedOne', 'tasksAddedOther', this.language),
  );
  /** "7 crops have values Hortinis filled in. …" */
  protected readonly toCheck = computed(() => {
    const count = this.ready().filter(({ marks }) => marks.filled.size).length;
    return count
      ? countedText(count, 'filledToCheckOne', 'filledToCheckOther', this.language)
      : undefined;
  });
  protected readonly unfinishedHeading = computed(() =>
    countedText(
      this.unfinished().length,
      'cropsUnfinishedOne',
      'cropsUnfinishedOther',
      this.language,
    ),
  );
  /** Whether the same step can be tried again; a changed draft is reviewed first. */
  protected readonly canRetry = computed(
    () => !!this.problem() && this.problem() !== 'draftChangedElsewhere' && !this.creating(),
  );
  protected readonly createLabel = computed(() => {
    const count = this.count();
    if (this.creating()) {
      return this.language.text('creatingProjects');
    }
    if (!count) {
      return this.language.text('nothingReady');
    }
    return this.unfinished().length
      ? countedText(count, 'createReadyOne', 'createReadyOther', this.language)
      : countedText(count, 'createProjectsOne', 'createProjectsOther', this.language);
  });

  private readonly calendar = computed(() => calendarMonths(this.reviewed()));
  protected readonly calendarNames = computed(() =>
    this.calendar().map((month) => this.monthText(month, { month: 'short' })),
  );
  protected readonly months = computed(() => {
    const calendar = this.calendar();
    const views = new Map(this.ready().map((view) => [view.row.id, view]));
    return this.reviewed().map(({ month, projects }) => ({
      name: month
        ? this.monthText(month, { month: 'long', year: 'numeric' })
        : this.language.text('noDateYet'),
      projects: projects.map(({ row, index, window }) => {
        const view = views.get(row.id);
        const action = methodText(row.start, this.language);
        const dates = window
          ? windowText(window, this.language, this.today())
          : this.language.text('noDateYet');
        return {
          key: `${row.id}/${index}`,
          sow: row.start === 'sown',
          name: plantingText(row, this.language.language()),
          space: view?.space?.name ?? '',
          dates: action ? `${action} · ${dates}` : dates,
          green: !!view?.marks.green,
          filled: view?.marks.filled,
          filledText: view?.marks.filledText,
          tag: view?.marks.tag,
          note: view?.marks.note,
          freeBy: view?.marks.freeBy,
          seedlings: index === 1 ? view?.marks.seedlings : undefined,
          repeat: row.repeat && repeatOfText(row.start, index, row.repeat.count, this.language),
          entry: entryText(row, view?.space, this.language),
          estimate:
            view?.estimate && !view.marks.green
              ? mainEstimate(view.estimate, this.language)
              : undefined,
          bar: window && calendarBar(window, calendar),
        };
      }),
    }));
  });

  private taskCount(): string[] {
    const count = this.tasks()?.added.length;
    return count ? [countedText(count, 'taskCountOne', 'taskCountOther', this.language)] : [];
  }

  private monthText(month: LocalDate, format: Intl.DateTimeFormatOptions): string {
    const locale = dateLocale(this.language.language());
    const text = new Intl.DateTimeFormat(locale, { ...format, timeZone: 'UTC' }).format(
      new Date(`${month}T00:00:00Z`),
    );
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  }
}
