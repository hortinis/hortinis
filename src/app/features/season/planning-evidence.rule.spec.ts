import { type EvidenceScope } from '../suggestion';
import { type CatalogRecord, type SubjectRecords } from '../suggestion/catalog-evidence.rule';
import { planningFacts } from './planning-evidence.rule';

interface Entry {
  kind: string;
  record: CatalogRecord;
}

const fact = (id: string, predicate: string, value: unknown, fields: object = {}): Entry => ({
  kind: 'plant-fact',
  record: {
    id,
    status: 'active',
    predicate,
    contextId: 'context',
    reviewId: 'accepted',
    evidenceReferenceIds: ['reference'],
    value,
    ...fields,
  },
});

const rule = (id: string, action: string, timing: object, fields: object = {}): Entry => ({
  kind: 'cultivation-rule',
  record: {
    id,
    status: 'active',
    action,
    contextId: 'context',
    reviewId: 'accepted',
    evidenceReferenceIds: ['reference'],
    timing,
    ...fields,
  },
});

const group = (id: string, label: unknown, field = 'Hortinis rotation group', sourceId = 'a') =>
  fact(id, 'rotation_classification', { scheme: { field, sourceId }, sourceLabel: label });

const time = (
  id: string,
  start: string,
  duration: object,
  { role = 'time-to-harvest', timing = {}, value = {}, fields = {} } = {},
) =>
  fact(
    id,
    'harvest_guidance',
    { timing: [{ role, start, duration, ...timing }], ...value },
    fields,
  );

const spacing = (id: string, method: string) =>
  fact(id, 'default_spacing', {
    method,
    withinRow: { amount: 10, unit: 'cm' },
    betweenRow: { amount: 30, unit: 'cm' },
  });

const care = (id: string, action: string, allOfTiming: object[], fields: object = {}) =>
  fact(id, 'care_guidance', { groups: [{ actions: [{ action, allOfTiming }] }] }, fields);

const after = (anchor: unknown, interval: object) => ({ kind: 'after', anchor, interval });

const calendar = {
  type: 'calendar-date-window',
  start: { day: 1, month: 3 },
  end: { day: 9, month: 4 },
};
const frost = {
  type: 'relative-day-window',
  anchor: 'last_spring_frost',
  startOffsetDays: -21,
  endOffsetDays: 7,
};

function subject(scope: EvidenceScope, ...entries: Entry[]): SubjectRecords {
  return {
    scope,
    subject: { id: scope },
    entries,
    related: new Map<string, CatalogRecord>(
      [
        { id: 'accepted', status: 'accepted' },
        { id: 'rejected', status: 'rejected' },
        { id: 'superseded', status: 'superseded' },
        { id: 'reference', sourceId: 'source', locator: 'Table 1' },
        { id: 'source', name: 'Seen at https://www.crops.example/a' },
        { id: 'place', name: { en: 'Bordeaux', fr: 'Bordeaux' } },
        { id: 'context', geographicScope: { geographicContextIds: ['place'] } },
        { id: 'spring', plantingSeason: 'spring' },
        { id: 'autumn', plantingSeason: 'autumn' },
      ].map((record) => [record.id, record]),
    ),
  };
}

const crop = (...entries: Entry[]) => planningFacts([subject('crop', ...entries)], 'r1');

