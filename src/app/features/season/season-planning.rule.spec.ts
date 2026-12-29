import { type CropProject } from '../crop-project';
import { type Planting, type PlantName } from '../planting';
import { type PlanningFacts, type SeasonRow } from '../season-draft';
import { type Space, type SpaceSun } from '../space';
import { type HortinisUuid } from '../../utils/uuid-v7';
import {
  asparagus,
  bean,
  carrot,
  clover,
  cornSalad,
  courgette,
  cropFacts,
  day,
  frostOn,
  garlic,
  leek,
  lettuce,
  onion,
  pepper,
  phacelia,
  rye,
  squash,
  tomato,
  windows,
} from './planning-facts.rule.fixture';
import { type PlanningInput, spaceProblems } from './planning-space.rule';
import { planSeason, runChanges } from './season-planning.rule';

const id = (value: string) => value as HortinisUuid;
const gardenId = id('garden');
const window = (start: string, end = start) => ({ start: day(start), end: day(end) });
const area = (squareMetres: number) => ({ kind: 'area', squareMetres }) as const;
const plants = (amount: number) => ({ kind: 'count', amount }) as const;

/** A crop with its facts; the facts are looked up by the ID of what holds it. */
type Known<T> = [T, PlanningFacts];

const name = (value: string): PlantName => ({
  source: 'catalog',
  subjectId: value,
  release: 'r13',
  names: { en: value },
});

const row = (
  rowId: string,
  facts: PlanningFacts,
  fields: Partial<SeasonRow> = {},
): Known<SeasonRow> => [{ id: id(rowId), crop: name(rowId), ...fields }, facts];

const planting = (
  plantingId: string,
  facts: PlanningFacts,
  spaceId: string,
  date: string,
  fields: Partial<Planting> = {},
): Known<Planting> => [
  {
    id: id(plantingId),
    gardenId,
    spaceId: id(spaceId),
    crop: name(plantingId),
    start: 'planted',
    date: day(date),
    ...fields,
  },
  facts,
];

const project = (
  projectId: string,
  facts: PlanningFacts,
  spaceId: string,
  fields: Partial<CropProject> = {},
): Known<CropProject> => [
  {
    id: id(projectId),
    gardenId,
    spaceId: id(spaceId),
    crop: name(projectId),
    start: 'planted',
    earlierWindows: [],
    ...fields,
  },
  facts,
];

/** A space 1 m wide, so its length is its area; without one it is not on the plan. */
const space = (spaceId: string, length?: number, sun?: SpaceSun): Space => ({
  id: id(spaceId),
  gardenId,
  name: spaceId,
  ...(length ? { rectangle: { x: 0, y: 0, width: 1, length } } : {}),
  ...(sun ? { sun } : {}),
});

function inputOf(
  spaces: Space[],
  rows: Known<SeasonRow>[],
  others: {
    plantings?: Known<Planting>[];
    projects?: Known<CropProject>[];
    lastFrost?: PlanningInput['lastFrost'];
    today?: string;
  } = {},
): PlanningInput {
  const { plantings = [], projects = [], today = '2027-01-19' } = others;
  return {
    spaces,
    rows: rows.map(([item]) => item),
    plantings: plantings.map(([item]) => item),
    projects: projects.map(([item]) => item),
    facts: new Map([...rows, ...plantings, ...projects].map(([item, facts]) => [item.id, facts])),
    lastFrost: 'lastFrost' in others ? others.lastFrost : frostOn('06-03'),
    today: day(today),
  };
}

/** The planned rows by ID. */
function plan(...args: Parameters<typeof inputOf>): Record<string, SeasonRow> {
  return Object.fromEntries(planSeason(inputOf(...args)).map((item) => [item.id, item]));
}

const problemsOf = (rowId: string, input: PlanningInput) =>
  Object.fromEntries(
    spaceProblems(
      input.rows.find((item) => item.id === rowId)!,
      input,
    ).map((found) => [found.spaceId, found.problems]),
  );

const bed = space('bed', 10, 'full-sun');

