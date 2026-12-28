declare const localDateBrand: unique symbol;

/** A calendar day in the gardener's local time zone, formatted as `YYYY-MM-DD`. */
export type LocalDate = string & { readonly [localDateBrand]: true };

export function toLocalDate(instant: Date): LocalDate {
  const year = String(instant.getFullYear()).padStart(4, '0');
  const month = String(instant.getMonth() + 1).padStart(2, '0');
  const day = String(instant.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}` as LocalDate;
}

/** The calendar day `days` days after `date`, or before it when `days` is negative. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10) as LocalDate;
}

/** Whether a day comes every year, so 29 February does not. */
export function isYearlyDay(month: number, day: number): boolean {
  const date = new Date(Date.UTC(2001, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
