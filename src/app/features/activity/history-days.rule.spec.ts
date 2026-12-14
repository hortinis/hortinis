import { type LocalDate } from '../../utils/local-date.rule';
import { historyDays } from './history-days.rule';

const entry = (id: string, date: string) => ({ id, date: date as LocalDate });

describe('history days', () => {
  it('groups entries by day, newest day first and newest entry first within a day', () => {
    const days = historyDays([
      entry('01', '2026-06-13'),
      entry('05', '2026-06-16'),
      entry('02', '2026-06-15'),
      entry('07', '2026-06-16'),
      entry('09', '2026-06-02'),
      entry('03', '2026-06-15'),
    ]);

    expect(days.map(({ date, entries }) => [date, entries.map(({ id }) => id)])).toEqual([
      ['2026-06-16', ['07', '05']],
      ['2026-06-15', ['03', '02']],
      ['2026-06-13', ['01']],
      ['2026-06-02', ['09']],
    ]);
  });

  it('orders an entry recorded later for an earlier day by its day', () => {
    const days = historyDays([entry('01', '2026-06-16'), entry('02', '2026-06-10')]);

    expect(days.map(({ date }) => date)).toEqual(['2026-06-16', '2026-06-10']);
  });

  it('returns no days for no entries', () => {
    expect(historyDays([])).toEqual([]);
  });

  it('puts a planting’s Cleared entry before its Sown entry of the same day', () => {
    const sown = { id: '01', date: '2026-06-16' as LocalDate, type: 'planting-start' };
    const cleared = { id: '01', date: '2026-06-16' as LocalDate, type: 'planting-cleared' };
    const later = { id: '02', date: '2026-06-16' as LocalDate, type: 'activity' };

    expect(historyDays([sown, later, cleared])[0]?.entries).toEqual([later, cleared, sown]);
  });
});
