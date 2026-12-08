import { Component, inject, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { targetText } from '../activity/target-text.rule';
import { type Dismissal, type Suggestion } from '../suggestion';
import { suggestionTitle } from './suggestion-responses';

/**
 * Reminders and dismissed, after the last group on Tasks: a collapsed panel with each
 * reminder's date, Show now and Change date, and each dismissed check with Restore.
 */
@Component({
  imports: [MatButton, MatExpansionModule, MatIcon],
  selector: 'hortinis-reminders',
  styleUrl: './reminders.scss',
  templateUrl: './reminders.html',
})
export class Reminders {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly reminders = input<readonly Suggestion[]>([]);
  readonly dismissed = input<readonly Dismissal[]>([]);
  /** Suggestions and plantings being written; their buttons wait. */
  readonly pendingIds = input<ReadonlySet<string>>(new Set());

  readonly showNow = output<Suggestion>();
  readonly changeDate = output<Suggestion>();
  readonly restore = output<Dismissal>();

  protected title(suggestion: Suggestion): string {
    return suggestionTitle(suggestion, this.language);
  }

  protected target(item: Suggestion | Dismissal): string {
    return targetText(item.target, this.language.language());
  }

  /** "Comes back Thursday 18 June". */
  protected comesBack(suggestion: Suggestion): string {
    const on = suggestion.state.kind === 'reminded' ? suggestion.state.on : this.today();
    return this.language.text('comesBack', { date: this.day(on, 'long') });
  }

  protected dismissedOn(dismissal: Dismissal): string {
    return this.language.text('dismissedOn', { date: this.day(dismissal.dismissedOn) });
  }

  private day(date: LocalDate, weekday?: 'long'): string {
    return dayText(date, dateLocale(this.language.language()), this.today(), false, weekday);
  }
}
