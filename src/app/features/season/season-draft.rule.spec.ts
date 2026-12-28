import { type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import {
  checkRow,
  keepReasons,
  projectPlan,
  projectWindows,
  rowNeeds,
  undoneRows,
  unfilledRows,
} from './season-draft.rule';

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
    ['Sow or Plant too', { start: undefined }, ['space', 'start', 'dates']],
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

describe('filled values', () => {
  const empty: SeasonRow = { id: 'row' as HortinisUuid, crop: { source: 'own', name: 'Bean' } };
  const window = { start: day('2027-04-15'), end: day('2027-05-05') };
  const filled: SeasonRow = {
    ...empty,
    spaceId: bed.id,
    start: 'sown',
    dates: window,
    repeat: { count: 2, weeksApart: 3 },
    entry: { kind: 'area', squareMetres: 6 },
    filled: {
      space: { from: window.start, free: 6 },
      start: { factId: 'spacing' },
      dates: { rule: 'shared', frostRuleId: 'frost', calendarRuleId: 'calendar' },
      repeat: { factId: 'picking' },
      entry: { free: 6, sharedBy: 1 },
    },
  };

  /** The reasons of `filled` without those of some values. */
  const reasonsBut = (...values: string[]) =>
    Object.fromEntries(
      Object.entries(filled.filled!).filter(([value]) => !values.includes(value)),
    ) as SeasonRow['filled'];

  describe('keepReasons', () => {
    it.each<[string, Partial<SeasonRow>]>([
      ['space', { spaceId: pots.id }],
      ['start', { start: 'planted' }],
      ['dates', { dates: { ...window, end: day('2027-05-06') } }],
      ['repeat', { repeat: { count: 3, weeksApart: 3 } }],
      ['entry', { entry: { kind: 'area', squareMetres: 5 } }],
    ])('drops the reason of a changed %s and keeps the others', (value, change) => {
      const changed = { ...filled, ...change };
      expect(keepReasons({ ...changed, filled: undefined }, filled)).toEqual({
        ...changed,
        filled: reasonsBut(value),
      });
    });

    it('keeps the reasons whatever the order of the keys', () => {
      const reordered: SeasonRow = { ...filled, entry: { squareMetres: 6, kind: 'area' } };
      delete reordered.filled;
      expect(keepReasons(reordered, filled).filled).toEqual(filled.filled);
    });

    it('drops why a value was left empty once the gardener enters it', () => {
      const left: SeasonRow = { ...empty, left: { space: 'none-fits', entry: 'needs-space' } };
      expect(keepReasons({ ...empty, spaceId: bed.id }, left)).toEqual({
        ...empty,
        spaceId: bed.id,
        left: { entry: 'needs-space' },
      });
    });

    it('leaves the starting numbers of a repeat to Hortinis, and only those', () => {
      const dated = { ...empty, dates: window };
      const on = { ...dated, repeat: { count: 2, weeksApart: 2 } };
      expect(keepReasons(on, dated).filled).toEqual({ repeat: {} });
      expect(keepReasons({ ...on, repeat: { count: 3, weeksApart: 2 } }, dated)).not.toHaveProperty(
        'filled',
      );
      // The same numbers in a repeat the gardener already had are theirs.
      expect(keepReasons(on, on)).not.toHaveProperty('filled');
    });
  });

  describe('another crop or variety', () => {
    const changes: [string, Partial<SeasonRow>][] = [
      ['another crop', { crop: { source: 'own', name: 'Carrot' } }],
      [
        'a catalog crop for an own name',
        { crop: { source: 'catalog', subjectId: 'bean', release: '1', names: {} } },
      ],
      ['another variety', { variety: { source: 'own', name: 'Contender' } }],
    ];
    /** A row as the form gives it, without reasons. */
    const edited = (row: SeasonRow, change: Partial<SeasonRow>): SeasonRow => {
      const { id, crop, variety, spaceId, start, dates, repeat, entry } = { ...row, ...change };
      return JSON.parse(
        JSON.stringify({ id, crop, variety, spaceId, start, dates, repeat, entry }),
      ) as SeasonRow;
    };
    const change = (row: SeasonRow, fields: Partial<SeasonRow>) =>
      keepReasons(edited(row, fields), row);
    const reasonsFor = { crop: empty.crop };
    const first = { crop: empty.crop, variety: undefined };

    it.each(changes)('keeps the reasons for the first crop apart for %s', (_, fields) => {
      expect(change(filled, fields)).toEqual({ ...filled, ...fields, reasonsFor });
      const left: SeasonRow = { ...empty, left: { space: 'own-crop' } };
      expect(change(left, fields)).toEqual({ ...left, ...fields, reasonsFor });
      expect(change(empty, fields)).toEqual({ ...empty, ...fields });
    });

    it.each(changes)('gives the reasons back after %s and the first crop again', (_, fields) => {
      const half = change(filled, { crop: { source: 'own', name: 'B' } });
      expect(change(change(half, fields), first)).toEqual(filled);
    });

    it('has no crop to name for a repeat just turned on, before any run', () => {
      const dated: SeasonRow = { ...empty, dates: window };
      const on = change(dated, { repeat: { count: 2, weeksApart: 2 } });
      expect(on.filled).toEqual({ repeat: {} });
      expect(change(on, { crop: { source: 'own', name: 'Beans' } })).not.toHaveProperty(
        'reasonsFor',
      );
      const left: SeasonRow = { ...on, left: { repeat: 'too-short' } };
      expect(change(left, { crop: { source: 'own', name: 'Beans' } })).toMatchObject({
        reasonsFor,
      });
    });

    it('keeps a value changed meanwhile the gardener’s', () => {
      const other = change(filled, changes[0]![1]);
      expect(change(change(other, { start: 'planted' }), first)).toEqual({
        ...filled,
        start: 'planted',
        filled: reasonsBut('start'),
      });
    });

    it('takes the same crop of a newer release for the same crop', () => {
      const crop = (release: string) =>
        ({ source: 'catalog', subjectId: 'bean', release, names: { en: release } }) as const;
      const old: SeasonRow = { ...filled, crop: crop('1'), variety: crop('1') };
      const newer = { crop: crop('2'), variety: crop('2') };
      expect(change(old, newer)).toEqual({ ...old, ...newer });
    });

    it.each(changes)('can still be cleared and undone for %s', (_, fields) => {
      const other = change(filled, fields);
      const [cleared] = unfilledRows([other]);
      const starting = { repeat: {} };
      expect(cleared).toEqual({ ...empty, ...fields });
      expect(undoneRows([cleared!], { before: [other], after: [cleared!] })).toEqual([other]);
      expect(unfilledRows([{ ...other, filled: { ...starting } }])).toEqual([
        {
          ...edited(filled, fields),
          repeat: { count: 2, weeksApart: 2 },
          filled: starting,
        },
      ]);

      const before: SeasonRow = { ...empty, left: { space: 'own-crop' } };
      expect(undoneRows([other], { before: [before], after: [filled] })).toEqual([
        { ...before, ...fields, reasonsFor },
      ]);
      expect(undoneRows([other], { before: [empty], after: [filled] })).toEqual([
        { ...empty, ...fields },
      ]);
    });

    it('undoes a run for the new crop back to the values of the first', () => {
      const other = change(filled, changes[0]![1]);
      const again: SeasonRow = {
        ...other,
        entry: { kind: 'area', squareMetres: 3 },
        filled: { ...filled.filled, entry: { free: 3, sharedBy: 1 } },
      };
      delete again.reasonsFor;
      expect(undoneRows([again], { before: [other], after: [again] })).toEqual([other]);
    });
  });

  describe('undoneRows', () => {
    const undo = (row: SeasonRow, before = empty) =>
      undoneRows([row], { before: [before], after: [filled] })[0];

    it('gives back the row before the run', () => {
      expect(undo(filled)).toEqual(empty);
    });

    it('gives back the values an earlier run filled in', () => {
      const earlier: SeasonRow = {
        ...filled,
        entry: { kind: 'area', squareMetres: 8 },
        filled: { ...filled.filled, entry: { free: 8, sharedBy: 1 } },
      };
      expect(undo(filled, earlier)).toEqual(earlier);
    });

    it('keeps a value edited since, even back to the same value', () => {
      expect(undo({ ...filled, filled: reasonsBut('entry') })).toEqual({
        ...empty,
        entry: { kind: 'area', squareMetres: 6 },
      });
    });

    it('takes a repeat edited since away with its dates', () => {
      const repeat = { count: 5, weeksApart: 3 };
      expect(undo({ ...filled, repeat, filled: reasonsBut('repeat') })).toEqual(empty);
    });

    it('leaves the reasons of one crop only, whatever crops the row had', () => {
      const crop = (name: string) => ({ crop: { source: 'own', name } }) as const;
      // Filled in for beans, renamed carrots, filled in again, then renamed leeks and edited.
      const carrots: SeasonRow = { ...filled, ...crop('Carrot'), reasonsFor: crop('Bean') };
      const again: SeasonRow = {
        ...filled,
        ...crop('Carrot'),
        spaceId: pots.id,
        filled: { ...filled.filled, space: { from: window.start, free: 4 } },
        left: { repeat: 'too-short' },
      };
      const leeks: SeasonRow = {
        ...again,
        ...crop('Leek'),
        entry: { kind: 'count', amount: 5 },
        filled: { ...again.filled },
        reasonsFor: crop('Carrot'),
      };
      delete leeks.filled!.entry;

      expect(undoneRows([leeks], { before: [carrots], after: [again] })).toEqual([
        {
          ...carrots,
          ...crop('Leek'),
          entry: { kind: 'count', amount: 5 },
          filled: reasonsBut('entry'),
        },
      ]);
    });

    it('leaves other fields and rows as they are', () => {
      const spacing = { source: 'own', withinRow: 5, betweenRows: 20 } as const;
      expect(undo({ ...filled, spacing })).toEqual({ ...empty, spacing });
      const other = { ...filled, id: 'other' as HortinisUuid };
      expect(undoneRows([other], { before: [empty], after: [filled] })).toEqual([other]);
    });
  });

  describe('unfilledRows', () => {
    it('removes filled values and reasons, and keeps the gardener’s own', () => {
      const mixed: SeasonRow = {
        ...filled,
        filled: reasonsBut('dates', 'repeat'),
        left: { repeat: 'too-short' },
      };
      expect(unfilledRows([filled, mixed, empty])).toEqual([
        empty,
        { ...empty, dates: window, repeat: filled.repeat },
        empty,
      ]);
    });

    it('takes the gardener’s repeat away with filled dates', () => {
      expect(unfilledRows([{ ...filled, filled: reasonsBut('repeat') }])).toEqual([empty]);
    });

    it('keeps a repeat on with the gardener’s dates, with its starting numbers', () => {
      const mine = { ...filled, filled: reasonsBut('dates') };
      const cleared = {
        ...empty,
        dates: window,
        repeat: { count: 2, weeksApart: 2 },
        filled: { repeat: {} },
      };
      expect(unfilledRows([mine])).toEqual([cleared]);
      // Turned on, and no run since.
      expect(unfilledRows([cleared])).toEqual([cleared]);
      expect(undoneRows([cleared], { before: [mine], after: [cleared] })).toEqual([mine]);
    });
  });
});
