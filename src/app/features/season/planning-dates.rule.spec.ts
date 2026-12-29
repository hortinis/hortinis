import { type LastFrost } from '../garden';
import { type PlanningWindows } from '../season-draft';
import {
  indoorWindow,
  lastDigInDay,
  nextDates,
  usesOldFrost,
  weeksApart,
} from './planning-dates.rule';
import {
  bean,
  carrot,
  cauliflower,
  courgette,
  cropFacts,
  day,
  frostOn,
  garlic,
  leek,
  lettuce,
  rye,
  tomato,
  windows,
} from './planning-facts.rule.fixture';

const today = day('2027-01-19');
const march = frostOn('06-03');
const never: LastFrost = { kind: 'none', origin: 'gardener' };

const datesOf = (item: PlanningWindows, lastFrost: LastFrost | undefined, on = today) => {
  const next = nextDates(item, lastFrost, on);
  return next && [next.dates.start, next.dates.end, next.reason.rule];
};

describe('nextDates', () => {
  it.each<[string, PlanningWindows, LastFrost | undefined, string[]]>([
    ['tomato', tomato.windows.planted, march, ['2027-05-15', '2027-05-29', 'shared']],
    ['carrot', carrot.windows.sown, march, ['2027-03-15', '2027-03-27', 'shared']],
    ['leek', leek.windows.planted, march, ['2027-03-15', '2027-03-20', 'shared']],
    ['French bean', bean.windows.sown, march, ['2027-04-15', '2027-05-29', 'shared']],
    ['courgette', courgette.windows.planted, march, ['2027-04-15', '2027-05-30', 'shared']],
    [
      'tomato, late',
      tomato.windows.planted,
      frostOn('10-05'),
      ['2027-05-17', '2027-06-15', 'shared'],
    ],
    [
      'courgette, late',
      courgette.windows.planted,
      frostOn('10-05'),
      ['2027-05-24', '2027-05-30', 'shared'],
    ],
    // No shared day: the first calendar window after the frost window.
    ['cauliflower', cauliflower.windows.planted, march, ['2027-03-15', '2027-04-16', 'later']],
    // No shared day, and the calendar is earlier.
    [
      'an early calendar',
      windows([[7, 28]], [['01-02', '28-02']]),
      march,
      ['2027-03-13', '2027-04-03', 'later'],
    ],
    ['lettuce', lettuce.windows.planted, march, ['2027-02-13', '2027-03-13', 'frost']],
    [
      'a day with no calendar',
      windows([[14, 14]], []),
      march,
      ['2027-03-20', '2027-03-20', 'frost'],
    ],
    [
      'tomato, no date',
      tomato.windows.planted,
      undefined,
      ['2027-05-15', '2027-06-15', 'calendar'],
    ],
    ['tomato, no frost', tomato.windows.planted, never, ['2027-05-15', '2027-06-15', 'calendar']],
    // Without a frost date, the next calendar window still open.
    ['carrot, no date', carrot.windows.sown, undefined, ['2027-03-15', '2027-05-16', 'calendar']],
    // Over the year end, open now: never before today.
    ['garlic', garlic.windows.planted, march, ['2027-01-19', '2027-02-28', 'calendar']],
    [
      'a frost window over the year end',
      windows([[-80, -50]], []),
      march,
      ['2027-12-17', '2028-01-16', 'frost'],
    ],
    [
      'a shared window over the year end',
      windows([[-28, -14]], [['15-10', '28-02']]),
      march,
      ['2027-02-06', '2027-02-20', 'shared'],
    ],
  ])('gives %s its dates', (_, item, lastFrost, expected) => {
    expect(datesOf(item, lastFrost)).toEqual(expected);
  });

  it('moves to the next time round once over, and starts today while open', () => {
    expect(datesOf(tomato.windows.planted, march, day('2027-05-20'))?.slice(0, 2)).toEqual([
      '2027-05-20',
      '2027-05-29',
    ]);
    expect(datesOf(tomato.windows.planted, march, day('2027-05-30'))?.slice(0, 2)).toEqual([
      '2028-05-15',
      '2028-05-29',
    ]);
    expect(datesOf(garlic.windows.planted, undefined, day('2027-03-01'))?.slice(0, 2)).toEqual([
      '2027-10-15',
      '2028-02-28',
    ]);
    expect(datesOf(carrot.windows.sown, undefined, day('2027-06-01'))?.slice(0, 2)).toEqual([
      '2027-08-15',
      '2027-09-30',
    ]);
  });

  it.each<[string, PlanningWindows]>([
    ['without a calendar', windows([[14, 14]], [])],
    ['with only an earlier calendar', windows([[14, 14]], [['01-02', '28-02']])],
  ])('keeps “from that day on” open for 84 days after the last frost, %s', (_, item) => {
    const on = (date: string) => datesOf(item, march, day(date))?.slice(0, 2);
    expect(on('2027-03-19')).toEqual(['2027-03-20', '2027-03-20']);
    expect(on('2027-03-21')).toEqual(['2027-03-21', '2027-03-21']);
    expect(on('2027-05-29')).toEqual(['2027-05-29', '2027-05-29']);
    expect(on('2027-05-30')).toEqual(['2028-03-20', '2028-03-20']);
  });

  it('names the rules and the frost date used', () => {
    expect(nextDates(carrot.windows.sown, march, today)?.reason).toEqual({
      rule: 'shared',
      frostRuleId: 'frost-1',
      calendarRuleId: 'calendar-2',
      lastFrost: march,
    });
    expect(nextDates(tomato.windows.planted, undefined, today)?.reason).toEqual({
      rule: 'calendar',
      frostRuleId: 'frost-1',
      calendarRuleId: 'calendar-1',
    });
    expect(nextDates(windows([], []), march, today)).toBeUndefined();
  });
});

