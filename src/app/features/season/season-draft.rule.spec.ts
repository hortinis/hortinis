import { type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { checkRow, projectPlan, projectWindows, rowNeeds } from './season-draft.rule';

const day = (value: string) => value as LocalDate;
const dates = { start: day('2026-12-20'), end: day('2026-12-31') };

const row = (fields: Partial<SeasonRow> = {}): SeasonRow => ({
  id: 'row' as HortinisUuid,
  crop: { source: 'own', name: 'Radish' },
  start: 'sown',
  ...fields,
});

const bed: Space = {
  id: 'bed' as HortinisUuid,
  gardenId: 'garden' as HortinisUuid,
  name: 'Bed',
  rectangle: { x: 0, y: 0, width: 6, length: 1.2 },
};
const pots: Space = { id: 'pots' as HortinisUuid, gardenId: bed.gardenId, name: 'Pots' };

describe('checkRow', () => {
  it.each<[string, Partial<SeasonRow>, string | undefined]>([
    ['a crop alone', {}, undefined],
    ['no date yet', { dates: 'no-date' }, undefined],
    ['a reversed window', { dates: { start: dates.end, end: dates.start } }, 'window-reversed'],
    ['12 repeats', { dates, repeat: { count: 12, weeksApart: 12 } }, undefined],
    ['1 repeat', { dates, repeat: { count: 1, weeksApart: 3 } }, 'repeat-invalid'],
    ['13 repeats', { dates, repeat: { count: 13, weeksApart: 3 } }, 'repeat-invalid'],
    ['0 weeks apart', { dates, repeat: { count: 2, weeksApart: 0 } }, 'repeat-invalid'],
    ['13 weeks apart', { dates, repeat: { count: 2, weeksApart: 13 } }, 'repeat-invalid'],
    [
      'a repeat without dates',
      { dates: 'no-date', repeat: { count: 2, weeksApart: 3 } },
      'repeat-invalid',
    ],
    ['100 000 seeds', { entry: { kind: 'count', amount: 100_000 } }, undefined],
    ['half a seed', { entry: { kind: 'count', amount: 0.5 } }, 'amount-invalid'],
    ['an area', { entry: { kind: 'area', squareMetres: 0.5 } }, undefined],
    ['no area', { entry: { kind: 'area', squareMetres: 0 } }, 'amount-invalid'],
    ['an endless harvest', { entry: { kind: 'harvest', kilograms: Infinity } }, 'amount-invalid'],
    [
      'an own spacing of 0',
      { spacing: { source: 'own', withinRow: 0, betweenRows: 20 } },
      'spacing-invalid',
    ],
  ])('checks %s', (_name, fields, problem) => {
    expect(checkRow(row(fields))).toBe(problem);
  });
});

describe('rowNeeds', () => {
  it.each<[string, Partial<SeasonRow>, string[]]>([
    ['nothing with a space and dates', { spaceId: bed.id, dates }, []],
    ['nothing with no date yet', { spaceId: bed.id, dates: 'no-date' }, []],
    ['both', {}, ['space', 'dates']],
    ['a space of this garden', { spaceId: 'other' as HortinisUuid, dates }, ['space']],
    [
      'the size of a whole space',
      { spaceId: pots.id, dates, entry: { kind: 'whole-space' } },
      ['space-size'],
    ],
    [
      'nothing for a whole space on the plan',
      { spaceId: bed.id, dates, entry: { kind: 'whole-space' } },
      [],
    ],
  ])('needs %s', (_name, fields, needs) => {
    expect(rowNeeds(row(fields), [bed, pots])).toEqual(needs);
  });
});

describe('projectWindows', () => {
  it('shifts each repeat by whole weeks, over the year end', () => {
    expect(projectWindows(row({ dates, repeat: { count: 3, weeksApart: 3 } }))).toEqual([
      dates,
      { start: '2027-01-10', end: '2027-01-21' },
      { start: '2027-01-31', end: '2027-02-11' },
    ]);
  });

  it('gives one project without a repeat or a date', () => {
    expect(projectWindows(row({ dates }))).toEqual([dates]);
    expect(projectWindows(row({ dates: 'no-date' }))).toEqual([undefined]);
  });
});

describe('projectPlan', () => {
  it.each<[string, SeasonRow['entry'], object]>([
    ['nothing', undefined, {}],
    ['a number', { kind: 'count', amount: 60 }, { amount: 60 }],
    ['a harvest', { kind: 'harvest', kilograms: 10 }, { goal: { kind: 'harvest', kilograms: 10 } }],
    ['the whole space', { kind: 'whole-space' }, { goal: { kind: 'area', squareMetres: 7.2 } }],
  ])('plans %s', (_name, entry, plan) => {
    expect(projectPlan(row(entry ? { entry } : {}), bed)).toEqual(plan);
  });
});
