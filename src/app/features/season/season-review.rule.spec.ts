import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { type SeasonRow } from '../season-draft';
import { calendarBar, calendarMonths, reviewMonths } from './season-review.rule';

const day = (value: string) => value as LocalDate;
const row = (name: string, fields: Partial<SeasonRow>): SeasonRow => ({
  id: generateUuidV7(),
  crop: { source: 'own', name },
  start: 'sown',
  ...fields,
});
const window = (start: string, end: string) => ({ start: day(start), end: day(end) });

describe('season review', () => {
  const months = reviewMonths([
    row('Later', { dates: 'no-date' }),
    row('Garlic', {
      dates: window('2026-12-20', '2026-12-31'),
      repeat: { count: 2, weeksApart: 2 },
    }),
    row('Leek', { dates: window('2026-12-01', '2027-02-14') }),
  ]);

  it('groups every repeat by the month it starts, over the year end, with no date yet last', () => {
    expect(
      months.map(({ month, projects }) => [
        month,
        projects.map(({ row, index }) => [row.crop.source === 'own' && row.crop.name, index]),
      ]),
    ).toEqual([
      [
        '2026-12-01',
        [
          ['Leek', 1],
          ['Garlic', 1],
        ],
      ],
      ['2027-01-01', [['Garlic', 2]]],
      [undefined, [['Later', 1]]],
    ]);
  });

  it('places the windows on a calendar of equal months', () => {
    const calendar = calendarMonths(months);
    expect(calendar).toEqual(['2026-12-01', '2027-01-01', '2027-02-01']);

    const leek = calendarBar(window('2026-12-01', '2027-02-14'), calendar);
    expect(leek.left).toBe(0);
    expect(leek.width).toBeCloseTo((2.5 * 100) / 3);
    const day31 = calendarBar(window('2027-01-31', '2027-01-31'), calendar);
    expect(day31.left).toBeCloseTo(((1 + 30 / 31) * 100) / 3);
    expect(day31.left + day31.width).toBeCloseTo(200 / 3);
    expect(calendarMonths(reviewMonths([row('Later', { dates: 'no-date' })]))).toEqual([]);
  });
});
