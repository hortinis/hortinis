import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type PlantName } from '../planting';
import {
  type EvidenceItem,
  type HarvestTime,
  type SowingPlanting,
  type SowingTimings,
} from '../suggestion';
import {
  durationDays,
  emergenceDue,
  harvestDue,
  sowingChain,
  sowingCheckDue,
  sowingEvidence,
  sowingSuggestions,
} from './sowing-checks.rule';
import { groupSuggestions } from './suggestions.rule';

const day = (date: string) => date as LocalDate;
const catalog = (subjectId: string): PlantName => ({
  source: 'catalog',
  subjectId,
  release: '1',
  names: {},
});

function item(factId: string, fields: Partial<EvidenceItem>): EvidenceItem {
  return {
    scope: 'crop',
    subjectId: 'carrot',
    subjectNames: {},
    factId,
    predicate: 'harvest_guidance',
    steps: [],
    context: {},
    qualifications: [],
    release: '1',
    ...fields,
  };
}

const germination = (factId: string, minimum?: number, maximum?: number) =>
  item(factId, {
    predicate: 'germination_profile',
    germination: {
      ...(minimum === undefined ? {} : { minimum }),
      ...(maximum === undefined ? {} : { maximum }),
    },
  });

const harvest = (factId: string, ...harvestTimes: HarvestTime[]) => item(factId, { harvestTimes });

function timings(items: Record<string, EvidenceItem[]>, broader: Record<string, string> = {}) {
  return {
    release: '1',
    items: new Map(Object.entries(items)),
    broader: new Map(Object.entries(broader)),
  } satisfies SowingTimings;
}

const sown = { start: 'sown', date: day('2026-06-10') } as const;
const planted = { start: 'planted', date: day('2026-06-10') } as const;

function planting(fields: Partial<SowingPlanting> = {}): SowingPlanting {
  return {
    target: {
      kind: 'planting',
      plantingId: 'p' as HortinisUuid,
      spaceId: 's' as HortinisUuid,
      spaceName: 'East bed',
      crop: catalog('carrot'),
      variety: catalog('touchon'),
    },
    gardenId: 'g' as HortinisUuid,
    start: 'sown',
    date: day('2026-06-10'),
    emergenceId: 'g:p:emergence:1',
    harvestId: 'g:p:harvest:1',
    ...fields,
  };
}

