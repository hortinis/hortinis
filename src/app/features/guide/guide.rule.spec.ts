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
  it.each([
    ['care', 'rotation_classification'],
    ['spacing', 'establishment_guidance'],
    ['site', 'sun_requirement'],
    ['site', 'soil_ph_range'],
  ])('does not call %s empty when the catalog has a %s', (section, predicate) => {
    const water = fact('w', 'watering_guidance', { steps: [] });
    const empty = (extra: object, scope: EvidenceScope = 'crop') => {
      const guide = growingGuide(
        [subject('crop', [water]), subject(scope, [fact('f', predicate, {}, extra)])],
        undefined,
        '1',
      );
      return guide.status === 'guide' ? guide.empty : undefined;
    };

    expect(empty({})).not.toContain(section);
    expect(empty({}, 'broader-crop')).not.toContain(section);
    expect(empty({ reviewId: 'rejected' })).toContain(section);
    expect(empty({ status: 'withdrawn' })).toContain(section);
  });

  it('shows the default spacing of each method and level as recorded', () => {
    const standard = (id: string, method: string, inRow: number) =>
      fact(
        id,
        'default_spacing',
        {
          method,
          withinRow: { amount: inRow, unit: 'cm' },
          betweenRow: { amount: 30, unit: 'cm' },
        },
        { contextId: 'context' },
      );
    const guide = growingGuide(
      [
        subject('crop', [standard('s1', 'planted', 10), standard('s2', 'sown', 15)]),
        subject('broader-crop', [standard('s3', 'planted', 20)]),
      ],
      undefined,
      '1',
    );
    const [first] = items('spacing', standard('s1', 'planted', 10));

    expect(guide).toMatchObject({
      sections: [
        {
          id: 'spacing',
          scopes: [
            { scope: 'crop', items: [{ factId: 's1' }, { factId: 's2' }] },
            { scope: 'broader-crop', items: [{ factId: 's3' }] },
          ],
        },
      ],
    });
    expect(part(first)).toEqual({
      title: { kind: 'start', code: 'planted' },
      details: [
        {
          label: 'within-row',
          value: { kind: 'quantity', quantity: { minimum: 10, maximum: 10, unit: 'cm' } },
        },
        {
          label: 'between-row',
          value: { kind: 'quantity', quantity: { minimum: 30, maximum: 30, unit: 'cm' } },
        },
      ],
    });
    expect(first).toMatchObject({
      reviewStatus: 'accepted',
      source: { label: 'Seed house' },
      details: [{ label: 'context' }],
    });
  });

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
      empty: ['feeding', 'harvest', 'spacing', 'site', 'traits'],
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
        kind: 'codes',
        codes: [{ kind: 'part', code: 'fruit' }],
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

  describe('description', () => {
    const described = (id: string, type: string, extra: object = {}) =>
      fact(
        id,
        type === 'cultivar' ? 'cultivar_description' : 'display_description',
        { description: both(`${id}.`) },
        { subject: { type, id }, ...extra },
      );
    const shown = (...subjects: SubjectRecords[]) => {
      const guide = growingGuide(subjects, catalogVariety, '1');
      return guide.status === 'guide'
        ? { from: guide.description?.scope, text: guide.description?.text, note: guide.note }
        : guide.status;
    };
    const mulch = care('c', { action: 'mulch' });

    it('is the variety’s own, which is then not said to have nothing', () => {
      expect(
        shown(
          subject('variety', [described('v', 'cultivar')]),
          subject('crop', [mulch, described('p', 'plant-concept')]),
        ),
      ).toEqual({ from: 'variety', text: both('v.'), note: undefined });
    });

    it('falls back to the crop’s, with its source and review status', () => {
      const guide = growingGuide(
        [
          subject('variety', [described('v', 'cultivar', { reviewId: 'rejected' })]),
          subject('crop', [mulch, described('p', 'plant-concept')]),
        ],
        catalogVariety,
        '1',
      );
      expect(guide).toMatchObject({
        note: 'nothing-on-variety',
        description: {
          scope: 'crop',
          text: both('p.'),
          source: { label: 'Seed house' },
          reviewStatus: 'accepted',
        },
      });
    });

    it('shows without any guidance, with every section named as empty', () => {
      const crop = growingGuide(
        [subject('crop', [described('p', 'plant-concept')])],
        undefined,
        '1',
      );
      expect(crop).toMatchObject({
        status: 'guide',
        sections: [],
        empty: ['care', 'watering', 'feeding', 'harvest', 'spacing', 'site'],
        description: {
          scope: 'crop',
          text: both('p.'),
          source: { label: 'Seed house' },
          reviewStatus: 'accepted',
        },
      });
      expect(crop).not.toHaveProperty('note');
    });

    it('shows for a variety without guidance whose crop is gone from the catalog', () => {
      expect(
        growingGuide([subject('variety', [described('v', 'cultivar')])], catalogVariety, '1'),
      ).toMatchObject({
        status: 'guide',
        note: 'missing-crop',
        sections: [],
        description: { scope: 'variety', text: both('v.') },
      });
    });

    it('is never the broader crop’s', () => {
      const guide = growingGuide(
        [subject('crop', [mulch]), subject('broader-crop', [described('b', 'plant-concept')])],
        undefined,
        '1',
      );
      expect(guide.status).toBe('guide');
      expect(guide).not.toHaveProperty('description');
    });
  });

  describe('feeding', () => {
    const codes = (kind: string, ...list: string[]) => ({
      kind: 'codes',
      codes: list.map((code) => ({ kind, code })),
    });
    const feed = (action: object, extra: object = {}) =>
      items(
        'feeding',
        fact('n', 'nutrition_guidance', {
          relationship: 'independent',
          actions: [action],
          ...extra,
        }),
      )[0];

    it('keeps every detail of an action, with the fact’s setting', () => {
      const item = feed(
        {
          action: 'feed',
          strength: 'recommended',
          product: both('Feed at 50 °F'),
          dose: 'product-label',
          allOfTiming: [
            { kind: 'after', anchor: both('flowering') },
            { kind: 'before', anchor: both('ripening') },
          ],
          interval: { minimum: 2, maximum: 3, unit: 'wk' },
          allOfConditions: [both('In pots')],
          adjustFor: [both('Growth')],
          nutrient: 'K',
          risk: both('Leaf burn'),
          setting: 'container',
        },
        { sourceSetting: both('Home garden') },
      );

      expect(part(item)).toMatchObject({
        title: { kind: 'feeding', code: 'feed' },
        strength: 'recommended',
      });
      expect(part(item)?.details).toEqual([
        { label: 'product', value: { kind: 'texts', texts: [both('Feed at 10\u00a0°C')] } },
        { label: 'nutrient', value: codes('nutrition', 'K') },
        { label: 'amount', value: codes('nutrition', 'dose:product-label') },
        {
          label: 'after',
          value: {
            kind: 'timing',
            timings: [{ kind: 'after', texts: [both('flowering')], months: [] }],
          },
        },
        {
          label: 'before',
          value: {
            kind: 'timing',
            timings: [{ kind: 'before', texts: [both('ripening')], months: [] }],
          },
        },
        {
          label: 'interval',
          value: { kind: 'quantity', quantity: { minimum: 2, maximum: 3, unit: 'wk' } },
        },
        { label: 'conditions', value: { kind: 'texts', texts: [both('In pots')] } },
        { label: 'adjust', value: { kind: 'texts', texts: [both('Growth')] } },
        { label: 'risk', value: { kind: 'texts', texts: [both('Leaf burn')] } },
        { label: 'place', value: codes('site', 'container') },
      ]);
      expect(item?.details).toEqual([
        { label: 'setting', value: { kind: 'texts', texts: [both('Home garden')] } },
      ]);
    });

    it('gives a planting amount in both units and leaves unresolved rates out', () => {
      const item = feed({
        action: 'apply-planting-fertilizer-benchmark',
        prerequisites: ['soil-texture'],
        purpose: 'increase-yield',
        formulationExamples: [{ soilTexture: 'heavier', sourceGrade: '16-20-0' }],
        amount: {
          approximate: true,
          original: [
            { value: 7, unit: 'g' },
            { value: 0.25, unit: 'oz' },
          ],
          per: 'seed-piece',
        },
        placement: {
          locations: ['planting-row'],
          soilBetweenProductAndSeedPiece: [{ value: 2.5, unit: 'cm' }],
        },
        unresolvedSourceRates: [{ printed: '200dg/ha', issue: 'ambiguous-area-unit' }],
      });

      expect(part(item)?.details).toEqual([
        { label: 'product', value: codes('nutrition', '16-20-0', 'heavier') },
        {
          label: 'amount',
          value: {
            kind: 'amounts',
            phrase: 'seed-piece',
            quantities: [
              { minimum: 7, maximum: 7, unit: 'g', qualifier: 'approximate' },
              { minimum: 0.25, maximum: 0.25, unit: 'oz' },
            ],
          },
        },
        { label: 'why', value: codes('nutrition', 'increase-yield') },
        { label: 'where', value: codes('nutrition', 'planting-row') },
        {
          label: 'where',
          value: {
            kind: 'amounts',
            phrase: 'soil-between',
            quantities: [{ minimum: 2.5, maximum: 2.5, unit: 'cm' }],
          },
        },
        { label: 'needs', value: codes('nutrition', 'soil-texture') },
      ]);
      expect(JSON.stringify(item)).not.toContain('200dg');
    });

    it('keeps a programme’s total, first dose and remaining doses', () => {
      const item = feed({
        action: 'apply-split-nutrient-program',
        soil: 'mineral',
        total: { nutrient: 'N', original: [{ value: 98, unit: 'lb' }], per: 'acre' },
        preferredSources: ['calcium-nitrate'],
        first: { fractionOfTotal: 0.5, timing: { kind: 'season', cue: both('spring') } },
        remainder: {
          method: 'side-dress',
          applicationOptions: [2, 3],
          repeatInterval: { value: 3, unit: 'wk' },
        },
      });

      expect(part(item)?.details.map(({ label }) => label)).toEqual([
        'sources',
        'nutrient',
        'total',
        'first-dose',
        'when',
        'then',
        'interval',
        'soil',
      ]);
      expect(detail(item, 'first-dose')).toMatchObject({
        phrase: 'share',
        quantities: [{ maximum: 50, unit: '%' }],
      });
      expect(detail(item, 'then')).toMatchObject({
        phrase: 'side-dress',
        quantities: [{ maximum: 2, unit: 'count' }, { maximum: 3 }],
      });
    });

    it('keeps seasons, limits, tests and cautions', () => {
      expect(
        detail(
          feed({
            action: 'switch-seasonal-feed',
            phases: [
              {
                formulation: 'balanced-winter-citrus-feed',
                from: { month: 11, part: 'whole-month' },
                through: { month: 3, part: 'mid' },
              },
            ],
          }),
          'by-season',
        ),
      ).toEqual({
        kind: 'phase',
        product: { kind: 'nutrition', code: 'balanced-winter-citrus-feed' },
        from: { month: 11, part: 'whole-month' },
        through: { month: 3, part: 'mid' },
      });
      expect(
        detail(
          feed({
            action: 'limit-nutrient-input',
            limit: { relation: 'maximum', quantity: { amount: 90, unit: 'kg/ha' }, period: 'year' },
          }),
          'limit',
        ),
      ).toEqual({
        kind: 'amounts',
        phrase: 'year',
        quantities: [{ maximum: 90, unit: 'kg/ha' }],
      });
      expect(
        detail(
          feed({
            action: 'test-soil',
            interval: { amount: 8, unit: 'a' },
            intervalLimit: 'maximum',
          }),
          'interval',
        ),
      ).toEqual({ kind: 'quantity', quantity: { maximum: 8, unit: 'a' } });
      expect(
        detail(feed({ action: 'base-fertilization-on-soil-test', tests: ['pH', 'P'] }), 'tests'),
      ).toEqual(codes('nutrition', 'pH', 'P'));
      expect(
        detail(
          feed({ action: 'assess-possible-deficiency', cautions: ['new-caution'] }),
          'caution',
        ),
      ).toEqual(codes('nutrition', 'new-caution'));
    });

    it('labels what an excess comes from as something to avoid', () => {
      const labels = (action: string) =>
        part(
          feed({ action, product: both('High nitrogen'), productOptions: [both('A'), both('B')] }),
        )?.details.map(({ label }) => label);
      expect(labels('avoid-excess-nutrient')).toEqual(['avoid', 'avoid']);
      expect(labels('feed')).toEqual(['product', 'product']);
    });

    it('reads a plain string as text in °C, and only the schema’s codes as codes', () => {
      const written = feed({
        action: 'feed',
        purpose: 'Warm soil above 50 °F',
        frequency: 'Weekly above 50 °F',
      });
      expect(detail(written, 'why')).toEqual({
        kind: 'texts',
        texts: ['Warm soil above 10\u00a0°C'],
      });
      expect(detail(written, 'often')).toEqual({
        kind: 'texts',
        texts: ['Weekly above 10\u00a0°C'],
      });
      const coded = feed({ action: 'x', purpose: 'allow-decomposition', frequency: 'uncommon' });
      expect(detail(coded, 'why')).toEqual(codes('nutrition', 'allow-decomposition'));
      expect(detail(coded, 'often')).toEqual(codes('nutrition', 'uncommon'));
    });

    it('keeps a product and its options', () => {
      const item = feed({
        action: 'feed',
        product: both('Feed'),
        productOptions: [both('Compost'), both('Manure')],
      });
      expect(part(item)?.details).toEqual([
        { label: 'product', value: { kind: 'texts', texts: [both('Feed')] } },
        { label: 'product', value: { kind: 'texts', texts: [both('Compost'), both('Manure')] } },
      ]);
    });

    it('says extra feed is not needed, and keeps alternatives together', () => {
      const [item] = items(
        'feeding',
        fact('n', 'nutrition_guidance', {
          relationship: 'alternatives',
          actions: [
            { action: 'supplemental-feed-unnecessary', when: 'growing-in-border' },
            { action: 'mulch', strength: 'optional' },
          ],
        }),
      );
      expect(item?.groups[0]).toMatchObject({
        relationship: 'alternatives',
        parts: [{ strength: 'unnecessary' }, { strength: 'optional' }],
      });
    });
  });

  it('shows a site option from its codes alone, a place to avoid, and pH', () => {
    const [item] = items(
      'site',
      fact('s', 'site_guidance', {
        options: [
          {
            role: 'preferred',
            light: 'full_sun',
            minimumSunHoursPerDay: 8,
            setting: 'in_ground',
            exposure: 'sheltered',
            humidity: 'high',
            texture: 'loam',
            drainage: 'well_drained',
            organicMatter: 'high',
            clayContent: { minimum: 30, unit: '%' },
            phClass: 'acidic',
            phRange: { minimum: 6, maximum: 6.5 },
            appliesWhen: both('In pots'),
          },
          { role: 'avoid', qualification: both('Frost below 32 °F') },
        ],
      }),
    );

    const site = (...list: string[]) => ({
      kind: 'codes',
      codes: list.map((code) => ({ kind: 'site', code })),
    });
    expect(item?.groups[0]?.parts).toEqual([
      {
        title: { kind: 'role', code: 'preferred' },
        details: [
          { label: 'light', value: site('full_sun') },
          {
            label: 'sun',
            value: { kind: 'amounts', phrase: 'day', quantities: [{ minimum: 8, unit: 'h' }] },
          },
          { label: 'place', value: site('in_ground', 'sheltered', 'humidity:high') },
          { label: 'soil', value: site('loam', 'well_drained', 'organic:high') },
          { label: 'clay', value: { kind: 'quantity', quantity: { minimum: 30, unit: '%' } } },
          { label: 'ph', value: site('acidic') },
          {
            label: 'ph',
            value: { kind: 'quantity', quantity: { minimum: 6, maximum: 6.5, unit: 'count' } },
          },
          { label: 'applies', value: { kind: 'texts', texts: [both('In pots')] } },
        ],
      },
      { title: { kind: 'role', code: 'avoid' }, text: both('Frost below 0\u00a0°C'), details: [] },
    ]);
  });

  describe('variety traits', () => {
    const traits = (...list: object[]) =>
      items('traits', fact('t', 'variety_traits', { traits: list }))[0]?.traits;

    it('keeps text, quantity, rating, stature and the compared variety', () => {
      expect(
        traits(
          { trait: 'shape', part: 'tuber', text: both('Oval') },
          {
            trait: 'count',
            text: both('Cloves per bulb'),
            quantity: { minimum: 9, maximum: 16, unit: '1' },
          },
          { trait: 'length', quantity: { maximum: 10, unit: 'cm' }, qualifier: 'up-to' },
          { trait: 'length', quantity: { amount: 80, unit: 'mm' }, qualifier: 'mean' },
          { trait: 'stature', stature: 'dwarf' },
          { trait: 'earliness', text: both('Earlier'), comparedWith: 'Fina' },
        ),
      ).toEqual([
        {
          name: { kind: 'trait', code: 'shape' },
          part: { kind: 'part', code: 'tuber' },
          values: [{ kind: 'texts', texts: [both('Oval')] }],
        },
        {
          name: { kind: 'trait', code: 'count' },
          values: [
            { kind: 'texts', texts: [both('Cloves per bulb')] },
            { kind: 'quantity', quantity: { minimum: 9, maximum: 16, unit: 'count' } },
          ],
        },
        {
          name: { kind: 'trait', code: 'length' },
          values: [{ kind: 'quantity', quantity: { maximum: 10, unit: 'cm' } }],
        },
        {
          name: { kind: 'trait', code: 'length' },
          values: [
            {
              kind: 'quantity',
              quantity: { minimum: 80, maximum: 80, unit: 'mm', qualifier: 'mean' },
            },
          ],
        },
        {
          name: { kind: 'trait', code: 'stature' },
          values: [{ kind: 'codes', codes: [{ kind: 'stature', code: 'dwarf' }] }],
        },
        {
          name: { kind: 'trait', code: 'earliness' },
          values: [{ kind: 'texts', texts: [both('Earlier')] }],
          comparedWith: 'Fina',
        },
      ]);
    });

    it('marks a French-only rating and leaves out a score its label repeats', () => {
      expect(
        traits(
          {
            trait: 'other',
            label: both('Large tubers'),
            rating: { label: 'Moyenne', scheme: 'SEMAE/FN3PT reference', score: 5 },
          },
          { trait: 'pungency', rating: { label: '8', scheme: 'Heat scale', score: 8 } },
        ),
      ).toEqual([
        {
          name: { kind: 'label', text: both('Large tubers') },
          values: [{ kind: 'rating', text: 'Moyenne', score: 5, french: true }],
          scale: { kind: 'rating', text: 'SEMAE/FN3PT reference', french: false },
        },
        {
          name: { kind: 'trait', code: 'pungency' },
          values: [{ kind: 'rating', text: '8', french: false }],
          scale: { kind: 'rating', text: 'Heat scale', french: false },
        },
      ]);
    });

    it('are named as missing only for a catalog variety, and exist on a growing type', () => {
      const mulch = care('c', { action: 'mulch' });
      const habit = fact('t', 'variety_traits', {
        traits: [{ trait: 'habit', text: both('Bushy') }],
      });
      const empty = (guide: Guide) => (guide.status === 'guide' ? guide.empty : undefined);

      expect(empty(growingGuide([subject('crop', [mulch])], undefined, '1'))).not.toContain(
        'traits',
      );
      expect(
        empty(
          growingGuide([subject('variety', []), subject('crop', [mulch])], catalogVariety, '1'),
        ),
      ).toContain('traits');
      expect(growingGuide([subject('crop', [habit])], undefined, '1')).toMatchObject({
        sections: [{ id: 'traits', scopes: [{ scope: 'crop' }] }],
      });
    });
  });
});
