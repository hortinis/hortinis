import { type LocalDate } from '../../utils/local-date.rule';

export interface HistoryDay<T> {
  date: LocalDate;
  entries: T[];
}

/**
 * Groups history entries by day, newest day first. Within a day the newest entry comes
 * first, by creation order, which UUIDv7 IDs give. A planting's Cleared entry comes before its
 * Sown or Planted entry of the same day, which has the same ID.
 */
export function historyDays<T extends { id: string; date: LocalDate; type?: string }>(
  entries: readonly T[],
): HistoryDay<T>[] {
  const cleared = (entry: T) => (entry.type === 'planting-cleared' ? 1 : 0);
  const sorted = [...entries].sort(
    (a, b) => descending(a.date, b.date) || descending(a.id, b.id) || cleared(b) - cleared(a),
  );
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