describe('what is filled in', () => {
  it('fills every empty value with its reason', () => {
    const { tomato: filled } = plan([bed], [row('tomato', tomato, { entry: plants(4) })]);
    expect(filled).toEqual({
      id: 'tomato',
      crop: name('tomato'),
      entry: plants(4),
      spaceId: 'bed',
      start: 'planted',
      dates: window('2027-05-15', '2027-05-29'),
      filled: {
        space: { from: '2027-05-15', free: 10, needs: 2, sun: 'full-sun' },
        start: { factId: 'spacing-planted' },
        dates: {
          rule: 'shared',
          frostRuleId: 'frost-1',
          calendarRuleId: 'calendar-1',
          lastFrost: frostOn('06-03'),
        },
      },
    });
  });

  it('never changes what the gardener entered', () => {
    const own: Partial<SeasonRow> = {
      spaceId: id('pots'),
      start: 'sown',
      dates: window('2027-02-01'),
      entry: plants(3),
      repeat: { count: 4, weeksApart: 1 },
      seedlings: true,
      spacing: { source: 'own', withinRow: 10, betweenRows: 10 },
    };
    const [known] = row('tomato', tomato, own);
    expect(plan([bed, space('pots', 1, 'shade')], [[known, tomato]])['tomato']).toEqual(known);
  });

  it.each<[string, PlanningFacts, Partial<SeasonRow>]>([
    ['own-crop', { status: 'own-crop' }, {}],
    ['lasting', asparagus, {}],
    ['not-in-catalog', { ...cropFacts(), kind: 'missing' }, {}],
  ])('leaves a crop that is %s to the gardener', (reason, facts) => {
    expect(plan([bed], [row('crop', facts, { entry: plants(2) })])['crop']?.left).toEqual({
      space: reason,
      start: reason,
      dates: reason,
    });
  });

  it('replaces the values filled in for another crop, and their reasons', () => {
    const { crop: filled } = plan([bed], [row('crop', bean)]);
    const renamed = { ...filled!, crop: name('tomato'), reasonsFor: { crop: name('crop') } };
    const again = plan([bed], [[renamed, tomato]])['crop'];
    expect(again).toEqual(plan([bed], [row('crop', tomato, { crop: name('tomato') })])['crop']);
    expect(again).not.toHaveProperty('reasonsFor');
    // The gardener's own crop keeps none of them.
    expect(plan([bed], [[renamed, { status: 'own-crop' }]])['crop']).toEqual({
      id: 'crop',
      crop: name('tomato'),
      left: { space: 'own-crop', start: 'own-crop', dates: 'own-crop', entry: 'own-crop' },
    });
  });

  it('waits for Sow or Plant when the catalog has both, or none', () => {
    const rows = [
      row('onion', onion),
      row('placed', onion, { spaceId: id('bed') }),
      row('none', cropFacts()),
      row('chosen', onion, { start: 'planted' }),
    ];
    const planned = plan([bed], rows);
    const waiting = { dates: 'needs-method', space: 'needs-method', entry: 'needs-space' };
    expect(planned['onion']?.left).toEqual({ start: 'both-methods', ...waiting });
    expect(planned['placed']?.left).toEqual({
      start: 'both-methods',
      dates: 'needs-method',
      entry: 'needs-method',
    });
    expect(planned['none']?.left).toEqual({ start: 'no-default', ...waiting });
    expect(planned['chosen']).toMatchObject({
      dates: window('2027-03-01', '2027-03-13'),
      spaceId: 'bed',
    });
  });

  it('says when dates are missing', () => {
    const undated = cropFacts({ spacing: { sown: [10, 10] }, sown: 50, picking: 10 });
    const planned = plan(
      [bed],
      [
        row('undated', undated),
        row('later', bean, { dates: 'no-date', spaceId: id('bed') }),
        row('nowhere', bean, { dates: 'no-date' }),
      ],
    );
    expect(planned['undated']?.left).toEqual({
      dates: 'no-dates',
      space: 'needs-dates',
      entry: 'needs-space',
    });
    expect(planned['later']).toMatchObject({ dates: 'no-date', left: { entry: 'needs-dates' } });
    expect(planned['nowhere']?.left).toEqual({ space: 'needs-dates', entry: 'needs-space' });
  });
});

