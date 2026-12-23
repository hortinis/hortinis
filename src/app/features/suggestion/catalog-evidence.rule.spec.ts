import {
  broaderCropId,
  type CatalogRecord,
  evidenceItems,
  evidenceSubjects,
  frostPredicates,
  sameEvidencePlanting,
  sowingPredicates,
  sourceLabel,
  type SubjectRecords,
  subjectNames,
  wateringEvidence,
} from './catalog-evidence.rule';
import { type EvidenceScope } from '../suggestion';

const cultivar: CatalogRecord = {
  id: 'touchon',
  status: 'active',
  plantConceptId: 'carrot',
  denomination: 'Touchon',
};
const carrot: CatalogRecord = { id: 'carrot', status: 'active', kind: 'generic' };
const nantes: CatalogRecord = {
  id: 'nantes',
  status: 'active',
  kind: 'growing-type',
  parentPlantConceptId: 'carrot',
};
const names = [
  { languageTag: 'en', value: 'Cultivated carrot', preferred: true },
  { languageTag: 'en-GB', value: 'Carrot', preferred: false },
  { languageTag: 'fr-FR', value: 'Carotte', preferred: false },
  { languageTag: 'de', value: 'Möhre', preferred: true },
].map((name, index) => ({
  kind: 'localized-name',
  record: { id: `name_${index}`, kind: 'common', ...name },
}));

function fact(id: string, subject: string, value: unknown, extra: object = {}) {
  return {
    kind: 'plant-fact',
    record: {
      id,
      status: 'active',
      subject: { id: subject },
      predicate: 'watering_guidance',
      value,
      evidenceReferenceIds: ['reference'],
      reviewId: 'review',
      contextId: 'context',
      ...extra,
    } as CatalogRecord,
  };
}

const related = new Map<string, CatalogRecord>([
  [
    'reference',
    {
      id: 'reference',
      locator: 'Ongoing care / Watering',
      sourceRecordKey: { source: { sourceId: 'source' } },
    },
  ],
  ['source', { id: 'source', name: 'Review evidence: https://www.biaugerme.com/carotte' }],
  ['review', { id: 'review', purpose: 'content', status: 'accepted' }],
  [
    'context',
    {
      id: 'context',
      growingSystem: 'outdoor',
      soilOrContainer: 'unknown',
      productionSetting: 'commercial-field',
      observation: { qualifications: ['Seed supplier garden guidance'] },
    },
  ],
]);

const steps = [{ role: 'irrigation', guidance: 'Keep the seedbed moist until emergence.' }];
const bilingual = {
  sourceSetting: { en: 'Outdoor soil culture', fr: 'Culture en pleine terre' },
  qualifications: [{ en: 'No local dose', fr: 'Aucune dose locale' }],
  steps: [
    {
      role: 'irrigation',
      guidance: { en: 'Keep moisture steady.', fr: 'Gardez une humidité régulière.' },
      stage: { en: 'Summer growth', fr: 'Croissance estivale' },
      observationTrigger: 'Compost can dry quickly',
      allOfConditions: [{ en: 'Summer', fr: 'Été' }],
      anyOfConditions: ['Hot weather'],
      sourceAmounts: [{ dimension: 'depth-over-area', unit: 'mm', qualifier: 'stated', value: 25 }],
      amountTiming: { kind: 'per-reported-interval', period: { unit: 'wk', value: 1 } },
      waterAccounting: 'includes-rainfall',
    },
  ],
};

function records(
  scope: EvidenceScope,
  subject: CatalogRecord,
  entries: SubjectRecords['entries'],
  links = related,
): SubjectRecords {
  return { scope, subject, entries, related: links };
}

