import { type Guide, type GuideItem, type GuideSectionId } from '../guide';
import { type PlantName } from '../planting';
import { type EvidenceScope } from '../suggestion';
import { type CatalogRecord, type SubjectRecords } from '../suggestion/catalog-evidence.rule';
import { frenchOnly, growingGuide } from './guide.rule';

const both = (en: string) => ({ en, fr: `${en} (fr)` });

const related = new Map<string, CatalogRecord>([
  ['accepted', { id: 'accepted', status: 'accepted' }],
  ['rejected', { id: 'rejected', status: 'rejected' }],
  ['superseded', { id: 'superseded', status: 'superseded' }],
  ['reference', { id: 'reference', sourceId: 'source' }],
  ['source', { id: 'source', name: 'Seed house', homepage: 'https://seeds.example/' }],
  [
    'context',
    {
      id: 'context',
      growingSystem: 'outdoor',
      productionSetting: 'home-garden',
      observation: { qualifications: ['Life stage: ripe fruit'] },
    },
  ],
]);

function fact(id: string, predicate: string, value: object, extra: object = {}) {
  return {
    kind: 'plant-fact',
    record: {
      id,
      predicate,
      value,
      status: 'active',
      reviewId: 'accepted',
      evidenceReferenceIds: ['reference'],
      ...extra,
    } as CatalogRecord,
  };
}

function subject(
  scope: EvidenceScope,
  entries: SubjectRecords['entries'],
  id: string = scope,
): SubjectRecords {
  return { scope, subject: { id }, entries, related };
}

const care = (id: string, action: object, relationship = 'independent') =>
  fact(id, 'care_guidance', {
    groups: [
      { relationship, actions: [{ target: both('stems'), strength: 'recommended', ...action }] },
    ],
  });

const catalogVariety: PlantName = {
  source: 'catalog',
  subjectId: 'variety',
  release: '1',
  names: {},
};

/** The items of a guide on one crop with these facts. */
function items(section: GuideSectionId, ...entries: SubjectRecords['entries']): GuideItem[] {
  const guide = growingGuide([subject('crop', entries)], undefined, '1');
  return guide.status === 'guide'
    ? (guide.sections.find(({ id }) => id === section)?.scopes[0]?.items ?? [])
    : [];
}

const part = (item: GuideItem | undefined) => item?.groups[0]?.parts[0];
const detail = (item: GuideItem | undefined, label: string) =>
  part(item)?.details.find((found) => found.label === label)?.value;