describe('choosing a space', () => {
  const chosen = (
    spaces: Space[],
    facts: PlanningFacts,
    others?: Parameters<typeof inputOf>[2],
    fields: Partial<SeasonRow> = { entry: area(2) },
  ) => plan(spaces, [row('crop', facts, fields)], others)['crop'];

  it('needs the right sun, but not a known one', () => {
    expect(chosen([space('north', 4, 'partial-shade'), bed], tomato)?.spaceId).toBe('bed');
    expect(chosen([space('north', 4, 'partial-shade'), bed], leek)?.spaceId).toBe('north');
    const patio = chosen([space('patio', 4), bed], tomato);
    expect(patio?.spaceId).toBe('patio');
    expect(patio?.filled?.space).not.toHaveProperty('sun');
    expect(chosen([space('north', 4, 'shade')], tomato)?.left).toEqual({ space: 'none-fits' });
  });

  it('never takes a space that is not on the plan', () => {
    expect(chosen([space('pots')], tomato)).toMatchObject({
      dates: window('2027-05-15', '2027-05-29'),
      left: { space: 'none-on-plan' },
    });
    expect(chosen([space('pots'), bed], tomato)?.spaceId).toBe('bed');
    expect(chosen([space('pots')], tomato, {}, { spaceId: id('pots') })?.left).toEqual({
      entry: 'space-not-on-plan',
    });
  });

  it('takes the smallest that fits the largest estimate', () => {
    const spaces = [space('large', 8), space('small', 3), space('tiny', 1)];
    expect(chosen(spaces, tomato)?.spaceId).toBe('small');
    // 10 kg of carrots at 3 to 6 kg/m² need up to 3.33 m².
    const kilograms = { kind: 'harvest', kilograms: 10 } as const;
    expect(chosen(spaces, carrot, {}, { entry: kilograms })?.spaceId).toBe('large');
    expect(chosen(spaces, courgette, {}, {})?.spaceId).toBe('tiny');
    expect(chosen(spaces, squash, {}, {})?.spaceId).toBe('small');
    expect(chosen(spaces, tomato, {}, { entry: { kind: 'whole-space' } })?.spaceId).toBe('tiny');
  });

  it('is free again the day after the longest harvest', () => {
    const before = (end: string) => ({
      projects: [project('tomato', tomato, 'bed', { window: window('2027-05-15', end) })],
      lastFrost: undefined,
    });
    const autumn = { dates: window('2027-12-13'), start: 'planted' as const };
    expect(chosen([bed], garlic, before('2027-05-29'), autumn)?.spaceId).toBe('bed');
    expect(chosen([bed], garlic, before('2027-05-30'), autumn)?.left).toMatchObject({
      space: 'none-fits',
    });
  });

  it.each<[string, Known<Planting>, boolean]>([
    ['past its harvest', planting('old', carrot, 'bed', '2026-04-20', { start: 'sown' }), false],
    ['with no known end', planting('old', cropFacts(), 'bed', '2026-12-01'), false],
    ['that is lasting', planting('old', asparagus, 'bed', '2020-03-01'), false],
    ['with an own name', planting('old', { status: 'own-crop' }, 'bed', '2026-04-20'), false],
    [
      'that is cleared',
      planting('old', carrot, 'bed', '2026-04-20', { cleared: day('2026-09-01') }),
      true,
    ],
    ['with a small amount', planting('old', asparagus, 'bed', '2020-03-01', { amount: 4 }), true],
  ])('counts a planting %s', (_, old, free) => {
    expect(chosen([bed], tomato, { plantings: [old] })?.spaceId).toBe(free ? 'bed' : undefined);
  });

  it('counts projects by their dates and goals', () => {
    const during = window('2027-05-15');
    const place = (fields: Partial<CropProject>) =>
      chosen([bed], tomato, { projects: [project('plan', pepper, 'bed', fields)] })?.spaceId;
    expect(place({ window: during })).toBeUndefined();
    expect(place({ window: during, goal: area(8) })).toBe('bed');
    expect(place({ window: during, goal: area(8.1) })).toBeUndefined();
    expect(place({ window: during, amount: 10 })).toBe('bed');
    expect(place({})).toBe('bed');
    // Overdue: it can still be planted today, until 30 June 2027 at the latest.
    expect(place({ window: window('2026-06-01') })).toBeUndefined();
  });

  const years = (kept: number) => [2027 - kept, 2027 - kept - 1] as const;
  it.each<[string, PlanningFacts, number]>([
    ['onion', garlic, 5],
    ['cabbage', cropFacts({ family: 'cabbage' }), 4],
    ['nightshade', tomato, 4],
    ['carrot', carrot, 4],
    ['squash', courgette, 3],
    ['pea', bean, 3],
    ['beet', cropFacts({ family: 'beet' }), 3],
    ['lettuce', lettuce, 3],
    ['grass', cropFacts({ family: 'grass' }), 3],
  ])('keeps the %s family away for its years', (_, facts, kept) => {
    const crop: PlanningFacts = {
      ...(facts as typeof bean),
      ...{ defaults: bean.defaults, harvest: bean.harvest, windows: bean.windows },
    };
    const grown = (year: number) => ({
      plantings: [
        planting('old', crop, 'near', `${year - 1}-11-01`, { cleared: day(`${year}-06-01`) }),
      ],
    });
    const spaces = [space('near', 4), space('far', 8)];
    const [conflict, free] = years(kept);
    expect(chosen(spaces, crop, grown(conflict))?.spaceId).toBe('far');
    expect(chosen(spaces, crop, grown(free))?.spaceId).toBe('near');
    // A preference never blocks a crop.
    expect(chosen([space('near', 4)], crop, grown(conflict))?.filled?.space?.before).toEqual({
      kind: 'same-family',
      crop: name('old'),
      year: conflict,
    });
  });

  it('counts the family of projects, later ones too, but not “Other”', () => {
    const spaces = [space('near', 4), space('far', 8)];
    const projects = [
      project('plan', pepper, 'near', { window: window('2028-06-01'), goal: area(1) }),
    ];
    expect(chosen(spaces, tomato, { projects })?.spaceId).toBe('far');
    const other = [
      planting('old', cornSalad, 'near', '2026-08-01', { cleared: day('2026-12-01') }),
    ];
    expect(chosen(spaces, cornSalad, { plantings: other })?.spaceId).toBe('near');
  });

  it('prefers the next step of the rotation to a smaller space', () => {
    const cleared = (facts: PlanningFacts) => ({
      plantings: [
        planting('old', facts, 'far', '2026-05-01', { cleared: day('2026-10-01') }),
        planting('older', bean, 'far', '2025-05-01', { cleared: day('2025-10-01') }),
      ],
    });
    const spaces = [space('near', 4), space('far', 8)];
    const after = (facts: PlanningFacts, next: PlanningFacts) =>
      chosen(spaces, next, cleared(facts))?.spaceId;
    const beans = { ...bean, family: { ...bean.family!, family: 'other' as const } };
    expect(after(tomato, beans)).toBe('far');
    expect(after(beans, lettuce)).toBe('far');
    expect(after(lettuce, leek)).toBe('far');
    expect(after(leek, courgette)).toBe('far');
    expect(after(lettuce, courgette)).toBe('near');
    expect(chosen(spaces, beans, cleared(tomato))?.filled?.space?.before).toEqual({
      kind: 'follows',
      crop: name('old'),
      year: 2026,
    });
  });
});

