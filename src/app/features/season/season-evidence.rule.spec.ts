import { type EvidenceScope } from '../suggestion';
import { type CatalogRecord, type SubjectRecords } from '../suggestion/catalog-evidence.rule';
import {
  catalogSpacings,
  catalogYields,
  defaultSpacings,
  isSoillessNote,
} from './season-evidence.rule';

const cm = (amount: number) => ({ amount, unit: 'cm' });

const dimensions = (withinRow: object, betweenRows: object) => [
  { role: 'within-row', quantity: withinRow },
  { role: 'between-row', quantity: betweenRows },
];

const fact = (id: string, predicate: string, value: object, fields: object = {}) => ({
  id,
  status: 'active',
  predicate,
  contextId: 'context',
  reviewId: 'accepted',
  evidenceReferenceIds: [],
  value,
  ...fields,
});

const spacing = (id: string, step: object, fields: object = {}) =>
  fact(
    id,
    'establishment_guidance',
    { series: [{ steps: [{ action: 'establish', material: 'seedling', ...step }] }] },
    fields,
  );

const harvest = (id: string, value: object = {}, fields: object = {}) =>
  fact(id, 'yield', { amount: 2, unit: 'kg/m2', areaBasis: 'planted-area', ...value }, fields);

function subject(
  records: CatalogRecord[],
  scope: EvidenceScope = 'crop',
  notes: unknown[] = [],
): SubjectRecords {
  return {
    scope,
    subject: { id: scope },
    entries: records.map((record) => ({ kind: 'plant-fact', record })),
    related: new Map<string, CatalogRecord>(
      [
        { id: 'accepted', status: 'accepted' },
        { id: 'rejected', status: 'rejected' },
        { id: 'context', observation: { qualifications: notes } },
      ].map((record) => [record.id, record]),
    ),
  };
}

describe('catalogSpacings', () => {
  it('lists every level in order, whatever the setting', () => {
    const found = catalogSpacings(
      [
        subject([spacing('v', { dimensions: dimensions(cm(5), cm(30)) })], 'variety'),
        subject([
          spacing('c2', { setting: 'greenhouse', dimensions: dimensions(cm(5), cm(30)) }),
          spacing('c1', { setting: 'outdoor', dimensions: dimensions(cm(5), cm(30)) }),
        ]),
        subject([spacing('b', { dimensions: dimensions(cm(5), cm(30)) })], 'broader-crop'),
      ],
      'r1',
    );

    expect(found.map(({ id, scope, setting }) => [id, scope, setting])).toEqual([
      ['v/0/0', 'variety', undefined],
      ['c1/0/0', 'crop', 'outdoor'],
      ['c2/0/0', 'crop', 'greenhouse'],
      ['b/0/0', 'broader-crop', undefined],
    ]);
  });

  it.each([
    ['cm', { minimum: 5, maximum: 7.5, unit: 'cm' }, 5, 7.5],
    ['metres', { minimum: 1, maximum: 1.5, unit: 'm' }, 100, 150],
    ['inches', { amount: 10, unit: 'in' }, 25.4, 25.4],
    ['feet', { amount: 2, unit: 'ft' }, 60.96, 60.96],
  ])('gives distances in cm from %s', (_, quantity, minimum, maximum) => {
    const [found] = catalogSpacings(
      [subject([spacing('s', { dimensions: dimensions(quantity, cm(30)) })])],
      'r1',
    );
    expect(found?.withinRow.minimum).toBeCloseTo(minimum);
    expect(found?.withinRow.maximum).toBeCloseTo(maximum);
  });

  it.each([
    ['a single distance', { dimensions: [{ role: 'final-spacing', quantity: cm(5) }] }, {}],
    ['only one of the two', { dimensions: [{ role: 'within-row', quantity: cm(5) }] }, {}],
    ['no dimensions', {}, {}],
    ['a distance of 0', { dimensions: dimensions(cm(0), cm(30)) }, {}],
    ['another unit', { dimensions: dimensions({ amount: 2, unit: 'bulb-height' }, cm(30)) }, {}],
    ['a rejected review', { dimensions: dimensions(cm(5), cm(30)) }, { reviewId: 'rejected' }],
    ['an inactive fact', { dimensions: dimensions(cm(5), cm(30)) }, { status: 'withdrawn' }],
  ])('leaves out %s', (_, step, fields) => {
    expect(catalogSpacings([subject([spacing('s', step, fields)])], 'r1')).toEqual([]);
  });
});

