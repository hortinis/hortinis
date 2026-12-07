import { addDays, type LocalDate } from './local-date.rule';

/** The locale that writes dates in an app language. English dates read "16 June". */
export function dateLocale(language: string): string {
  return language === 'en' ? 'en-GB' : language;
}

/** "today" or "yesterday" when `date` is one of them, else `undefined`. */
export function nearDay(date: LocalDate, today: LocalDate): 'today' | 'yesterday' | undefined {
  if (date === today) {
    return 'today';
  }
  return date === addDays(today, -1) ? 'yesterday' : undefined;
}

/**
 * "16 June", or "16 June 2025" when the year is not the year of `today` or `withYear` is set.
 * `weekday` adds the day of the week: "Tuesday 16 June" or "Tue 16 June". The day is formatted
 * in UTC, so the time zone never shifts it.
 */
export function dayText(
  date: LocalDate,
  locale: string,
  today: LocalDate,
  withYear = false,
  weekday?: 'long' | 'short',
): string {
  const showYear = withYear || date.slice(0, 4) !== today.slice(0, 4);
  return new Intl.DateTimeFormat(locale, {
    weekday,
    day: 'numeric',
    month: 'long',
    year: showYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Local midnight of a calendar day, for date pickers that work with `Date`. */
export function dateOf(date: LocalDate): Date {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}
