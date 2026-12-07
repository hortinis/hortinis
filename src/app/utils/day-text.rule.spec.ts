import { dateLocale, dateOf, dayText, nearDay } from './day-text.rule';
import { type LocalDate, toLocalDate } from './local-date.rule';

const day = (text: string) => text as LocalDate;

describe('day text', () => {
  it('writes English dates in British style and French dates in French', () => {
    expect(dayText(day('2026-06-16'), dateLocale('en'), day('2026-06-16'))).toBe('16 June');
    expect(dayText(day('2026-06-16'), dateLocale('fr'), day('2026-06-16'))).toBe('16 juin');
  });

  it('adds the year for another year or on request', () => {
    expect(dayText(day('2025-12-31'), 'en-GB', day('2026-01-01'))).toBe('31 December 2025');
    expect(dayText(day('2026-05-12'), 'en-GB', day('2026-06-16'), true)).toBe('12 May 2026');
  });

  it('adds the day of the week on request', () => {
    const today = day('2026-06-16');
    expect(dayText(today, 'en-GB', today, false, 'long')).toBe('Tuesday 16 June');
    expect(dayText(day('2026-06-20'), 'en-GB', today, false, 'short')).toBe('Sat 20 June');
    expect(dayText(today, 'fr', today, false, 'long')).toBe('mardi 16 juin');
  });

  it('names today and yesterday across a month', () => {
    expect(nearDay(day('2026-07-01'), day('2026-07-01'))).toBe('today');
    expect(nearDay(day('2026-06-30'), day('2026-07-01'))).toBe('yesterday');
    expect(nearDay(day('2026-06-29'), day('2026-07-01'))).toBeUndefined();
  });

  it('converts a calendar day to local midnight and back', () => {
    const date = dateOf(day('2026-03-29'));
    expect(date.getHours()).toBe(0);
    expect(toLocalDate(date)).toBe('2026-03-29');
  });
});
