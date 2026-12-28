/** The years a frost date is worked out from (ADR-0027). */
export const frostYears = { first: 1991, last: 2020 };

/** Below this many years with a spring frost, out of 30, a place has none. */
const minimumFrostYears = 15;

/** The days from 1 January to 30 June in the 30 years, 8 of them leap years. */
const springDays = 30 * 181 + 8;

/** The part of those days that must have a temperature. */
const knownShare = 0.95;

const dayMs = 24 * 60 * 60 * 1000;

/** `no-result` when too many temperatures are missing. */
export type FrostResult =
  { kind: 'date'; month: number; day: number } | { kind: 'none' } | { kind: 'no-result' };

/**
 * The average last spring frost: for each year, the last day before 1 July with a minimum at or
 * below 0 °C, then the average day of the years that have one. `days` are `YYYY-MM-DD` in order,
 * with the minimum in °C of each at the same place in `minimums`.
 */
export function lastSpringFrost(
  days: readonly string[],
  minimums: readonly (number | null)[],
): FrostResult {
  let known = 0;
  /** The last frost of each year, in days from 1 March, so a leap year does not shift it. */
  const lastFrosts = new Map<number, number>();
  for (const [index, text] of days.entries()) {
    const [year = 0, month = 0, day = 0] = text.split('-').map(Number);
    const minimum = minimums[index] ?? null;
    if (month > 6 || minimum === null) {
      continue;
    }
    known++;
    if (minimum <= 0) {
      lastFrosts.set(year, (Date.UTC(year, month - 1, day) - Date.UTC(year, 2, 1)) / dayMs);
    }
  }
  if (known < springDays * knownShare) {
    return { kind: 'no-result' };
  }
  if (lastFrosts.size < minimumFrostYears) {
    return { kind: 'none' };
  }
  const sum = [...lastFrosts.values()].reduce((total, offset) => total + offset, 0);
  // 2001 is not a leap year, so the average is a day of every year.
  const average = new Date(Date.UTC(2001, 2, 1 + Math.round(sum / lastFrosts.size)));
  return { kind: 'date', month: average.getUTCMonth() + 1, day: average.getUTCDate() };
}

/** The rule reads January to June as spring, so it does not hold south of the equator. */
export function isSouthern(latitude: number): boolean {
  return latitude < 0;
}

/** A day of every year in words: "6 March". */
export function yearlyDayText(month: number, day: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2001, month - 1, day)));
}
