import { addDays, type LocalDate, toLocalDate } from './local-date.rule';

describe('local dates', () => {
  it('formats the local calendar day of an instant', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(toLocalDate(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });

  it.each([
    ['2026-06-16', 1, '2026-06-17'],
    ['2026-06-16', -1, '2026-06-15'],
    ['2026-06-16', 0, '2026-06-16'],
    ['2026-01-31', 1, '2026-02-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-03-01', -1, '2028-02-29'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2026-03-29', 1, '2026-03-30'],
    ['2026-10-25', 1, '2026-10-26'],
    ['2026-06-16', 200, '2027-01-02'],
  ])('moves %s by %i days to %s', (date, days, expected) => {
    expect(addDays(date as LocalDate, days)).toBe(expected);
  });
});
