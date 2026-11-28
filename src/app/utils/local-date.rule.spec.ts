import { toLocalDate } from './local-date.rule';

describe('local dates', () => {
  it('formats the local calendar day of an instant', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(toLocalDate(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });
});