describe('sowing check rules', () => {
  it.each<[string, number, HarvestTime['unit'], number | undefined]>([
    ['days as given', 4, 'd', 4],
    ['weeks times seven', 4, 'wk', 28],
    ['no hours', 12, 'h', undefined],
    ['no months', 2, 'mo', undefined],
  ])('counts %s', (_, amount, unit, days) => {
    expect(durationDays(amount, unit)).toBe(days);
  });

  it('builds the chain variety, crop, broader crop, each with its scope', () => {
    const chain = sowingChain(
      { crop: catalog('carrot'), variety: catalog('touchon') },
      timings({ touchon: [harvest('v')], carrot: [], root: [harvest('b')] }, { carrot: 'root' }),
    );

    expect(chain.map(({ scope, items }) => [scope, items.map(({ scope }) => scope)])).toEqual([
      ['variety', ['variety']],
      ['crop', []],
      ['broader-crop', ['broader-crop']],
    ]);
    expect(sowingChain({ crop: { source: 'own', name: 'Basil' } }, timings({}))).toEqual([]);
  });

  describe('emergence', () => {
    const chain = (items: Record<string, EvidenceItem[]>) =>
      sowingChain({ crop: catalog('carrot'), variety: catalog('touchon') }, timings(items));

    it.each<[string, Record<string, EvidenceItem[]>, string | undefined]>([
      [
        'on the sowing day plus the maximum days',
        { carrot: [germination('g', 3, 4)] },
        '2026-06-14',
      ],
      [
        'plus the minimum when there is no maximum',
        { carrot: [germination('g', 6)] },
        '2026-06-16',
      ],
      [
        'on the latest day of several facts',
        { carrot: [germination('a', 4), germination('b', 7)] },
        '2026-06-17',
      ],
      ['never for a crop without data', { carrot: [harvest('h')] }, undefined],
      [
        'never for a germination fact without a duration',
        { carrot: [germination('g')] },
        undefined,
      ],
      [
        'from the variety over the crop',
        { touchon: [germination('v', 2)], carrot: [germination('c', 10)] },
        '2026-06-12',
      ],
    ])('is due %s', (_, items, dueOn) => {
      expect(emergenceDue(sown, chain(items))?.dueOn).toBe(dueOn);
    });

    it('is never asked for a planted planting', () => {
      expect(emergenceDue(planted, chain({ carrot: [germination('g', 4)] }))).toBeUndefined();
    });

    it('names the fact, its scope and the count for the date line', () => {
      expect(emergenceDue(sown, chain({ carrot: [germination('g', 3, 4)] }))?.timing).toEqual({
        factId: 'g',
        scope: 'crop',
        from: 'sown',
        startOn: '2026-06-10',
        amount: 4,
        unit: 'd',
      });
    });
  });

  describe('harvest', () => {
    const chain = (items: Record<string, EvidenceItem[]>, broader: Record<string, string> = {}) =>
      sowingChain(
        { crop: catalog('carrot'), variety: catalog('touchon') },
        timings(items, broader),
      );
    const time = (
      start: string,
      minimum: number,
      unit: HarvestTime['unit'] = 'd',
    ): HarvestTime => ({
      start,
      unit,
      minimum,
    });

    it.each<
      [
        string,
        { start: 'sown' | 'planted'; date: LocalDate; cameUpOn?: LocalDate },
        HarvestTime,
        string | undefined,
      ]
    >([
      ['from sowing', sown, time('sowing', 60), '2026-08-09'],
      ['from seeding', sown, time('seeding', 60), '2026-08-09'],
      [
        'from a days_to_first_harvest anchor after sowing',
        sown,
        time('after_sowing', 30),
        '2026-07-10',
      ],
      ['from transplanting', planted, time('transplanting', 65), '2026-08-14'],
      ['from planting', planted, time('planting', 240), '2027-02-05'],
      [
        'not in years, as for asparagus',
        planted,
        time('planting', 2, 'a' as HarvestTime['unit']),
        undefined,
      ],
      ['not from planting for a sown planting', sown, time('planting', 240), undefined],
      ['from planting sets', planted, time('planting-sets', 10, 'wk'), '2026-08-19'],
      ['from after_transplant', planted, time('after_transplant', 65), '2026-08-14'],
      [
        'from the came-up day',
        { ...sown, cameUpOn: day('2026-06-15') },
        time('germination', 4, 'wk'),
        '2026-07-13',
      ],
      [
        'from after_emergence',
        { ...sown, cameUpOn: day('2026-06-15') },
        time('after_emergence', 20),
        '2026-07-05',
      ],
      ['not from germination before it came up', sown, time('germination', 4, 'wk'), undefined],
      ['not from sowing for a planted planting', planted, time('sowing', 60), undefined],
      ['not from transplanting for a sown planting', sown, time('transplanting', 60), undefined],
      ['not from another start', sown, time('flowering', 2, 'wk'), undefined],
      ['not in months', sown, time('sowing', 2, 'mo'), undefined],
      ['not in hours', sown, time('sowing', 48, 'h'), undefined],
      [
        'not with a condition',
        sown,
        { ...time('sowing', 21), condition: 'Early sowings' },
        undefined,
      ],
      [
        'from the maximum without a minimum',
        sown,
        { start: 'sowing', unit: 'd', maximum: 50 },
        '2026-07-30',
      ],
    ])('is due %s', (_, record, harvestTime, dueOn) => {
      expect(harvestDue(record, chain({ carrot: [harvest('h', harvestTime)] }))?.dueOn).toBe(dueOn);
    });

    it('skips every time of a fact with conditions', () => {
      const conditioned = item('h', {
        harvestTimes: [time('sowing', 30)],
        conditions: ['Mild winters'],
      });
      expect(harvestDue(sown, chain({ carrot: [conditioned] }))).toBeUndefined();
    });

    it('takes the earliest counted time of the most specific subject', () => {
      const due = harvestDue(
        { ...sown, cameUpOn: day('2026-06-15') },
        chain({
          touchon: [harvest('v', time('sowing', 120), time('germination', 4, 'wk'))],
          carrot: [harvest('c', time('sowing', 10))],
        }),
      );

      expect(due?.dueOn).toBe('2026-07-13');
      expect(due?.timing).toMatchObject({ factId: 'v', scope: 'variety', from: 'came-up' });
    });

    it.each<[string, Record<string, EvidenceItem[]>, string]>([
      [
        'the variety over the crop',
        {
          touchon: [harvest('v', time('sowing', 120))],
          carrot: [harvest('c', time('sowing', 30))],
        },
        'v',
      ],
      [
        'the crop over the broader crop',
        { carrot: [harvest('c', time('sowing', 30))], root: [harvest('b', time('sowing', 5))] },
        'c',
      ],
      [
        'the broader crop when nothing closer counts',
        { touchon: [harvest('v', time('flowering', 1))], root: [harvest('b', time('sowing', 5))] },
        'b',
      ],
    ])('prefers %s', (_, items, factId) => {
      expect(harvestDue(sown, chain(items, { carrot: 'root' }))?.timing.factId).toBe(factId);
    });
  });

  describe('suggestions', () => {
    const items = {
      carrot: [
        germination('g', 3, 4),
        harvest('h', { start: 'germination', unit: 'wk', minimum: 4 }),
      ],
      touchon: [harvest('v', { start: 'sowing', unit: 'd', minimum: 120, maximum: 150 })],
    };

    it('derives emergence and harvest, open until answered', () => {
      const [emergence, harvestCheck] = sowingSuggestions(planting(), timings(items));

      expect(emergence).toMatchObject({
        id: 'g:p:emergence:1',
        check: 'emergence',
        episode: 1,
        dueOn: '2026-06-14',
        state: { kind: 'open' },
        record: { start: 'sown', date: '2026-06-10' },
      });
      expect(harvestCheck).toMatchObject({
        id: 'g:p:harvest:1',
        check: 'harvest',
        dueOn: '2026-10-08',
        state: { kind: 'open' },
      });
    });

    it('none without a catalog or for a crop the gardener named', () => {
      expect(sowingSuggestions(planting(), null)).toEqual([]);
      const own = planting();
      own.target = { ...own.target, crop: { source: 'own', name: 'Basil' } };
      expect(sowingSuggestions(own, timings(items))).toEqual([]);
    });

    it('counts harvest from the came-up day once recorded', () => {
      const [, harvestCheck] = sowingSuggestions(
        planting({
          cameUpOn: day('2026-06-15'),
          emergence: { state: { kind: 'settled', activityId: 'e' as HortinisUuid } },
        }),
        timings({ carrot: items.carrot }),
      );

      expect(harvestCheck).toMatchObject({ dueOn: '2026-07-13', state: { kind: 'open' } });
    });

    it('ends both checks when nothing came up', () => {
      const checks = sowingSuggestions(
        planting({ emergence: { state: { kind: 'closed' } } }),
        timings(items),
      );

      expect(checks.map(({ state }) => state.kind)).toEqual(['closed', 'closed']);
      expect(checks.some((check) => sowingCheckDue(check, day('2027-01-01')))).toBe(false);
    });

    it('settles the harvest check with a recorded harvest', () => {
      const [, harvestCheck] = sowingSuggestions(
        planting({ harvestedBy: 'h' as HortinisUuid }),
        timings(items),
      );

      expect(harvestCheck?.state).toEqual({ kind: 'settled', activityId: 'h' });
    });

    it('moves the due dates with a changed sowing date and keeps the answers', () => {
      const reminded = { state: { kind: 'reminded', on: day('2026-06-20') } } as const;
      const [emergence] = sowingSuggestions(
        planting({ date: day('2026-06-01'), emergence: reminded }),
        timings(items),
      );

      expect(emergence).toMatchObject({ dueOn: '2026-06-05', state: reminded.state });
    });
  });

  describe('when a sowing check is asked', () => {
    const [emergence] = sowingSuggestions(planting(), timings({ carrot: [germination('g', 4)] }));
    const check = emergence!;

    it.each<[string, string, boolean]>([
      ['the day before it is due', '2026-06-13', false],
      ['on its due day', '2026-06-14', true],
      ['after its due day', '2026-06-20', true],
    ])('%s', (_, today, asked) => {
      expect(sowingCheckDue(check, day(today))).toBe(asked);
    });

    it('after Not yet, from the day it asks again, at local midnight', () => {
      const notYet = { ...check, state: { kind: 'reminded', on: day('2026-06-17') } } as const;

      expect(sowingCheckDue(notYet, day('2026-06-16'))).toBe(false);
      expect(sowingCheckDue(notYet, day('2026-06-17'))).toBe(true);
    });

    it('is grouped before watering, oldest due first, its future reminder apart', () => {
      const later = { ...check, id: 'later', dueOn: day('2026-06-15') };
      const reminder = {
        ...check,
        id: 'reminder',
        state: { kind: 'reminded', on: day('2026-06-20') },
      } as const;
      const watering = {
        id: 'water',
        check: 'watering',
        observedOn: day('2026-06-16'),
        state: { kind: 'open' },
      } as never;

      const groups = groupSuggestions([watering, later, check, reminder], [], day('2026-06-16'));

      expect(groups.open.map(({ id }) => id)).toEqual([check.id, 'later', 'water']);
      expect(groups.reminders.map(({ id }) => id)).toEqual(['reminder']);
    });
  });

  it('shows the facts of the subject the date comes from, for its check', () => {
    const chain = sowingChain(
      { crop: catalog('carrot') },
      timings({
        carrot: [germination('g', 4), harvest('h', { start: 'sowing', unit: 'd', minimum: 9 })],
      }),
    );
    const timing = emergenceDue(sown, chain)!.timing;

    expect(sowingEvidence('emergence', chain, timing, '1')).toMatchObject({
      status: 'evidence',
      items: [{ factId: 'g' }],
    });
    expect(sowingEvidence('harvest', chain, timing, '1')).toMatchObject({
      items: [{ factId: 'h' }],
    });
  });
});