describe('catalog evidence rules', () => {
  it('starts the chain with the catalog variety, then the catalog crop', () => {
    const catalog = (subjectId: string) =>
      ({ source: 'catalog', subjectId, release: '1', names: {} }) as const;
    const own = { source: 'own', name: 'Basil' } as const;

    expect(evidenceSubjects(catalog('carrot'), catalog('touchon'))).toEqual([
      { scope: 'variety', subjectId: 'touchon' },
      { scope: 'crop', subjectId: 'carrot' },
    ]);
    expect(evidenceSubjects(catalog('carrot'))).toEqual([{ scope: 'crop', subjectId: 'carrot' }]);
    expect(evidenceSubjects(catalog('carrot'), own)).toEqual([
      { scope: 'crop', subjectId: 'carrot' },
    ]);
    expect(evidenceSubjects(own)).toEqual([]);
    expect(broaderCropId(nantes)).toBe('carrot');
    expect(broaderCropId(carrot)).toBeUndefined();
  });

  it.each<[string, CatalogRecord, { label: string; url?: string }]>([
    [
      'labels a review URL by its host without www',
      { id: 's', name: 'Review evidence: https://www.rhs.org.uk/plants/lavender/growing-guide/' },
      {
        label: 'rhs.org.uk',
        url: 'https://www.rhs.org.uk/plants/lavender/growing-guide/',
      },
    ],
    [
      'labels a bare URL by its host',
      { id: 's', name: 'https://extension.umn.edu/growing-rhubarb' },
      { label: 'extension.umn.edu', url: 'https://extension.umn.edu/growing-rhubarb' },
    ],
    [
      'keeps a real name and links its homepage',
      {
        id: 's',
        name: 'GROW Edible Plant Database',
        homepage: 'https://discovery.dundee.ac.uk/en/datasets/edible-plant-database/',
      },
      {
        label: 'GROW Edible Plant Database',
        url: 'https://discovery.dundee.ac.uk/en/datasets/edible-plant-database/',
      },
    ],
    [
      'keeps a real name without a link',
      { id: 's', name: 'Seed packet' },
      { label: 'Seed packet' },
    ],
    [
      'drops trailing punctuation from the URL',
      { id: 's', name: 'Review evidence: https://www.x.com/a).' },
      { label: 'x.com', url: 'https://www.x.com/a' },
    ],
    ['falls back to the ID of a source with no name', { id: 'source_7' }, { label: 'source_7' }],
  ])('%s', (_, source, label) => {
    expect(sourceLabel(source)).toEqual(label);
  });

  it('names a cultivar by its denomination and a crop by its preferred common names', () => {
    expect(subjectNames(cultivar, [])).toEqual({ en: 'Touchon', fr: 'Touchon' });
    expect(subjectNames(carrot, names)).toEqual({ en: 'Cultivated carrot', fr: 'Carotte' });
    expect(subjectNames(carrot, [])).toEqual({});
  });

  it('projects exact variety guidance before crop guidance, each with its provenance', () => {
    const items = wateringEvidence(
      [
        records('variety', cultivar, [fact('variety_fact', 'touchon', { steps })]),
        records('crop', carrot, [...names, fact('crop_fact', 'carrot', bilingual)]),
      ],
      '2026.12.1-internal',
    );

    expect(items).toEqual([
      {
        scope: 'variety',
        subjectId: 'touchon',
        subjectNames: { en: 'Touchon', fr: 'Touchon' },
        factId: 'variety_fact',
        predicate: 'watering_guidance',
        steps: [
          {
            role: 'irrigation',
            guidance: 'Keep the seedbed moist until emergence.',
            allOfConditions: [],
            anyOfConditions: [],
            amounts: [],
          },
        ],
        context: { growingSystem: 'outdoor', productionSetting: 'commercial-field' },
        qualifications: [],
        source: {
          label: 'biaugerme.com',
          url: 'https://www.biaugerme.com/carotte',
          locator: 'Ongoing care / Watering',
        },
        reviewStatus: 'accepted',
        release: '2026.12.1-internal',
      },
      {
        scope: 'crop',
        subjectId: 'carrot',
        subjectNames: { en: 'Cultivated carrot', fr: 'Carotte' },
        factId: 'crop_fact',
        predicate: 'watering_guidance',
        steps: [
          {
            role: 'irrigation',
            guidance: { en: 'Keep moisture steady.', fr: 'Gardez une humidité régulière.' },
            stage: { en: 'Summer growth', fr: 'Croissance estivale' },
            observationTrigger: 'Compost can dry quickly',
            allOfConditions: [{ en: 'Summer', fr: 'Été' }],
            anyOfConditions: ['Hot weather'],
            amounts: [{ dimension: 'depth-over-area', unit: 'mm', qualifier: 'stated', value: 25 }],
            amountTiming: { kind: 'per-reported-interval', period: { unit: 'wk', value: 1 } },
            waterAccounting: 'includes-rainfall',
          },
        ],
        setting: { en: 'Outdoor soil culture', fr: 'Culture en pleine terre' },
        context: { growingSystem: 'outdoor', productionSetting: 'commercial-field' },
        qualifications: [{ en: 'No local dose', fr: 'Aucune dose locale' }],
        source: {
          label: 'biaugerme.com',
          url: 'https://www.biaugerme.com/carotte',
          locator: 'Ongoing care / Watering',
        },
        reviewStatus: 'accepted',
        release: '2026.12.1-internal',
      },
    ]);
  });

  it('falls back to crop guidance when the variety has none', () => {
    const items = wateringEvidence(
      [
        records('variety', cultivar, []),
        records('crop', carrot, [fact('crop_fact', 'carrot', bilingual)]),
      ],
      '1',
    );

    expect(items.map(({ scope, factId }) => [scope, factId])).toEqual([['crop', 'crop_fact']]);
  });

  it('falls back to the broader crop above a growing type', () => {
    const items = wateringEvidence(
      [
        records('crop', nantes, []),
        records('broader-crop', carrot, [fact('crop_fact', 'carrot', bilingual)]),
      ],
      '1',
    );

    expect(items.map(({ scope, subjectId }) => [scope, subjectId])).toEqual([
      ['broader-crop', 'carrot'],
    ]);
  });

  it.each<[string, SubjectRecords['entries']]>([
    ['no facts at all', []],
    [
      'only other predicates',
      [{ ...fact('frost', 'carrot', {}), kind: 'plant-fact' }].map((entry) => ({
        ...entry,
        record: { ...entry.record, predicate: 'frost_sensitivity' },
      })),
    ],
    ['only retired guidance', [fact('retired', 'carrot', { steps }, { status: 'retired' })]],
    [
      'only guidance whose content review was rejected',
      [fact('rejected', 'carrot', { steps }, { reviewId: 'rejected_review' })],
    ],
  ])('finds no guidance with %s', (_, entries) => {
    const links = new Map(related).set('rejected_review', {
      id: 'rejected_review',
      status: 'rejected',
    });

    expect(wateringEvidence([records('crop', carrot, entries, links)], '1')).toEqual([]);
  });

  it('keeps guidance without its source or review when the snapshot lacks them', () => {
    const [item] = wateringEvidence(
      [records('crop', carrot, [fact('crop_fact', 'carrot', { steps })], new Map())],
      '1',
    );

    expect(item?.source).toBeUndefined();
    expect(item?.reviewStatus).toBeUndefined();
    expect(item?.context).toEqual({});
    expect(item?.qualifications).toEqual([]);
  });

  it('keeps unpaired text as recorded', () => {
    const [item] = wateringEvidence(
      [
        records('crop', carrot, [
          fact('crop_fact', 'carrot', {
            sourceSetting: 'home garden, Utah, USA',
            qualifications: ['Source publication date unknown'],
            steps: [{ role: 'moisture-target', guidance: 'Keep soil evenly moist.', stage: 'all' }],
          }),
        ]),
      ],
      '1',
    );

    expect(item?.setting).toBe('home garden, Utah, USA');
    expect(item?.qualifications[0]).toBe('Source publication date unknown');
    expect(item?.steps[0]).toMatchObject({ guidance: 'Keep soil evenly moist.', stage: 'all' });
  });

  it('projects frost sensitivity with its provenance, without rejected or superseded reviews', () => {
    const frost = (id: string, value: string, reviewId = 'review') =>
      fact(id, 'carrot', value, { predicate: 'frost_sensitivity', reviewId });
    const links = new Map([
      ...related,
      ['rejected', { id: 'rejected', status: 'rejected' }],
      ['superseded', { id: 'superseded', status: 'superseded' }],
    ]);
    const entries = [
      ...names,
      fact('watering', 'carrot', { steps }),
      frost('frost_a', 'hardy'),
      frost('frost_b', 'sensitive', 'rejected'),
      frost('frost_c', 'sensitive', 'superseded'),
    ];

    const items = evidenceItems(
      [records('crop', carrot, entries, links)],
      '2026.12.1',
      frostPredicates,
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      scope: 'crop',
      subjectId: 'carrot',
      subjectNames: { en: 'Cultivated carrot', fr: 'Carotte' },
      factId: 'frost_a',
      predicate: 'frost_sensitivity',
      frostSensitivity: 'hardy',
      source: { label: 'biaugerme.com', url: 'https://www.biaugerme.com/carotte' },
      reviewStatus: 'accepted',
      release: '2026.12.1',
    });
  });

  it('leaves out a frost fact that another shown frost fact supersedes', () => {
    const frost = (id: string, value: string, extra: object = {}) =>
      fact(id, 'carrot', value, { predicate: 'frost_sensitivity', ...extra });
    const items = evidenceItems(
      [
        records('crop', carrot, [
          frost('frost_a', 'hardy'),
          frost('frost_b', 'sensitive', { supersedesFactIds: ['frost_a'] }),
        ]),
      ],
      '1',
      frostPredicates,
    );

    expect(items.map(({ factId, frostSensitivity }) => [factId, frostSensitivity])).toEqual([
      ['frost_b', 'sensitive'],
    ]);
  });

  it('ignores supersession for watering and harvest facts, as before', () => {
    const watering = wateringEvidence(
      [
        records('crop', carrot, [
          fact('water_a', 'carrot', { steps }),
          fact('water_b', 'carrot', { steps }, { supersedesFactIds: ['water_a'] }),
        ]),
      ],
      '1',
    );
    const harvest = (id: string, timing: object[], extra: object = {}) =>
      fact(
        id,
        'carrot',
        { operation: 'harvest-timing', part: 'root', guidance: 'Harvest.', timing },
        { predicate: 'harvest_guidance', ...extra },
      );
    const timed = [
      {
        role: 'time-to-harvest',
        start: 'sowing',
        end: 'harvest',
        duration: { minimum: 70, unit: 'd' },
      },
    ];
    const sowing = evidenceItems(
      [
        records('crop', carrot, [
          harvest('harvest_a', timed),
          harvest('harvest_b', [], { supersedesFactIds: ['harvest_a'] }),
        ]),
      ],
      '1',
      sowingPredicates,
    );

    expect(watering.map(({ factId }) => factId)).toEqual(['water_a', 'water_b']);
    expect(sowing.map(({ factId }) => factId)).toEqual(['harvest_a']);
    expect(sowing[0]?.harvestTimes).toEqual([{ start: 'sowing', unit: 'd', minimum: 70 }]);
  });

  it('shows context notes for frost and germination facts only', () => {
    const timing = [
      { role: 'time-to-harvest', start: 'sowing', end: 'harvest', duration: { unit: 'd' } },
    ];
    const { sourceSetting } = bilingual;
    const qualifier = { en: 'Usual range', fr: 'Plage habituelle' };
    const firstHarvest = { anchor: 'after_sowing', minimum: 70, maximum: 90, unit: 'd', qualifier };
    const entries = [
      fact('frost', 'carrot', 'hardy', { predicate: 'frost_sensitivity' }),
      fact('germination', 'carrot', {}, { predicate: 'germination_profile' }),
      fact('first_harvest', 'carrot', firstHarvest, { predicate: 'days_to_first_harvest' }),
      fact('harvest', 'carrot', { timing, sourceSetting }, { predicate: 'harvest_guidance' }),
    ];
    const items = evidenceItems([records('crop', carrot, entries)], '1', [
      ...frostPredicates,
      ...sowingPredicates,
    ]);

    expect(items.map((item) => [item.factId, item.qualifications])).toEqual([
      ['first_harvest', [qualifier]],
      ['frost', ['Seed supplier garden guidance']],
      ['germination', ['Seed supplier garden guidance']],
      ['harvest', []],
    ]);
    expect(items[3]).toMatchObject({
      setting: sourceSetting,
      context: { productionSetting: 'commercial-field' },
    });
  });

  it('keeps a fact whose superseding fact is not shown', () => {
    const links = new Map([...related, ['rejected', { id: 'rejected', status: 'rejected' }]]);
    const items = evidenceItems(
      [
        records(
          'crop',
          carrot,
          [
            fact('frost_a', 'carrot', 'hardy', { predicate: 'frost_sensitivity' }),
            fact('frost_b', 'carrot', 'sensitive', {
              predicate: 'frost_sensitivity',
              supersedesFactIds: ['frost_a'],
              reviewId: 'rejected',
            }),
          ],
          links,
        ),
      ],
      '1',
      frostPredicates,
    );

    expect(items.map(({ factId }) => factId)).toEqual(['frost_a']);
  });

  it('leaves out a frost value outside the schema', () => {
    const [item] = evidenceItems(
      [
        records('crop', carrot, [
          fact('frost', 'carrot', 'frozen', { predicate: 'frost_sensitivity' }),
        ]),
      ],
      '1',
      frostPredicates,
    );

    expect(item?.frostSensitivity).toBeUndefined();
  });

  describe('sameEvidencePlanting', () => {
    const crop = (subjectId: string, release = 'r1') =>
      ({ source: 'catalog', subjectId, release, names: { en: subjectId } }) as const;
    const own = (name: string) => ({ source: 'own', name }) as const;

    it.each([
      ['the same crop in new objects', { crop: crop('carrot') }, { crop: crop('carrot') }, true],
      ['another crop', { crop: crop('carrot') }, { crop: crop('beet') }, false],
      [
        'a variety added',
        { crop: crop('carrot') },
        { crop: crop('carrot'), variety: crop('touchon') },
        false,
      ],
      [
        'the same variety',
        { crop: crop('carrot'), variety: crop('touchon') },
        { crop: crop('carrot'), variety: crop('touchon') },
        true,
      ],
      ['another release', { crop: crop('carrot') }, { crop: crop('carrot', 'r2') }, false],
      ['the same own name', { crop: own('Basil') }, { crop: own('Basil') }, true],
      ['an own name and a catalog crop', { crop: own('carrot') }, { crop: crop('carrot') }, false],
      ['no planting on either side', undefined, undefined, true],
      ['no planting on one side', { crop: crop('carrot') }, undefined, false],
    ] as const)('%s: %s', (_, a, b, same) => {
      expect(sameEvidencePlanting(a, b)).toBe(same);
    });
  });
});
