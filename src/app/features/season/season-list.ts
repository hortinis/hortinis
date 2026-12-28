import { Component, computed, inject, input, output } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { AppLanguage } from '../../localization/app-language';
import { Today } from '../../utils/today';
import { windowText } from '../plan/project-text';
import { plantingText } from '../planting/planting-form/planting-model';
import { type SeasonRow } from '../season-draft';
import {
  entryText,
  mainEstimate,
  methodText,
  needsText,
  repeatsText,
  type SeasonRowView,
} from './season-text';

/** The crops of the season draft on a phone, each with what it still needs. */
@Component({
  imports: [MatIcon, MatIconButton, MatMenu, MatMenuItem, MatMenuTrigger],
  selector: 'hortinis-season-list',
  styleUrl: './season-list.scss',
  templateUrl: './season-list.html',
})
export class SeasonList {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly rows = input.required<readonly SeasonRowView[]>();
  readonly openRow = output<SeasonRow>();
  readonly removeRow = output<SeasonRow>();

  protected readonly items = computed(() =>
    this.rows().map((view) => {
      const { row, space, needs, estimate } = view;
      const { dates, repeat, start } = row;
      return {
        row,
        icon: !start ? 'hortinis:leaf' : start === 'sown' ? 'hortinis:sown' : 'hortinis:plant',
        name: plantingText(row, this.language.language()),
        own: row.crop.source === 'own',
        line: [
          methodText(start, this.language),
          dates === 'no-date'
            ? this.language.text('noDateYet')
            : dates && windowText(dates, this.language, this.today()),
          space?.name,
        ]
          .filter(Boolean)
          .join(' · '),
        repeats: repeat && repeatsText(start, repeat, this.language),
        entry: entryText(row, space, this.language),
        estimate: estimate && mainEstimate(estimate, this.language),
        needs: needsText(needs, this.language),
      };
    }),
  );
}