it('leaves out superseded spacings and yields', () => {
  const newer = (id: string) => ({ supersedesFactIds: [id] });
  const distances = { dimensions: dimensions(cm(5), cm(30)) };
  const standard = { method: 'sown', withinRow: cm(5), betweenRow: cm(30) };
  const subjects = [
    subject([
      spacing('a-old', distances),
      spacing('a-new', distances, newer('a-old')),
      fact('b-old', 'default_spacing', standard),
      fact('b-new', 'default_spacing', standard, newer('b-old')),
      harvest('c-old'),
      harvest('c-new', {}, newer('c-old')),
      harvest('c-refused', {}, { ...newer('c-new'), reviewId: 'rejected' }),
    ]),
  ];
  const ids = (found: { factId: string }[]) => found.map(({ factId }) => factId);
  expect(ids(catalogSpacings(subjects, 'r1'))).toEqual(['a-new']);
  expect(ids(defaultSpacings(subjects, 'r1'))).toEqual(['b-new']);
  expect(ids(catalogYields(subjects, 'r1'))).toEqual(['c-new']);
});

describe('defaultSpacings', () => {
  const standard = (id: string, value: object = {}, fields: object = {}) =>
    fact(
      id,
      'default_spacing',
      { method: 'sown', withinRow: cm(5), betweenRow: cm(30), ...value },
      fields,
    );

  it('lists every level in order, with method, distances and review', () => {
    const found = defaultSpacings(
      [
        subject([standard('c1'), standard('c2', { method: 'planted' })]),
        subject([standard('b')], 'broader-crop'),
      ],
      'r1',
    );

    expect(found.map(({ factId, scope, method }) => [factId, scope, method])).toEqual([
      ['c1', 'crop', 'sown'],
      ['c2', 'crop', 'planted'],
      ['b', 'broader-crop', 'sown'],
    ]);
    expect(found[0]).toMatchObject({
      withinRow: { minimum: 5, maximum: 5 },
      betweenRows: { minimum: 30, maximum: 30 },
      reviewStatus: 'accepted',
      release: 'r1',
    });
  });

  it.each([
    ['another method', { method: 'layered' }, {}],
    ['a rejected review', {}, { reviewId: 'rejected' }],
    ['an inactive fact', {}, { status: 'withdrawn' }],
  ])('leaves out %s', (_, value, fields) => {
    expect(defaultSpacings([subject([standard('d', value, fields)])], 'r1')).toEqual([]);
  });
});

describe('catalogYields', () => {
  it.each(['total-fresh-before-grading', 'not-stated'])('keeps the mass basis %s', (massBasis) => {
    expect(catalogYields([subject([harvest('y', { massBasis })])], 'r1')[0]?.massBasis).toBe(
      massBasis,
    );
  });

  it('keeps the notes and marks a growth chamber as not usable', () => {
    const chamber = { en: 'Growing system: LED growth chamber', fr: 'Système : chambre' };
    const [found] = catalogYields([subject([harvest('y')], 'crop', [chamber])], 'r1');

    expect(found).toMatchObject({ minimum: 2, maximum: 2, notes: [chamber], usable: false });
  });

  it.each([
    ['another unit', { unit: 't/ha' }],
    ['another area', { areaBasis: 'harvested-area' }],
    ['a yield of 0', { amount: 0 }],
  ])('leaves out %s', (_, value) => {
    expect(catalogYields([subject([harvest('y', value)])], 'r1')).toEqual([]);
  });
});

describe('isSoillessNote', () => {
  // Every "Growing system" wording of the yields of releases 2026.12.22-internal-r11 and r12 that
  // names a growing medium or a protected place. Of these, r12 keeps the purslane, pepper and
  // autumn cabbage ones.
  it.each([
    ['Lettuce, Spinach, Swiss chard', 'LED growth chamber with ebb-and-flow trays and rockwool'],
    ['Loose-leaf lettuce', 'Unheated greenhouse, planted soilless trays'],
    ['Sweet basil', 'glasshouse floating hydroponics, full-strength mineral nutrient solution'],
    ['Garden and Golden garden purslane', 'Greenhouse hydroponic pots'],
  ])('leaves out %s', (_, system) => {
    expect(isSoillessNote(`Growing system: ${system}`)).toBe(true);
  });

  it.each([
    ['Peppers', 'Growing system: unheated polythene tunnel, substrate rings, double rows'],
    ['Leaf parsley', 'Growing system: organic winter tunnel, flat-leaf growing types'],
    ['Carrot', 'Growing system: In-ground market-garden monoculture'],
    [
      'Autumn cabbage',
      'Growing system: Organic outdoor fall crop after hairy vetch, tilled and untilled plots',
    ],
    ['Lettuce in r12', 'Growing system: professional crops'],
    ['Garden purslane in r12', 'Growing system: field trial, one harvest'],
    ['a remark in another note', 'The hydroponic trial of the same paper is not used here.'],
  ])('keeps %s', (_, note) => {
    expect(isSoillessNote(note)).toBe(false);
  });
});
