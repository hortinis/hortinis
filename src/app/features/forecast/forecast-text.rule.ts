import { type ForecastEvaluation, type Warning } from '../forecast';
import { dateLocale } from '../../utils/day-text.rule';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { forecastDays } from './forecast.rule';

/** "−2 °C" or "0,5 °C": a true minus sign and a no-break space before °C. */
export function temperatureText(value: number, language: string): string {
  const digits = new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(
    Math.abs(value),
  );
  return `${value < 0 ? '−' : ''}${digits}\u00a0°C`;
}

function format(date: LocalDate, language: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(dateLocale(language), { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** "Wed 6 May" or "mer. 6 mai", kept on one line. */
export function shortDay(date: LocalDate, language: string): string {
  return format(date, language, { weekday: 'short', day: 'numeric', month: 'short' })
    .replace(/,/g, '')
    .replace(/ /g, '\u00a0');
}

/** "Wednesday 6 May" or "Mercredi 6 mai". */
export function longDay(date: LocalDate, language: string): string {
  const text = format(date, language, { weekday: 'long', day: 'numeric', month: 'long' }).replace(
    /,/g,
    '',
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A day chip: "Thu" and "7 May" in English, "Jeu." and "7 mai" in French. */
export function dayChip(date: LocalDate, language: string): { weekday: string; day: string } {
  const weekday = format(date, language, { weekday: 'short' });
  return {
    weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    day: format(date, language, { day: 'numeric', month: 'short' }),
  };
}

/** The days a forecast may be for: today through today + 7. */
export function forecastDayList(today: LocalDate): LocalDate[] {
  return Array.from({ length: forecastDays + 1 }, (_, index) => addDays(today, index));
}

/**
 * A temperature as typed: `null` when empty, `undefined` when it is not a number. A minus or
 * a true minus sign is accepted, and a decimal point; French also accepts a decimal comma.
 */
export function parseTemperature(text: string, language: string): number | null | undefined {
  let value = text.trim().replace(/^−/, '-');
  if (!value) {
    return null;
  }
  if (language === 'fr') {
    value = value.replace(',', '.');
  }
  return /^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(value) ? Number(value) : undefined;
}

/** A saved temperature as the form shows it: "−2", or "0,5" in French. */
export function temperatureInput(value: number, language: string): string {
  const digits = String(Math.abs(value));
  return `${value < 0 ? '−' : ''}${language === 'fr' ? digits.replace('.', ',') : digits}`;
}

/** The ± key: adds or removes the minus sign in front of what was typed. */
export function toggleSign(text: string): string {
  const value = text.trim();
  return /^[-−]/.test(value) ? value.slice(1) : `−${value.replace(/^\+/, '')}`;
}

/** What the forecast line shows, in every state. */
export type LineState =
  | { kind: 'empty' | 'expired' }
  | { kind: 'none'; date: LocalDate; low: number; high: number }
  | {
      kind: 'alert';
      warnings: Warning[];
      date: LocalDate;
      low: number;
      high: number;
      /** Distinct plantings listed under the alerts. */
      listed: number;
      /** Rows with a task added, over both alerts. */
      added: number;
      allAdded: boolean;
    };

/** The forecast line's state from a garden's evaluation. */
export function lineState(evaluation: ForecastEvaluation): LineState {
  if (evaluation.status === 'no-forecast') {
    return { kind: 'empty' };
  }
  if (evaluation.status === 'expired') {
    return { kind: 'expired' };
  }
  const { forecast, alerts } = evaluation;
  const { date, low, high } = forecast;
  if (!alerts.length) {
    return { kind: 'none', date, low, high };
  }
  const rows = alerts.flatMap((alert) => alert.rows);
  const added = rows.filter((row) => row.added).length;
  return {
    kind: 'alert',
    warnings: alerts.map(({ warning }) => warning),
    date,
    low,
    high,
    listed: new Set(rows.map(({ target }) => target.plantingId)).size,
    added,
    allAdded: rows.length > 0 && added === rows.length,
  };
}