describe('indoorWindow', () => {
  const planted = (start: string) =>
    ({ start: 'planted', dates: { start: day(start), end: day(start) } }) as const;

  it.each<[string, Parameters<typeof indoorWindow>[0], string, unknown]>([
    [
      'before it opens',
      planted('2027-05-15'),
      '2027-01-19',
      { due: '2027-03-01', until: '2027-04-15' },
    ],
    [
      'while it is open',
      planted('2027-05-15'),
      '2027-04-10',
      { due: '2027-04-10', until: '2027-04-15' },
    ],
    ['once it is over', planted('2027-05-15'), '2027-04-16', 'over'],
    [
      'for next year',
      planted('2028-05-15'),
      '2027-04-16',
      { due: '2028-03-01', until: '2028-04-15' },
    ],
    [
      'with no date yet',
      { start: 'planted', dates: 'no-date' },
      '2027-04-16',
      { due: '2028-03-01', until: '2028-04-15' },
    ],
    ['for a sown crop', { start: 'sown', dates: 'no-date' }, '2027-01-19', undefined],
  ])('gives the seedlings of tomato %s', (_, row, on, expected) => {
    const found = indoorWindow(row, tomato, march, day(on));
    if (typeof expected === 'object') {
      expect(found).toMatchObject(expected as object);
    } else {
      expect(found).toEqual(expected);
    }
  });

  it('gives the whole window and its reason while it is open', () => {
    expect(indoorWindow(planted('2027-05-15'), tomato, march, day('2027-04-10'))).toMatchObject({
      dates: { start: '2027-03-01', end: '2027-04-15' },
      reason: { rule: 'later', lastFrost: march },
    });
  });

  it('closes a window without an end when planting starts', () => {
    const item = cropFacts({ windows: { indoors: windows([[-42, -42]], []) } });
    const planted = {
      start: 'planted' as const,
      dates: { start: day('2027-05-15'), end: day('2027-05-29') },
    };
    const on = (date: string) => indoorWindow(planted, item, march, day(date));
    expect(on('2027-05-15')).toMatchObject({ due: '2027-05-15', until: '2027-05-15' });
    expect(on('2027-05-16')).toBe('over');
  });

  it('gives none without indoor dates in the catalog', () => {
    expect(indoorWindow(planted('2027-05-15'), courgette, march, today)).toBeUndefined();
    expect(
      indoorWindow(planted('2027-05-15'), { status: 'own-crop' }, march, today),
    ).toBeUndefined();
  });
});

it.each([
  [1, 1],
  [21, 3],
  [31, 5],
  [77, 11],
  [182, 12],
])('sows %i days of picking %i weeks apart', (longestDays, weeks) => {
  expect(weeksApart({ ...bean.harvest.picking!, longestDays })).toBe(weeks);
});

it('digs a green manure in by its longest time or its last cutting month', () => {
  const stay = rye.greenManure!.stays[0]!;
  const dates = { start: day('2027-09-03'), end: day('2027-10-06') };
  expect(lastDigInDay(dates, stay)).toBe('2028-04-30');
  expect(lastDigInDay(dates, { longestDays: 210 })).toBe('2028-05-03');
  expect(lastDigInDay(dates, { longestDays: 100, months: [3, 4] })).toBe('2028-01-14');
  expect(lastDigInDay(dates, { longestDays: 210, months: [12] })).toBe('2027-12-31');
});

it('knows dates that depend on another frost date', () => {
  const row = (windowsOf: PlanningWindows, lastFrost?: LastFrost) => ({
    id: 'row' as never,
    crop: { source: 'own', name: 'Crop' } as const,
    filled: { dates: nextDates(windowsOf, lastFrost, today)!.reason },
  });
  const filled = row(tomato.windows.planted, march);
  expect(usesOldFrost(filled, march)).toBe(false);
  expect(usesOldFrost(filled, { ...march, origin: 'open-meteo' } as LastFrost)).toBe(false);
  expect(usesOldFrost(filled, frostOn('10-04'))).toBe(true);
  expect(usesOldFrost(filled, never)).toBe(true);
  expect(usesOldFrost(row(tomato.windows.planted), march)).toBe(true);
  expect(usesOldFrost(row(tomato.windows.planted), never)).toBe(false);
  // Garlic has no window counted from the frost.
  expect(usesOldFrost(row(garlic.windows.planted, march), frostOn('10-04'))).toBe(false);
});