/** The bed of the approved design: 14 m², with corn salad and sweet pepper planned. */
describe('the free area', () => {
  const east = space('east', 14, 'full-sun');
  const projects = [
    project('cornSalad', cornSalad, 'east', {
      start: 'sown',
      goal: area(6),
      window: window('2027-08-08', '2027-08-31'),
    }),
    project('pepper', pepper, 'east', { window: window('2028-06-01', '2028-06-15') }),
  ];
  const rows = (squashes: number): Known<SeasonRow>[] => [
    row('bean', bean),
    row('carrot', carrot, { entry: { kind: 'harvest', kilograms: 10 } }),
    row('courgette', courgette, { entry: plants(2) }),
    row('squash', squash, { entry: plants(squashes) }),
    row('rye', rye),
  ];

  it('goes to crops with an amount, then to the others, then to green manures', () => {
    const planned = plan([east], rows(4), { projects });
    expect(planned['courgette']?.filled?.space).toMatchObject({ free: 8, needs: 2 });
    expect(planned['squash']?.left).toEqual({ space: 'none-fits' });
    expect(planned['bean']).toMatchObject({
      entry: area(6),
      filled: { space: { from: '2027-04-15', free: 6 }, entry: { free: 6, sharedBy: 1 } },
    });
    expect(planned['rye']).toMatchObject({
      start: 'sown',
      dates: window('2027-09-03', '2027-10-06'),
      entry: area(6),
      filled: {
        start: { factId: 'stay-1' },
        dates: {
          rule: 'green-manure',
          emptyFrom: '2027-09-03',
          next: { crop: name('pepper'), from: '2028-06-01' },
        },
      },
    });
  });

  it('shrinks a filled area on a second run, and gives the same result twice', () => {
    const before = planSeason(inputOf([east], rows(4), { projects }));
    const facts = [bean, carrot, courgette, squash, rye];
    const again = (items: SeasonRow[]) =>
      planSeason(
        inputOf(
          [east],
          items.map((item, index) => [item, facts[index]!]),
          { projects },
        ),
      );
    expect(again(before)).toEqual(before);

    const edited = before.map((item) =>
      item.id === 'squash' ? { ...item, entry: plants(2) } : item,
    );
    const after = again(edited);
    expect(runChanges({ before: edited, after })).toEqual([
      { rowId: 'bean', value: 'entry', before: area(6), after: area(1.2) },
      { rowId: 'squash', value: 'space', before: undefined, after: 'east' },
      { rowId: 'rye', value: 'entry', before: area(6), after: area(1.2) },
    ]);
  });

  it('is shared equally by day, one area never above its share', () => {
    const planned = plan(
      [space('bed', 7)],
      [
        row('a', bean, { spaceId: id('bed') }),
        row('b', bean, { spaceId: id('bed') }),
        row('c', bean, { spaceId: id('bed') }),
        // Alone there once the beans are gone.
        row('d', garlic, { spaceId: id('bed'), dates: window('2027-10-01') }),
      ],
    );
    expect(planned['a']).toMatchObject({
      entry: area(2.33),
      filled: { entry: { free: 7, sharedBy: 3 } },
    });
    expect(planned['d']).toMatchObject({ entry: area(7) });
  });

  it('keeps room for one plant of the crops that share it', () => {
    const planned = plan(
      [space('bed', 3)],
      [row('one', courgette), row('two', squash), row('three', courgette)],
    );
    // 2.4 m² for a squash is more than half of 3 m².
    expect(planned['two']?.left).toEqual({ space: 'none-fits', entry: 'needs-space' });
    expect(planned['three']).toMatchObject({ entry: area(1.5) });
  });

  it('counts an amount without an estimate as none', () => {
    const noYield = { entry: { kind: 'harvest', kilograms: 5 } } as const;
    const planned = plan([bed], [row('bean', bean, noYield), row('other', bean)]);
    expect(planned['bean']).toMatchObject({ spaceId: 'bed', ...noYield });
    expect(planned['bean']?.filled?.space).not.toHaveProperty('needs');
    expect(planned['other']?.filled?.entry).toEqual({ free: 10, sharedBy: 2 });
  });

  it('leaves the amount empty in a full space, and a crop too big takes no room', () => {
    const here = { spaceId: id('bed') };
    const planned = plan(
      [bed],
      [
        row('whole', tomato, { ...here, entry: { kind: 'whole-space' } }),
        row('late', pepper, here),
        row('big', squash, { ...here, entry: plants(9) }),
      ],
    );
    expect(planned['late']?.left).toEqual({ entry: 'no-free-area' });
    expect(planned['big']).toMatchObject({ ...here, dates: window('2027-04-15', '2027-06-30') });

    const others = plan(
      [bed],
      [row('big', squash, { ...here, entry: plants(9) }), row('bean', bean)],
    );
    expect(others['bean']).toMatchObject({ ...here, entry: area(10) });
  });
});