describe('growing guide rule', () => {
  it('orders the sections and keeps variety, crop and broader crop apart', () => {
    const watering = (id: string) =>
      fact(id, 'watering_guidance', { steps: [{ role: 'irrigation', guidance: both('Water') }] });
    const guide = growingGuide(
      [
        subject('variety', [watering('w1')]),
        subject('crop', [care('c2', { action: 'mulch' }), care('c1', { action: 'thin' })]),
        subject('broader-crop', [watering('w2'), care('c3', { action: 'mulch' })]),
      ],
      catalogVariety,
      '2026.12',
    );

    expect(guide).toMatchObject({
      status: 'guide',
      release: '2026.12',
      empty: ['harvest'],
      sections: [
        {
          id: 'care',
          scopes: [
            { scope: 'crop', items: [{ factId: 'c1' }, { factId: 'c2' }] },
            { scope: 'broader-crop', items: [{ factId: 'c3' }] },
          ],
        },
        {
          id: 'watering',
          scopes: [
            { scope: 'variety', items: [{ factId: 'w1' }] },
            { scope: 'broader-crop', items: [{ factId: 'w2' }] },
          ],
        },
      ],
    });
    expect(guide).not.toHaveProperty('note');
  });

  it.each<[string, SubjectRecords[], PlantName | undefined, Partial<Guide>]>([
    ['nothing found', [], undefined, { status: 'not-in-catalog' }],
    ['no facts', [subject('crop', [])], undefined, { status: 'no-guidance' }],
    [
      'an own variety',
      [subject('crop', [care('c', { action: 'mulch' })])],
      { source: 'own', name: 'Gold' },
      { status: 'guide', note: 'own-variety' },
    ],
    [
      'a variety not in the catalog',
      [subject('crop', [care('c', { action: 'mulch' })])],
      catalogVariety,
      { status: 'guide', note: 'missing-variety' },
    ],
    [
      'a variety without guidance',
      [subject('variety', []), subject('crop', [care('c', { action: 'mulch' })])],
      catalogVariety,
      { status: 'guide', note: 'nothing-on-variety' },
    ],
    [
      'a crop gone from the catalog whose variety has guidance',
      [subject('variety', [care('c', { action: 'mulch' })])],
      catalogVariety,
      { status: 'guide', note: 'missing-crop' },
    ],
    [
      'a crop gone from the catalog whose variety has none',
      [subject('variety', [])],
      catalogVariety,
      { status: 'not-in-catalog' },
    ],
  ])('reports %s', (_, subjects, variety, expected) => {
    expect(growingGuide(subjects, variety, '1')).toMatchObject(expected);
  });

  it('leaves out inactive facts and rejected or superseded reviews, and shows the others', () => {
    const shown = items(
      'care',
      ...[
        { reviewId: 'accepted' },
        { reviewId: 'rejected' },
        { reviewId: 'superseded' },
        { reviewId: 'not in the snapshot' },
        { status: 'retired' },
      ].map((extra, index) => {
        const { kind, record } = care(`c${index}`, { action: 'mulch' });
        return { kind, record: { ...record, ...extra } as CatalogRecord };
      }),
    );

    expect(shown.map(({ factId, reviewStatus }) => [factId, reviewStatus])).toEqual([
      ['c0', 'accepted'],
      ['c3', undefined],
    ]);
    expect(shown[0]?.source).toEqual({ label: 'Seed house', url: 'https://seeds.example/' });
  });

  it('adds the growing context as codes and leaves its curation notes out', () => {
    const { kind, record } = care('c', { action: 'mulch' });
    const [item] = items('care', { kind, record: { ...record, contextId: 'context' } });

    expect(item?.details).toEqual([
      {
        label: 'context',
        value: {
          kind: 'context',
          context: { growingSystem: 'outdoor', productionSetting: 'home-garden' },
        },
      },
    ]);
  });

  describe('care', () => {
    it('keeps every detail of an action', () => {
      const [item] = items(
        'care',
        care('c', {
          action: 'hill',
          strength: 'prohibited',
          method: both('Mound soil'),
          purpose: both('Cover tubers'),
          methodKind: 'hand-pull',
          material: both('Straw'),
          tool: both('Hoe'),
          cutPosition: both('Above a leaf'),
          placement: both('At the base'),
          frequency: both('Twice'),
          duration: { minimum: 2, maximum: 3, unit: 'wk' },
          allOfTiming: [
            { kind: 'season', cue: both('Spring') },
            {
              kind: 'elapsed-from',
              anchor: both('flowering'),
              interval: { amount: 6, unit: 'wk' },
            },
            { kind: 'calendar-months', months: [7, 8] },
          ],
          anyOfTiming: [
            { kind: 'before', anchor: both('frost') },
            { kind: 'season', cue: both('Autumn') },
          ],
          dimensions: [
            { measure: 'height', unit: 'cm', value: 20, relation: 'minimum' },
            { measure: 'temperature', unit: 'degF', value: 50, relation: 'maximum' },
            { measure: 'buds', unit: 'count', value: 3, relation: 'approximate' },
          ],
          allOfConditions: [both('Dry soil')],
          anyOfConditions: [both('Wind')],
          rating: { label: both('Poorly suited') },
        }),
      );

      expect(part(item)).toMatchObject({
        title: { kind: 'care', code: 'hill' },
        strength: 'prohibited',
        text: both('Mound soil'),
      });
      expect(part(item)?.details.map(({ label }) => label)).toEqual([
        'what',
        'why',
        'method',
        'material',
        'tool',
        'cut',
        'when',
        'after',
        'when',
        'when-any',
        'often',
        'lasts',
        'where',
        'height',
        'temperature',
        'buds',
        'conditions',
        'when-any',
        'rating',
      ]);
      expect(detail(item, 'height')).toEqual({
        kind: 'quantity',
        quantity: { minimum: 20, unit: 'cm' },
      });
      expect(detail(item, 'temperature')).toEqual({
        kind: 'quantity',
        quantity: { maximum: 10, unit: 'Cel' },
      });
      expect(detail(item, 'buds')).toEqual({
        kind: 'quantity',
        quantity: { minimum: 3, maximum: 3, unit: 'count', qualifier: 'approximate' },
      });
    });

    it('keeps alternatives and sequences together', () => {
      const actions = [
        { action: 'mulch', strength: 'optional', target: both('soil') },
        { action: 'not-a-known-code', strength: 'optional', target: both('soil') },
      ];
      const [item] = items(
        'care',
        fact('c', 'care_guidance', {
          groups: [
            { relationship: 'alternatives', actions },
            { relationship: 'sequence', actions },
          ],
        }),
      );

      expect(
        item?.groups.map(({ relationship, parts }) => [
          relationship,
          parts.map(({ title }) => title.code),
        ]),
      ).toEqual([
        ['alternatives', ['mulch', 'not-a-known-code']],
        ['sequence', ['mulch', 'not-a-known-code']],
      ]);
    });

    it('shows observations without groups, and after the groups of a fact with both', () => {
      const observations = [
        { kind: 'risk', relatedAction: 'train', target: both('Pots'), text: both('Leggy') },
      ];
      const groups = [
        { relationship: 'independent', actions: [{ action: 'mulch', target: both('soil') }] },
      ];
      const [alone, together] = items(
        'care',
        fact('a', 'care_guidance', { observations }),
        fact('b', 'care_guidance', { groups, observations }),
      );

      expect(part(alone)).toMatchObject({
        title: { kind: 'observation', code: 'risk' },
        text: both('Leggy'),
        details: [{ label: 'what' }, { label: 'about' }],
      });
      expect(together?.groups.map(({ parts }) => parts[0]?.title.code)).toEqual(['mulch', 'risk']);
    });
  });

  it('shows watering steps with their limits, applicability once, setting and qualifications', () => {
    const [item] = items(
      'watering',
      fact('w', 'watering_guidance', {
        applicability: both('Pots'),
        applicabilityPath: [both('Pots'), both('Small pots')],
        sourceSetting: both('Field'),
        qualifications: [both('No dose')],
        steps: [
          {
            role: 'water-supply',
            guidance: both('Keep moist'),
            stage: both('Growth'),
            observationTrigger: both('Dry soil'),
            anyOfConditions: [both('Heat')],
            sourceAmounts: [
              { dimension: 'depth-over-area', unit: 'cm', qualifier: 'stated', value: 2.5 },
            ],
            amountTiming: { kind: 'period-total', period: { unit: 'wk', value: 1 } },
            waterAccounting: 'includes-rainfall',
          },
        ],
      }),
    );

    expect(part(item)?.details.map(({ label }) => label)).toEqual([
      'amount',
      'stage',
      'when-any',
      'trigger',
    ]);
    expect(item?.details).toEqual([
      {
        label: 'applies',
        value: { kind: 'texts', texts: [both('Pots'), both('Small pots')], path: true },
      },
      { label: 'setting', value: { kind: 'texts', texts: [both('Field')] } },
      { label: 'qualification', value: { kind: 'texts', texts: [both('No dose')] } },
    ]);
  });

  it('converts °F in the event of a watering amount and in a rating’s scale', () => {
    const [watered] = items(
      'watering',
      fact('w', 'watering_guidance', {
        steps: [
          {
            role: 'irrigation',
            guidance: both('Water'),
            sourceAmounts: [
              { dimension: 'depth-over-area', unit: 'cm', qualifier: 'stated', value: 1 },
            ],
            amountTiming: { kind: 'per-application', event: both('Above 86 °F') },
            waterAccounting: 'irrigation-only',
          },
        ],
      }),
    );
    const [rated] = items(
      'harvest',
      fact('h', 'harvest_guidance', {
        operation: 'storage-rating',
        guidance: both('Keeps'),
        rating: { label: both('good'), scheme: both('Keeping at 41 °F') },
      }),
    );

    expect(detail(watered, 'amount')).toMatchObject({
      step: { amountTiming: { event: both('Above 30\u00a0°C') } },
    });
    expect(detail(rated, 'scale')).toMatchObject({ text: both('Keeping at 5\u00a0°C') });
  });

  describe('harvest and storage', () => {
    const harvest = (id: string, value: object) =>
      fact(id, 'harvest_guidance', {
        operation: 'fresh-storage',
        part: 'fruit',
        guidance: both('Store.'),
        ...value,
      });

    it('follows the order of the work, an unknown operation last', () => {
      const operations = ['maturity-class', 'new-operation', 'fresh-storage', 'harvest'];
      expect(
        items('harvest', ...operations.map((operation) => harvest(operation, { operation }))).map(
          ({ factId }) => factId,
        ),
      ).toEqual(['harvest', 'fresh-storage', 'maturity-class', 'new-operation']);
    });

    it('shows guidance without a time to harvest, with its °F as °C everywhere', () => {
      const [item] = items(
        'harvest',
        harvest('h', {
          guidance: { en: 'Store at 40–45 °F.', fr: 'Conservez à 40–45 °F.' },
          temperature: { minimum: 31, maximum: 32, unit: '[degF]' },
          temperatureQualifier: 'optimum',
          relativeHumidity: { minimum: 95, maximum: 95, unit: '%' },
          diameter: { maximum: 5, unit: 'cm' },
          diameterQualifier: 'upper-limit',
          minimumSheetSpacing: { amount: 10, unit: 'cm' },
          preparation: [both('Cool to 50 °F')],
          cues: [both('Firm')],
          stage: 'postharvest',
        }),
      );

      expect(part(item)?.text).toEqual({
        en: 'Store at 4–7\u00a0°C.',
        fr: 'Conservez à 4–7\u00a0°C.',
      });
      expect(detail(item, 'part')).toEqual({
        kind: 'code',
        code: { kind: 'part', code: 'fruit' },
      });
      expect(detail(item, 'temperature')).toEqual({
        kind: 'quantity',
        quantity: { minimum: -1, maximum: 0, unit: 'Cel', qualifier: 'optimum' },
      });
      expect(detail(item, 'diameter')).toEqual({
        kind: 'quantity',
        quantity: { maximum: 5, unit: 'cm' },
      });
      expect(detail(item, 'sheets')).toEqual({
        kind: 'quantity',
        quantity: { minimum: 10, unit: 'cm' },
      });
      expect(detail(item, 'first')).toEqual({
        kind: 'texts',
        texts: [{ en: 'Cool to 10\u00a0°C', fr: 'Cool to 10\u00a0°C (fr)' }],
      });
      expect(JSON.stringify(item)).not.toMatch(/°\s*F|degF/);
    });

    it('names what each time counts from, with its condition', () => {
      const [item] = items(
        'harvest',
        harvest('h', {
          operation: 'harvest-timing',
          timing: [
            {
              role: 'time-to-harvest',
              start: 'sowing',
              duration: { minimum: 60, unit: 'd' },
              qualifier: 'as-little-as',
              condition: both('Early sowings'),
            },
            { role: 'best-quality-window', start: 'harvest', duration: { maximum: 2, unit: 'wk' } },
          ],
        }),
      );

      expect(part(item)?.details.slice(1)).toEqual([
        {
          label: 'time-to-harvest',
          start: 'sowing',
          value: {
            kind: 'quantity',
            quantity: { minimum: 60, unit: 'd', qualifier: 'as-little-as' },
            condition: both('Early sowings'),
          },
        },
        {
          label: 'best-quality-window',
          start: 'harvest',
          value: { kind: 'quantity', quantity: { maximum: 2, unit: 'wk' } },
        },
      ]);
    });
  });

  it.each([
    [both('Moyenne'), both('SEMAE cultivar maturity'), { label: false, scheme: false }],
    [
      { en: 'Demi-précoce', fr: 'Demi-précoce' },
      both('SEMAE cultivar maturity'),
      { label: true, scheme: false },
    ],
    [
      { en: 'Moyenne', fr: 'Moyenne' },
      both('SEMAE aptitude à la conservation'),
      { label: true, scheme: true },
    ],
    ['Faible', 'SEMAE/FN3PT ordinal calibration reference', { label: true, scheme: false }],
    [{ en: '135', fr: '135' }, both('Another scale'), { label: false, scheme: false }],
    ['long', undefined, { label: false, scheme: false }],
  ])('marks the French-only parts of the rating %j on %j', (label, scheme, expected) => {
    expect(frenchOnly(label, scheme)).toEqual(expected);
  });
});