describe('planningFacts', () => {
  it('gives each value its evidence', () => {
    expect(crop(fact('sun', 'sun_requirement', 'full_sun')).sun).toEqual({
      id: 'sun',
      scope: 'crop',
      subjectId: 'crop',
      subjectNames: {},
      source: { label: 'crops.example', url: 'https://www.crops.example/a', locator: 'Table 1' },
      reviewStatus: 'accepted',
      release: 'r1',
      accepts: ['full-sun'],
    });
  });

  it('takes each value from the nearest level that has it', () => {
    const facts = planningFacts(
      [
        subject('variety', time('v-time', 'sowing', { amount: 60, unit: 'd' })),
        subject(
          'crop',
          time('c-time', 'sowing', { amount: 90, unit: 'd' }),
          time('c-planted', 'transplanting', { amount: 50, unit: 'd' }),
          rule('c-frost', 'direct_sow', frost),
        ),
        subject(
          'broader-crop',
          group('b-family', { en: 'Pea family', fr: 'Légumineuses' }),
          time('b-planted', 'transplanting', { amount: 99, unit: 'd' }),
          rule('b-frost', 'direct_sow', frost),
          rule('b-calendar', 'direct_sow', calendar),
        ),
      ],
      'r1',
    );

    expect(facts.harvest.sown).toMatchObject({ id: 'v-time', scope: 'variety' });
    expect(facts.harvest.planted).toMatchObject({ id: 'c-planted', scope: 'crop' });
    expect(facts.family).toMatchObject({ id: 'b-family', family: 'pea', scope: 'broader-crop' });
    // Frost dates and the calendar are looked for separately.
    expect(facts.windows.sown.frost.map(({ id }) => id)).toEqual(['c-frost']);
    expect(facts.windows.sown.calendar.map(({ id }) => id)).toEqual(['b-calendar']);
  });

  it.each([
    ['a rejected review', { reviewId: 'rejected' }],
    ['a superseded review', { reviewId: 'superseded' }],
    ['an inactive record', { status: 'withdrawn' }],
  ])('leaves out %s', (_, fields) => {
    const facts = crop(
      fact('sun', 'sun_requirement', 'shade', fields),
      rule('window', 'direct_sow', calendar, fields),
    );
    expect(facts).not.toHaveProperty('sun');
    expect(facts.windows.sown.calendar).toEqual([]);
  });

  it('leaves out what a shown record supersedes, and only that', () => {
    const facts = crop(
      fact('old', 'sun_requirement', 'shade'),
      fact('new', 'sun_requirement', 'full_sun', { supersedesFactIds: ['old'] }),
      rule('old-window', 'direct_sow', calendar),
      rule('new-window', 'direct_sow', calendar, { supersedesRuleIds: ['old-window'] }),
      rule('refused', 'direct_sow', calendar, {
        reviewId: 'rejected',
        supersedesRuleIds: ['new-window'],
      }),
    );
    expect(facts.sun?.accepts).toEqual(['full-sun']);
    expect(facts.windows.sown.calendar.map(({ id }) => id)).toEqual(['new-window']);
  });

  it.each([
    ['one code', 'partial_shade', ['partial-shade']],
    ['a list', ['full_sun', 'partial_shade'], ['full-sun', 'partial-shade']],
    ['a list with an unknown code', ['shade', 'dappled'], ['shade']],
    ['an unknown code', 'dappled', undefined],
  ])('reads the sun from %s', (_, value, accepts) => {
    expect(crop(fact('sun', 'sun_requirement', value)).sun?.accepts).toEqual(accepts);
  });

  describe('rotation', () => {
    it.each([
      ['Onion family', 'onion'],
      ['Cabbage family', 'cabbage'],
      ['Nightshade family', 'nightshade'],
      ['Carrot family', 'carrot'],
      ['Squash family', 'squash'],
      ['Pea family', 'pea'],
      ['Beet family', 'beet'],
      ['Lettuce family', 'lettuce'],
      ['Grass family', 'grass'],
      ['Other', 'other'],
      ['Mint family', undefined],
    ])('reads the family %s, whatever its source', (label, family) => {
      for (const source of ['a', 'b']) {
        const facts = crop(group('g', { en: label, fr: label }, 'Hortinis rotation group', source));
        expect(facts.family?.family).toBe(family);
      }
    });

    it('reads the step and ignores other schemes', () => {
      const step = (label: string) =>
        group('s', { en: label, fr: label }, 'Hortinis rotation step');
      expect(
        ['Beans', 'Leaves', 'Roots', 'Fruits'].map((name) => crop(step(name)).step?.step),
      ).toEqual(['beans', 'leaves', 'roots', 'fruits']);
      const facts = crop(group('other', 'Other', 'Cultivation group (Rotational information)'));
      expect(facts).not.toHaveProperty('family');
      expect(facts).not.toHaveProperty('step');
    });
  });

  describe('kind', () => {
    const family = group('g', { en: 'Pea family', fr: 'Légumineuses' });
    const stay = care('t', 'terminate', [
      after({ en: 'sowing', fr: 'semis' }, { amount: 9, unit: 'wk' }),
    ]);
    it.each<[string, Entry[], string]>([
      ['a crop by its rotation group', [family], 'crop'],
      ['a green manure by its time in the ground', [family, stay], 'green-manure'],
      ['a lasting crop by its missing group', [fact('l', 'life_cycle', 'perennial')], 'lasting'],
    ])('tells %s', (_, entries, kind) => {
      expect(crop(...entries).kind).toBe(kind);
    });

    it('tells a crop the catalog does not have', () => {
      expect(planningFacts([], 'r1')).toMatchObject({ kind: 'missing', harvest: {} });
    });
  });

  describe('harvest', () => {
    it.each([
      ['sown', 'sowing'],
      ['sown', 'seeding'],
      ['planted', 'transplanting'],
      ['planted', 'planting'],
      ['planted', 'planting-sets'],
      ['planted', 'planting-tubers'],
    ] as const)('counts from %s for %s', (method, start) => {
      const { harvest } = crop(time('t', start, { minimum: 50, maximum: 70, unit: 'd' }));
      expect(harvest).toEqual({
        [method]: expect.objectContaining({ minimum: 50, maximum: 70, unit: 'd', longestDays: 70 }),
      });
    });

    it.each([
      ['days', { minimum: 5, maximum: 7, unit: 'd' }, 7],
      ['weeks', { minimum: 6, maximum: 8, unit: 'wk' }, 56],
      ['months', { minimum: 5, maximum: 6, unit: 'mo' }, 186],
      ['one amount', { amount: 3, unit: 'wk' }, 21],
      ['a minimum alone', { minimum: 40, unit: 'd' }, 40],
      ['years', { minimum: 2, unit: 'a' }, undefined],
      ['no figure', { unit: 'd' }, undefined],
    ])('gives the longest time in %s', (_, duration, days) => {
      expect(crop(time('t', 'sowing', duration)).harvest.sown?.longestDays).toBe(days);
    });

    it('keeps the longest of several times at one level, as for parsnip', () => {
      const { harvest } = crop(
        time('long', 'seeding', { minimum: 120, maximum: 180, unit: 'd' }),
        time('short', 'seeding', { minimum: 120, maximum: 150, unit: 'd' }),
        time('p1', 'harvest', { amount: 2, unit: 'wk' }, { role: 'harvest-period' }),
        time('p2', 'harvest', { amount: 20, unit: 'd' }, { role: 'harvest-period' }),
      );
      expect(harvest.sown?.id).toBe('long');
      expect(harvest.picking).toMatchObject({ id: 'p2', longestDays: 20 });
    });

    it.each([
      ['another start', time('t', 'start-of-forcing', { amount: 4, unit: 'wk' })],
      [
        'another role',
        time('t', 'sowing', { amount: 90, unit: 'd' }, { role: 'time-to-maturity' }),
      ],
      [
        'a time with a condition',
        time('t', 'sowing', { amount: 14, unit: 'd' }, { timing: { condition: 'Baby leaf' } }),
      ],
      [
        'a fact with a condition',
        time('t', 'sowing', { amount: 14, unit: 'd' }, { value: { anyOfConditions: ['Winter'] } }),
      ],
      [
        'days to first harvest',
        fact('t', 'days_to_first_harvest', { anchor: 'after_sowing', maximum: 90, unit: 'd' }),
      ],
    ])('does not use %s', (_, entry) => {
      expect(crop(entry).harvest).toEqual({});
    });
  });

  describe('windows', () => {
    const uses = (...entries: Entry[]) => {
      const { sown, planted, indoors } = crop(...entries).windows;
      return Object.entries({ sown, planted, indoors })
        .filter(([, { frost: relative, calendar: days }]) => relative.length || days.length)
        .map(([use]) => use);
    };

    it.each([
      ['direct_sow', [], ['sown']],
      ['transplant', [], ['planted']],
      ['plant', [], ['planted']],
      ['start_indoors', [], ['indoors']],
      ['sow_indoors_or_undercover', [], ['indoors']],
      ['establish_outdoors', ['sown'], ['sown']],
      ['establish_outdoors', ['planted'], ['planted']],
      ['establish_outdoors', ['sown', 'planted'], ['sown', 'planted']],
      ['establish_outdoors', [], []],
    ])('uses %s with the default methods %o for %o', (action, methods, expected) => {
      expect(
        uses(rule('w', action, calendar), ...methods.map((name) => spacing(name, name))),
      ).toEqual(expected);
    });

    it('takes the usual method from the nearest level only', () => {
      const { windows } = planningFacts(
        [
          subject('crop', spacing('s', 'sown'), rule('w', 'establish_outdoors', calendar)),
          subject('broader-crop', spacing('p', 'planted')),
        ],
        'r1',
      );
      expect(windows.sown.calendar).toHaveLength(1);
      expect(windows.planted.calendar).toEqual([]);
    });

    it('keeps the days as recorded, with their place and season', () => {
      const { sown } = crop(
        rule('a', 'direct_sow', { ...frost, startOffsetDays: 14, endOffsetDays: 14 }),
        rule('b', 'direct_sow', { ...calendar, start: { day: 15, month: 10 } }),
        rule('c', 'direct_sow', calendar, { contextId: 'autumn' }),
      ).windows;
      expect(sown.frost).toMatchObject([
        {
          id: 'a',
          action: 'direct_sow',
          timing: { startOffsetDays: 14, endOffsetDays: 14 },
          regions: [{ en: 'Bordeaux', fr: 'Bordeaux' }],
        },
      ]);
      expect(sown.calendar).toMatchObject([
        { id: 'b', timing: { start: { day: 15, month: 10 }, end: { day: 9, month: 4 } } },
        { id: 'c', season: 'autumn', regions: [] },
      ]);
    });

    it('does not use the autumn frost, seasons, temperatures or harvest windows', () => {
      expect(
        uses(
          rule('a', 'direct_sow', { ...frost, anchor: 'first_autumn_frost' }),
          rule('b', 'direct_sow', { type: 'conditional-season', season: 'spring', allOf: [] }),
          rule('c', 'direct_sow', { type: 'soil-temperature-threshold' }),
          rule('d', 'harvest', calendar),
        ),
      ).toEqual([]);
    });
  });

  describe('green manures', () => {
    const sowing = { en: 'sowing', fr: 'semis' };
    const heading = { en: 'heading', fr: 'épiaison' };

    it('reads the time in the ground, the last stage, the months and the wait', () => {
      const { greenManure } = crop(
        care('stay', 'terminate', [
          after(sowing, { minimum: 26, maximum: 30, unit: 'wk' }),
          { kind: 'before', anchor: heading },
          { kind: 'calendar-months', months: [3, 4] },
        ]),
        care('older', 'terminate', []),
        care('wait', 'plant', [
          after({ en: 'incorporation', fr: 'enfouissement' }, { amount: 3, unit: 'wk' }),
        ]),
        care('other', 'plant', [after(sowing, { amount: 9, unit: 'wk' })]),
      );
      expect(greenManure?.stays).toEqual([
        expect.objectContaining({
          id: 'stay',
          minimum: 26,
          longestDays: 210,
          before: heading,
          months: [3, 4],
        }),
      ]);
      expect(greenManure?.wait).toMatchObject({
        id: 'wait',
        minimum: 3,
        maximum: 3,
        longestDays: 21,
      });
    });

    it('pairs each stay with its sowing season', () => {
      const weeks = (amount: number) => [after(sowing, { amount, unit: 'wk' })];
      const { greenManure, windows } = crop(
        care('long', 'terminate', weeks(35), { contextId: 'autumn' }),
        care('short', 'terminate', weeks(13), { contextId: 'spring' }),
        rule('sow-autumn', 'direct_sow', calendar, { contextId: 'autumn' }),
        rule('sow-spring', 'direct_sow', calendar, { contextId: 'spring' }),
      );
      expect(greenManure?.stays.map(({ season, longestDays }) => [season, longestDays])).toEqual([
        ['autumn', 245],
        ['spring', 91],
      ]);
      expect(greenManure).not.toHaveProperty('wait');
      expect(windows.sown.calendar.map(({ season }) => season)).toEqual(['autumn', 'spring']);
    });
  });
});
