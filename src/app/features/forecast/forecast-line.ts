import { Component, computed, inject, input, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type ForecastEvaluation } from '../forecast';
import { lineState, shortDay, temperatureText } from './forecast-text.rule';

interface LineText {
  look: 'plain' | 'frost' | 'heat' | 'both' | 'old';
  icons: string[];
  first: string;
  second: string;
  /** The second line is the action, in the primary colour on a phone. */
  action: boolean;
  /** The trailing label on a larger screen. */
  more: string;
}

/**
 * The garden's forecast line on the walk and on Tasks: one button whose two lines say what
 * and when, then the numbers and the count. It opens the form or the forecast view.
 */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-forecast-line',
  styleUrl: './forecast-line.scss',
  templateUrl: './forecast-line.html',
})
export class ForecastLine {
  protected readonly language = inject(AppLanguage);

  /** The garden's evaluation; nothing shows while it is read. */
  readonly evaluation = input<ForecastEvaluation>();
  readonly opened = output();

  protected readonly text = computed((): LineText | undefined => {
    const evaluation = this.evaluation();
    if (!evaluation) {
      return undefined;
    }
    const language = this.language.language();
    const text = this.language.text.bind(this.language);
    const temperature = (value: number) => temperatureText(value, language);
    const state = lineState(evaluation);
    switch (state.kind) {
      case 'empty':
        return {
          look: 'plain',
          icons: ['thermometer'],
          first: text('noForecast'),
          second: text('enterForecast'),
          action: true,
          more: text('enterForecast'),
        };
      case 'expired':
        return {
          look: 'old',
          icons: ['retry'],
          first: text('forecastNeedsUpdating'),
          second:
            evaluation.status === 'expired'
              ? text('forecastPassed', { date: shortDay(evaluation.forecast.date, language) })
              : '',
          action: true,
          more: text('enterNewForecast'),
        };
      case 'none':
        return {
          look: 'plain',
          icons: ['thermometer'],
          first: text('noForecastAlert'),
          second: `${shortDay(state.date, language)} · ${text('forecastRange', {
            low: temperature(state.low),
            high: temperature(state.high),
          })}`,
          action: false,
          more: text('viewForecast'),
        };
      case 'alert': {
        const both = state.warnings.length > 1;
        const frost = state.warnings[0] === 'frost';
        const date = shortDay(state.date, language);
        const numbers = both
          ? text('forecastRange', { low: temperature(state.low), high: temperature(state.high) })
          : frost
            ? text('forecastLowLine', { value: temperature(state.low) })
            : text('forecastHighLine', { value: temperature(state.high) });
        const count = { count: this.language.number(state.listed) };
        let counted: string;
        if (!state.listed) {
          counted = text('noPlantingToCheck');
        } else if (state.allAdded) {
          counted = text('allTasksAdded');
        } else if (state.added) {
          counted = `${text(
            this.language.plural(state.listed, 'forecastPlantingsOne', 'forecastPlantingsOther'),
            count,
          )} · ${text(
            this.language.plural(state.added, 'forecastTasksAddedOne', 'forecastTasksAddedOther'),
            { count: this.language.number(state.added) },
          )}`;
        } else {
          counted = text(
            this.language.plural(state.listed, 'plantingsToCheckOne', 'plantingsToCheckOther'),
            count,
          );
        }
        return {
          look: both ? 'both' : frost ? 'frost' : 'heat',
          icons: both ? ['snowflake', 'sun'] : [frost ? 'snowflake' : 'sun'],
          first: text(
            both ? 'forecastLineBoth' : frost ? 'forecastLineFrost' : 'forecastLineHeat',
            { date },
          ),
          second: `${numbers} · ${counted}`,
          action: false,
          more: text('viewForecast'),
        };
      }
    }
  });

  protected readonly label = computed(() => {
    const text = this.text();
    return text && `${text.first}. ${text.second}. ${this.language.text('openForecast')}`;
  });
}
