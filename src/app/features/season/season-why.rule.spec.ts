import { type LastFrost } from '../garden';
import { type PlantName } from '../planting';
import { type PlanningFacts, type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { nextDates } from './planning-dates.rule';
import {
  bean,
  carrot,
  courgette,
  cropFacts,
  type CropFacts,
  day,
  frostOn,
  lettuce,
  rye,
  tomato,
  windows,
} from './planning-facts.rule.fixture';
import { type PlanningInput } from './planning-space.rule';
import { planSeason } from './season-planning.rule';
import {
  dateBars,
  factsFor,
  filledIn,
  greenGap,
  leftReason,
  reasonState,
  wasFilled,
} from './season-why.rule';

const id = (value: string) => value as HortinisUuid;
const name = (subjectId: string): PlantName => ({
  source: 'catalog',
  subjectId,
  release: 'r13',
  names: { en: subjectId },
});
const today = day('2027-01-19');
const march = frostOn('06-03');
const window = (start: string, end: string) => ({ start: day(start), end: day(end) });
const row = (crop: string, fields: Partial<SeasonRow> = {}): SeasonRow => ({
  id: id(crop),
  crop: name(crop),
  ...fields,
});
const bed: Space = {
  id: id('bed'),
  gardenId: id('garden'),
  name: 'bed',
  sun: 'full-sun',
  rectangle: { x: 0, y: 0, width: 2, length: 3 },
};
const inputOf = (
  rows: [SeasonRow, PlanningFacts][],
  fields: Partial<PlanningInput> = {},
): PlanningInput => ({
  rows: rows.map(([item]) => item),
  spaces: [bed],
  plantings: [],
  projects: [],
  facts: new Map(rows.map(([item, facts]) => [item.id, facts])),
  lastFrost: march,
  today,
  ...fields,
});

describe('dateBars', () => {
  const barsOf = (
    facts: CropFacts,
    start: 'sown' | 'planted',
    lastFrost: LastFrost | undefined = march,
    split = false,
  ) => {
    const next = nextDates(facts.windows[start], lastFrost, today)!;
    return dateBars(next.reason, next.dates, facts.windows[start], split);
  };

  it('shows both windows and the days they share', () => {
    const bars = barsOf(tomato, 'planted')!;
    expect(bars.frost?.window).toEqual(window('2027-03-13', '2027-05-29'));
    expect(bars.calendar?.window).toEqual(window('2027-05-15', '2027-06-15'));
    expect(bars.used).toEqual(window('2027-05-15', '2027-05-29'));
    expect(bars.months).toEqual(['2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01']);
  });

  it('runs a window of a single frost day to the end of the months shown', () => {
    const bars = barsOf(courgette, 'planted')!;
    expect(bars.frost).toMatchObject({ open: true, window: { start: '2027-03-20' } });
    expect(bars.frost!.window.end >= '2027-05-30').toBe(true);
  });

  it('names the other calendar windows', () => {
    expect(barsOf(carrot, 'sown')!.others).toHaveLength(1);
  });

  it('has only the frost dates without a calendar, and only the calendar without a frost', () => {
    const alone = barsOf(lettuce, 'planted')!;
    expect([!!alone.frost, !!alone.calendar]).toEqual([true, false]);
    for (const lastFrost of [undefined, { kind: 'none', origin: 'gardener' } as const]) {
      const next = nextDates(bean.windows.sown, lastFrost, today)!;
      const calendar = dateBars(next.reason, next.dates, bean.windows.sown)!;
      expect([!!calendar.frost, !!calendar.calendar]).toEqual([false, true]);
    }
  });

  it('puts the earlier window first when they share no day', () => {
    const apart = windows([[7, 28]], [['01-02', '28-02']]);
    const next = nextDates(apart, march, today)!;
    expect(next.reason.rule).toBe('later');
    const bars = dateBars(next.reason, next.dates, apart)!;
    expect(bars.calendar?.window).toEqual(window('2027-02-01', '2027-02-28'));
    expect(bars.used).toEqual(next.dates);
  });

  it('covers a window over the year end', () => {
    const winter = windows([], [['15-11', '15-02']]);
    const next = nextDates(winter, undefined, day('2027-11-20'))!;
    expect(dateBars(next.reason, next.dates, winter)).toMatchObject({
      calendar: { window: window('2027-11-15', '2028-02-15') },
      months: ['2027-11-01', '2027-12-01', '2028-01-01', '2028-02-01'],
    });
  });

  it('shows all the days split between several sowings', () => {
    const next = nextDates(bean.windows.sown, march, today)!;
    const first = window('2027-04-15', '2027-05-05');
    expect(dateBars(next.reason, first, bean.windows.sown, true)!.used).toEqual(
      window('2027-04-15', '2027-05-29'),
    );
  });

  it('shows nothing once the catalog has lost a rule', () => {
    const next = nextDates(bean.windows.sown, march, today)!;
    expect(dateBars(next.reason, next.dates, windows([], []))).toBeUndefined();
  });
});

describe('reasonState', () => {
  const filled = () => planSeason(inputOf([[row('tomato', { repeat: undefined }), tomato]]))[0]!;

  it('holds for the crop and the catalog of the run', () => {
    for (const value of filledIn(filled())) {
      expect([value, reasonState(filled(), value, tomato)]).toEqual([value, 'holds']);
    }
  });

  it('does not hold for another crop, but for the numbers a repeat starts with', () => {
    const changed: SeasonRow = {
      ...filled(),
      crop: name('leek'),
      reasonsFor: { crop: name('tomato') },
      repeat: { count: 2, weeksApart: 2 },
      filled: { ...filled().filled, repeat: {} },
    };
    expect(reasonState(changed, 'dates', undefined)).toBe('other-crop');
    expect(reasonState(changed, 'repeat', undefined)).toBe('holds');
  });

  it('says when the catalog no longer has the source', () => {
    const empty = cropFacts();
    expect(reasonState(filled(), 'dates', empty)).toBe('source-gone');
    expect(reasonState(filled(), 'start', empty)).toBe('source-gone');
    expect(reasonState(filled(), 'space', { status: 'no-catalog' })).toBe('source-gone');
  });
});

describe('leftReason', () => {
  it.each<[string, Partial<SeasonRow>, 'space' | 'dates' | 'entry', unknown]>([
    ['no space fits', { left: { space: 'none-fits' } }, 'space', 'none-fits'],
    ['a space was chosen', { left: { space: 'none-fits' }, spaceId: bed.id }, 'space', undefined],
    ['Sow was chosen', { left: { dates: 'needs-method' }, start: 'sown' }, 'dates', undefined],
    ['the amount waits for a space', { left: { entry: 'needs-space' } }, 'entry', 'needs-space'],
    [
      'the space it waited for was chosen',
      { left: { entry: 'needs-space' }, spaceId: bed.id },
      'entry',
      undefined,
    ],
    [
      'the crop changed',
      { left: { space: 'none-fits' }, reasonsFor: { crop: name('leek') } },
      'space',
      undefined,
    ],
  ])('when %s', (_, fields, value, expected) => {
    expect(leftReason(row('tomato', fields), value)).toBe(expected);
  });
});

describe('a row and a run', () => {
  it('is not filled in by a repeat just turned on', () => {
    const repeated = row('bean', { filled: { repeat: {} } });
    expect(wasFilled(repeated)).toBe(false);
    expect(filledIn(repeated)).toEqual([]);
    expect(wasFilled(row('bean', { left: { start: 'both-methods' } }))).toBe(true);
  });

  it('has no facts while those of its new crop are read', () => {
    const input = inputOf([[row('tomato'), tomato]]);
    expect(factsFor(row('tomato'), input)).toBe(tomato);
    expect(factsFor({ ...row('tomato'), crop: name('leek') }, input)).toBeUndefined();
    expect(factsFor(row('tomato'), undefined)).toBeUndefined();
  });
});

describe('greenGap', () => {
  const before = row('bean', {
    spaceId: bed.id,
    start: 'sown',
    dates: window('2027-04-15', '2027-05-29'),
    entry: { kind: 'area', squareMetres: 6 },
  });
  const next = row('pepper', {
    spaceId: bed.id,
    start: 'planted',
    dates: window('2028-06-01', '2028-06-15'),
    entry: { kind: 'area', squareMetres: 6 },
  });
  const gapOf = (...others: [SeasonRow, PlanningFacts][]) => {
    const input = inputOf([...others, [row('rye'), rye]]);
    const planned = planSeason(input).find(({ id: rowId }) => rowId === 'rye')!;
    return { planned, gap: greenGap(planned, input, rye) };
  };

  it('stands between two crops, dug in by the end of its last cutting month', () => {
    const { planned, gap } = gapOf([before, bean], [next, tomato]);
    expect(planned.dates).toMatchObject({ end: '2027-10-06' });
    expect(gap).toMatchObject({
      before: { crop: name('bean') },
      digIn: '2028-04-30',
      next: { crop: name('pepper'), from: '2028-06-01' },
    });
  });

  it('has nothing after it when no crop is planned there', () => {
    const { gap } = gapOf([before, bean]);
    expect(gap).toHaveProperty('before');
    expect(gap).not.toHaveProperty('next');
  });
});