describe('crops beside others in a chosen space', () => {
  const here = { spaceId: id('bed') };
  const small = project('small', carrot, 'bed', {
    start: 'sown',
    window: window('2027-03-15'),
    goal: area(1),
  });

  it.each<[string, PlanningFacts, Partial<SeasonRow>]>([
    ['own', { status: 'own-crop' }, {}],
    ['lasting', asparagus, {}],
    ['repeated own', { status: 'own-crop' }, { repeat: { count: 2, weeksApart: 2 } }],
  ])('fills the space with an %s crop without an amount, whatever is there', (_, facts, fields) => {
    const rows = [
      row('mine', facts, { ...here, start: 'planted', dates: window('2027-04-01'), ...fields }),
      row('bean', bean),
    ];
    for (const projects of [[], [small]]) {
      expect(plan([bed], rows, { projects })['bean']?.left).toMatchObject({ space: 'none-fits' });
      expect(
        problemsOf(
          'bean',
          inputOf(
            [bed],
            [
              rows[0]!,
              row('bean', bean, {
                start: 'sown',
                dates: window('2027-04-15'),
              }),
            ],
            { projects },
          ),
        )['bed'],
      ).toMatchObject([{ kind: 'full' }]);
    }
  });

  it('gives the others the same before and after an oversized crop is a project or planted', () => {
    const others = [row('bean', bean), row('tomato', tomato, { entry: plants(4) })];
    const oversized = row('big', squash, { ...here, entry: plants(9) });
    const draft = plan([bed], [oversized, ...others]);
    const dates = window('2027-04-15', '2027-06-30');
    expect(draft['big']).toMatchObject({ dates });
    expect(draft['bean']).toMatchObject({ ...here, entry: area(8) });

    const projects = [project('created', squash, 'bed', { amount: 9, window: dates })];
    const created = plan([bed], others, { projects });
    expect(created['bean']).toEqual(draft['bean']);
    expect(created['tomato']).toEqual(draft['tomato']);

    const plantings = [planting('planted', squash, 'bed', '2027-04-15', { amount: 9 })];
    const planted = plan([bed], others, { plantings });
    expect(planted['bean']?.entry).toEqual(area(8));
    // It still counts in the rotation, and one without an amount still fills the space.
    const family = plan([bed], [row('courgette', courgette)], { projects });
    expect(family['courgette']?.filled?.space?.before).toMatchObject({ kind: 'same-family' });
    const noAmount = [project('created', squash, 'bed', { window: dates })];
    expect(plan([bed], others, { projects: noAmount })['bean']?.left).toMatchObject({
      space: 'none-fits',
    });
  });

  it('gives the same when only some of the crops, or some of the sowings, fit together', () => {
    const dates = window('2027-04-15', '2027-05-05');
    const fixed = { ...here, start: 'sown' as const, dates };
    const rows = [
      row('six', bean, { ...fixed, entry: area(6), repeat: { count: 2, weeksApart: 3 } }),
      row('three', bean, { ...fixed, entry: area(3) }),
      row('tomato', tomato),
    ];
    const asProjects = (count: number) =>
      [
        project('six-1', bean, 'bed', { start: 'sown', goal: area(6), window: dates }),
        project('six-2', bean, 'bed', {
          start: 'sown',
          goal: area(6),
          window: window('2027-05-06', '2027-05-26'),
        }),
        project('three-1', bean, 'bed', { start: 'sown', goal: area(3), window: dates }),
      ].slice(0, count);
    const before = plan([bed], rows)['tomato'];
    expect(before).toMatchObject({ entry: area(1) });
    expect(plan([bed], rows.slice(1), { projects: asProjects(2) })['tomato']).toEqual(before);
    expect(plan([bed], rows.slice(2), { projects: asProjects(3) })['tomato']).toEqual(before);
  });
});

