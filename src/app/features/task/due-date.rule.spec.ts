import { type LocalDate } from '../../utils/local-date.rule';
import { dueDateAllowed } from './due-date.rule';

const today = '2026-06-16' as LocalDate;

describe('due date', () => {
  it.each([
    ['no date', undefined, undefined, true],
    ['today', '2026-06-16', undefined, true],
    ['a future date', '2026-06-17', undefined, true],
    ['a newly chosen past date', '2026-06-15', undefined, false],
    ['an unchanged stored past date', '2026-06-10', '2026-06-10', true],
    ['a different past date on change', '2026-06-11', '2026-06-10', false],
    ['today instead of a stored past date', '2026-06-16', '2026-06-10', true],
    ['no date instead of a stored past date', undefined, '2026-06-10', true],
  ])('allows %s: %s', (_, due, storedDue, allowed) => {
    expect(
      dueDateAllowed(due as LocalDate | undefined, today, storedDue as LocalDate | undefined),
    ).toBe(allowed);
  });
});
