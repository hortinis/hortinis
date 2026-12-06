import { type LocalDate } from '../../utils/local-date.rule';

export interface HistoryDay<T> {
  date: LocalDate;
  entries: T[];
}

/**
 * Groups history entries by day, newest day first. Within a day the newest entry comes
 * first, by creation order, which UUIDv7 IDs give.
 */
export function historyDays<T extends { id: string; date: LocalDate }>(
  entries: readonly T[],
): HistoryDay<T>[] {
  const sorted = [...entries].sort((a, b) => descending(a.date, b.date) || descending(a.id, b.id));
  const days: HistoryDay<T>[] = [];
  for (const entry of sorted) {
    const last = days.at(-1);
    if (last?.date === entry.date) {
      last.entries.push(entry);
    } else {
      days.push({ date: entry.date, entries: [entry] });
    }
  }
  return days;
}

function descending(a: string, b: string): number {
  return a < b ? 1 : a > b ? -1 : 0;
}