it('keeps a full space full when a small crop joins it', () => {
  const full = project('tomatoes', tomato, 'bed', {
    window: window('2027-05-15', '2027-05-29'),
    goal: area(10),
  });
  const small = row('lettuce', lettuce, {
    spaceId: id('bed'),
    start: 'planted',
    dates: window('2027-05-15', '2027-05-29'),
    entry: area(1),
  });
  for (const rows of [[], [small]]) {
    const planned = plan([bed], [...rows, row('bean', bean)], { projects: [full] });
    expect(planned['bean']?.left).toMatchObject({ space: 'none-fits' });
  }
});

describe('repeats', () => {
  const on = { repeat: { count: 2, weeksApart: 2 }, filled: { repeat: {} } };
  const repeated = (facts: PlanningFacts, fields: Partial<SeasonRow>, spaces = [bed]) =>
    plan(spaces, [row('crop', facts, { dates: window('2027-04-15'), ...fields })])['crop'];
  const dated = (fields: Partial<SeasonRow>) => ({
    ...fields,
    filled: { ...fields.filled, dates: { rule: 'shared' as const } },
  });

  it('splits filled dates between the sowings, which share the area', () => {
    expect(repeated(bean, dated(on), [space('bed', 6)])).toMatchObject({
      dates: window('2027-04-15', '2027-05-05'),
      repeat: { count: 2, weeksApart: 3 },
      entry: area(3),
      filled: { repeat: { factId: 'picking' }, entry: { free: 6, sharedBy: 2 } },
    });
  });

  it('counts the sowings of a window without an end until it closes', () => {
    const open = cropFacts({
      spacing: { sown: [10, 10] },
      sown: 60,
      picking: 21,
      windows: { sown: windows([[14, 14]], []) },
    });
    // It closes on 29 May, 84 days after the last frost.
    const planned = (date: string) => repeated(open, { ...on, start: 'sown', dates: window(date) });
    expect(planned('2027-04-01')).toMatchObject({ repeat: { count: 3, weeksApart: 3 } });
    expect(planned('2027-04-01')).not.toHaveProperty('left');
    expect(planned('2027-05-20')?.left).toEqual({ repeat: 'too-short' });
    const filled = plan([bed], [row('open', open, on)])['open'];
    expect(filled).toMatchObject({
      dates: window('2027-03-20', '2027-04-09'),
      repeat: { count: 3, weeksApart: 3 },
    });
  });

  it('leaves the repeat of a crop Hortinis does not plan', () => {
    const picked = {
      ...asparagus,
      harvest: { picking: { ...tomato.harvest.picking!, longestDays: 56 } },
    };
    const planned = repeated(picked, { ...on, start: 'planted' });
    expect(planned).toMatchObject(on);
    expect(planned?.left).not.toHaveProperty('repeat');
  });

  it('keeps typed dates and only suggests the numbers', () => {
    expect(repeated(bean, on)).toMatchObject({
      dates: window('2027-04-15'),
      // 15 April, 6 and 27 May; 17 June is after 29 May.
      repeat: { count: 3, weeksApart: 3 },
    });
  });

  it('keeps the gardener’s numbers and fits the first dates to them', () => {
    const repeat = { count: 3, weeksApart: 3 };
    expect(repeated(bean, dated({ repeat }))).toMatchObject({
      dates: window('2027-04-15', '2027-04-17'),
      repeat,
    });
    expect(repeated(bean, dated({ repeat: { count: 9, weeksApart: 3 } }))?.left).toEqual({
      repeat: 'too-short',
    });
  });

  it('says when fewer than two fit, or there is no picking period', () => {
    // Tomato is picked for 11 weeks and planted over two.
    expect(repeated(tomato, dated(on))).toMatchObject({
      dates: window('2027-05-15', '2027-05-29'),
      repeat: { count: 2, weeksApart: 2 },
      filled: { repeat: {} },
      left: { repeat: 'too-short' },
    });
    const noPicking = { ...bean, harvest: { sown: bean.harvest.sown! } };
    expect(repeated(noPicking, on)?.left).toMatchObject({ repeat: 'no-picking-period' });
  });

  it('has from 2 to 12 sowings, which do not count as the same family', () => {
    const radish = cropFacts({
      family: 'cabbage',
      spacing: { sown: [2, 25] },
      sown: 42,
      picking: 7,
      windows: {
        sown: { ...bean.windows.sown, frost: [], calendar: cornSalad.windows.sown.calendar },
      },
    });
    const long = {
      ...radish,
      windows: {
        ...radish.windows,
        sown: {
          frost: [],
          calendar: [
            {
              ...radish.windows.sown.calendar[0]!,
              timing: { start: { month: 3, day: 1 }, end: { month: 10, day: 31 } },
            },
          ],
        },
      },
    };
    const planned = repeated(long, dated(on));
    expect(planned?.repeat).toEqual({ count: 12, weeksApart: 1 });
    expect(planned?.filled?.space).not.toHaveProperty('before');
  });
});

describe('green manures', () => {
  const until = (end: string) =>
    project('before', bean, 'bed', { start: 'sown', window: window('2027-04-15', end) });
  const next = project('pepper', pepper, 'bed', { window: window('2028-06-01', '2028-06-15') });
  const green = (
    facts: PlanningFacts,
    projects: Known<CropProject>[],
    fields: Partial<SeasonRow> = {},
  ) => plan([bed], [row('green', facts, fields)], { projects })['green'];

  it('sows winter rye between two crops, or until its last day', () => {
    expect(green(rye, [until('2027-05-29'), next])).toMatchObject({
      dates: window('2027-09-03', '2027-10-06'),
      spaceId: 'bed',
      entry: area(10),
      filled: { space: { from: '2027-09-03', free: 10 } },
    });
    const alone = green(rye, [until('2027-05-29')]);
    expect(alone?.dates).toEqual(window('2027-09-03', '2027-11-15'));
    expect(alone?.filled?.dates).not.toHaveProperty('next');
  });

  it('takes the largest empty area, not the largest space, with or without its dates', () => {
    const part = project('part', garlic, 'large', { goal: area(6), window: window('2027-08-01') });
    const spaces = [space('pot', 1), space('large', 10), space('small', 5)];
    for (const fields of [{}, { start: 'sown' as const, dates: window('2027-09-10') }]) {
      const planned = plan(spaces, [row('green', rye, fields)], { projects: [part] });
      expect(planned['green']).toMatchObject({ spaceId: 'small', entry: area(5) });
    }
  });

  it('still prefers a space without its family to a larger one', () => {
    const before = planting('rye', rye, 'large', '2025-09-20', {
      start: 'sown',
      cleared: day('2026-04-20'),
    });
    const planned = plan([space('small', 5), space('large', 10)], [row('green', rye)], {
      plantings: [before],
    });
    expect(planned['green']).toMatchObject({ spaceId: 'small' });
  });

  it('leaves phacelia empty when the bed is free after its last sowing day', () => {
    const projects = [
      project('garlic', garlic, 'bed', { window: window('2027-01-19') }),
      until('2027-05-29'),
      next,
    ];
    const expected = { dates: 'no-time', space: 'none-fits', entry: 'needs-space' };
    expect(green(phacelia, projects)?.left).toEqual(expected);
    expect(green(phacelia, projects, { spaceId: id('bed') })?.left).toEqual({
      dates: 'no-time',
      entry: 'needs-dates',
    });
  });

  it('pairs each sowing season of clover with its time in the ground', () => {
    // Spring: 30 April, 13 weeks and 3 more end on 20 August.
    const spring = project('next', garlic, 'bed', { window: window('2027-08-21') });
    expect(green(clover, [spring])?.dates).toEqual(window('2027-03-01', '2027-04-30'));
    expect(green(clover, [until('2027-05-29')])?.filled?.dates).toMatchObject({
      calendarRuleId: 'calendar-1',
      emptyFrom: '2027-09-03',
    });
  });

  it('keeps the gardener’s area, dates and space', () => {
    const own = { entry: area(4) };
    const partly = project('part', garlic, 'bed', { goal: area(7), window: window('2027-08-01') });
    expect(green(rye, [partly], own)?.left).toMatchObject({ space: 'none-fits' });
    expect(green(rye, [], own)).toMatchObject({ ...own, spaceId: 'bed' });
    const settled = { spaceId: id('bed'), dates: window('2027-09-10') };
    const planned = plan(
      [bed],
      [row('garlic', garlic, { dates: window('2027-10-15') }), row('green', rye, settled)],
    );
    expect(planned['green']).toMatchObject({ ...settled, entry: area(5) });
    expect(green(rye, [], { dates: window('2027-09-10') })).toMatchObject({
      spaceId: 'bed',
      entry: area(10),
    });
    expect(green(rye, [], { dates: 'no-date' })?.left).toEqual({
      space: 'needs-dates',
      entry: 'needs-space',
    });
  });

  it('fills space and area without catalog dates, and dates without a plan', () => {
    const noDates: PlanningFacts = { ...rye, windows: bean.windows };
    noDates.windows = { ...bean.windows, sown: { frost: [], calendar: [] } };
    expect(green(noDates, [until('2027-05-29')])).toMatchObject({
      spaceId: 'bed',
      entry: area(10),
      filled: { space: { from: '2027-09-03' } },
      left: { dates: 'no-dates' },
    });
    expect(plan([space('pots')], [row('green', rye)])['green']).toMatchObject({
      dates: window('2027-09-01', '2027-11-15'),
      left: { space: 'none-on-plan', entry: 'needs-space' },
    });
  });
});

it.each([1, 10])('sows a green manure once, whatever its repeat, in %s m²', (size) => {
  const here = space('bed', size, 'full-sun');
  const peppers = project('pepper', pepper, 'bed', {
    window: window('2028-06-01'),
    goal: area(size),
  });
  const rows = (repeat?: SeasonRow['repeat']) => [
    row('rye', rye, repeat ? { repeat } : {}),
    row('second', rye),
  ];
  const others = { projects: [peppers], today: '2027-09-03' };
  const once = plan([here], rows(), others);
  expect(once['rye']).toMatchObject({
    dates: window('2027-09-03', '2027-10-06'),
    entry: area(size),
  });
  expect(once['second']?.left).toMatchObject({ space: 'none-fits' });
  expect(plan([here], rows({ count: 12, weeksApart: 2 }), others)).toEqual(once);
});

it('rests a space after a cleared green manure', () => {
  const plantings = [
    planting('rye', rye, 'bed', '2026-09-20', { start: 'sown', cleared: day('2027-04-20') }),
  ];
  const from = (start: string) =>
    plan([bed], [row('bean', bean, { start: 'sown', dates: window(start) })], { plantings })[
      'bean'
    ];
  expect(from('2027-05-17')?.left).toMatchObject({ space: 'none-fits' });
  expect(from('2027-05-18')?.spaceId).toBe('bed');
});

describe('spaceProblems', () => {
  it('lists every problem of each space', () => {
    const west = space('west', 8, 'full-sun');
    const input = inputOf(
      [west, space('north', 3, 'partial-shade'), space('pots'), space('patio', 20)],
      [
        row('squash', squash, { entry: plants(4), start: 'planted', dates: window('2027-04-15') }),
        row('tomato', tomato, {
          spaceId: id('west'),
          start: 'planted',
          dates: window('2027-05-15', '2027-05-29'),
          entry: { kind: 'whole-space' },
        }),
      ],
    );
    expect(problemsOf('squash', input)).toEqual({
      west: [
        {
          kind: 'full',
          from: '2027-05-15',
          until: '2027-12-12',
          by: [expect.objectContaining({ id: 'tomato', area: 8 })],
        },
      ],
      north: [
        { kind: 'sun', sun: 'partial-shade' },
        { kind: 'too-small', free: 3, needs: 9.6 },
      ],
      pots: [{ kind: 'not-on-plan' }],
      patio: [],
    });
  });

  it('counts no room for filled areas, and names what stays until cleared', () => {
    const facts = { entry: { free: 10, sharedBy: 1 } };
    const rows = [
      row('squash', squash, { entry: plants(4), start: 'planted', dates: window('2027-04-15') }),
      row('bean', bean, {
        spaceId: id('bed'),
        start: 'sown',
        dates: window('2027-04-15'),
        entry: area(10),
        filled: facts,
      }),
    ];
    expect(problemsOf('squash', inputOf([bed], rows))).toEqual({ bed: [] });
    const old = planting('old', carrot, 'bed', '2026-04-20', { start: 'sown' });
    expect(problemsOf('squash', inputOf([bed], rows, { plantings: [old] }))).toEqual({
      bed: [
        {
          kind: 'full',
          from: '2027-04-15',
          by: [expect.objectContaining({ id: 'old', keeps: 'overdue', fills: true })],
        },
      ],
    });
  });

  it('says why a green manure does not fit', () => {
    const projects = [
      project('garlic', garlic, 'late', { window: window('2027-01-19', '2027-02-28') }),
      project('bean', bean, 'late', { start: 'sown', window: window('2027-05-29') }),
      project('soon', bean, 'short', { start: 'sown', window: window('2027-05-15', '2027-05-29') }),
      project('part', garlic, 'small', { window: window('2027-02-01'), goal: area(3) }),
    ];
    const input = inputOf(
      [space('late', 5), space('short', 5), space('small', 5)],
      [row('green', phacelia, { entry: area(4), start: 'sown' })],
      { projects },
    );
    expect(problemsOf('green', input)).toEqual({
      late: [{ kind: 'empty-too-late', emptyFrom: '2027-11-24', lastSowing: '2027-09-01' }],
      short: [{ kind: 'empty-too-short', until: '2027-05-14', needsDays: 112 }],
      small: [{ kind: 'too-small', free: 2, needs: 4 }],
    });
  });
});
