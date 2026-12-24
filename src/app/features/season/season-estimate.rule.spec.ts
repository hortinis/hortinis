import { type CatalogSpacing, type CatalogYield, type EstimateBasis } from '../crop-project';
import { type Estimate, type SeasonEntry, type SeasonFacts } from '../season-draft';
import { estimateBasis, estimateSeason, nearestYields } from './season-estimate.rule';

const value = { factId: 'fact', context: {}, subjectId: 'crop', subjectNames: {}, release: 'r1' };

const yieldOf = (factId: string, fields: Partial<CatalogYield> = {}): CatalogYield => ({
  ...value,
  factId,
  scope: 'crop',
  minimum: 5,
  maximum: 8,
  places: [],
  notes: [],
  usable: true,
  ...fields,
});

const rows: CatalogSpacing = {
  ...value,
  id: 'rows/0/0',
  scope: 'crop',
  withinRow: { minimum: 5, maximum: 7.5 },
  betweenRows: { minimum: 15, maximum: 30 },
  action: 'direct-sow',
  material: 'seed',
  applicability: [],
  conditions: [],
  qualifications: [],
};

const facts = (yields: CatalogYield[], spacings: CatalogSpacing[] = [rows]): SeasonFacts => ({
  status: 'facts',
  release: 'r1',
  spacings,
  yields,
});

const used: EstimateBasis['yield'] = { kind: 'used', yield: yieldOf('carrot') };
const catalog: EstimateBasis = { spacing: { source: 'catalog', spacing: rows }, yield: used };
const own: EstimateBasis = {
  spacing: { source: 'own', withinRow: 25, betweenRows: 40 },
  yield: used,
};

/** `[minimum, maximum]` of an estimate, the value entered or the missing reason. */
const read = (estimate: Estimate) =>
  estimate.kind === 'estimated'
    ? [estimate.minimum, estimate.maximum].map((number) => Number(number.toFixed(3)))
    : estimate.kind === 'entered'
      ? estimate.value
      : estimate.reason;

const readAll = (entry: SeasonEntry, basis: EstimateBasis, spaceArea?: number) => {
  const { count, area, harvest } = estimateSeason(entry, basis, spaceArea);
  return [read(count), read(area), read(harvest)];
};

const kilograms: SeasonEntry = { kind: 'harvest', kilograms: 10 };
const squareMetres: SeasonEntry = { kind: 'area', squareMetres: 2 };
const count: SeasonEntry = { kind: 'count', amount: 100 };

describe('estimateSeason', () => {
  it.each<[string, SeasonEntry, EstimateBasis, unknown[]]>([
    ['a harvest', kilograms, catalog, [[55.556, 266.667], [1.25, 2], 10]],
    ['an area', squareMetres, catalog, [[88.889, 266.667], 2, [10, 16]]],
    ['a number', count, catalog, [100, [0.75, 2.25], [3.75, 18]]],
    ['a harvest with an own spacing', kilograms, own, [[12.5, 20], [1.25, 2], 10]],
    ['an area with an own spacing', squareMetres, own, [[20, 20], 2, [10, 16]]],
    ['a number with an own spacing', count, own, [100, [10, 10], [50, 80]]],
  ])('estimates from %s', (_, entry, basis, expected) => {
    expect(readAll(entry, basis)).toEqual(expected);
  });

  it('estimates from the whole space once it is on the plan', () => {
    expect(readAll({ kind: 'whole-space' }, own, 7.2)).toEqual([[72, 72], 7.2, [36, 57.6]]);
    expect(readAll({ kind: 'whole-space' }, own)).toEqual([
      'space-not-on-plan',
      'space-not-on-plan',
      'space-not-on-plan',
    ]);
  });

  const none = 'no-spacing-chosen';
  it.each([
    ['no-yield', none, 'no-yield'],
    ['yield-not-used', none, 'yield-not-used'],
    ['yield-not-chosen', none, none],
    ['own-crop', 'own-crop', 'own-crop'],
    ['no-catalog', 'no-catalog', 'no-catalog'],
  ] as const)('says why with %s and no spacing', (reason, spacing, both) => {
    const basis: EstimateBasis = { yield: { kind: 'missing', reason } };
    expect(readAll(count, basis)).toEqual([100, spacing, both]);
    expect(readAll(squareMetres, basis)).toEqual([spacing, 2, reason]);
    expect(readAll(kilograms, basis)).toEqual([both, reason, 10]);
  });

  it('gives the yield reason once a spacing is chosen, and the other way round', () => {
    const noYield: EstimateBasis = {
      ...own,
      yield: { kind: 'missing', reason: 'yield-not-chosen' },
    };
    expect(readAll(count, noYield)).toEqual([100, [10, 10], 'yield-not-chosen']);
    expect(readAll(kilograms, noYield)).toEqual(['yield-not-chosen', 'yield-not-chosen', 10]);
    expect(readAll(count, { yield: used })).toEqual([100, none, none]);
    expect(readAll(kilograms, { yield: used })).toEqual([none, [1.25, 2], 10]);
  });
});

describe('estimateBasis', () => {
  const ids = (yields: CatalogYield[]) => nearestYields(yields).map(({ factId }) => factId);

  it('uses the nearest level with a usable yield', () => {
    const variety = yieldOf('v', { scope: 'variety' });
    const crop = yieldOf('c');
    const broader = yieldOf('b', { scope: 'broader-crop' });
    expect(ids([variety, crop, broader])).toEqual(['v']);
    expect(ids([{ ...variety, usable: false }, crop, broader])).toEqual(['c']);
    expect(ids([{ ...crop, usable: false }, broader])).toEqual(['b']);
    expect(ids([crop, yieldOf('c2'), broader])).toEqual(['c', 'c2']);
  });

  it.each<[string, CatalogYield[], string | undefined, unknown]>([
    ['one', [yieldOf('a')], undefined, 'a'],
    ['two, none chosen', [yieldOf('a'), yieldOf('b')], undefined, 'yield-not-chosen'],
    ['two, one chosen', [yieldOf('a'), yieldOf('b')], 'b', 'b'],
    ['a choice no longer there', [yieldOf('a'), yieldOf('b')], 'old', 'yield-not-chosen'],
    ['only an unusable one', [yieldOf('a', { usable: false })], undefined, 'yield-not-used'],
    ['none', [], undefined, 'no-yield'],
  ])('reads the yield with %s', (_, yields, yieldId, expected) => {
    const basis = estimateBasis(yieldId === undefined ? {} : { yieldId }, facts(yields));
    expect(basis.yield.kind === 'used' ? basis.yield.yield.factId : basis.yield.reason).toBe(
      expected,
    );
    expect(basis.release).toBe('r1');
  });

  it('reads a catalog spacing by its ID and keeps the gardener’s own', () => {
    const choose = (id: string) => ({ spacing: { source: 'catalog' as const, id } });
    expect(estimateBasis(choose('rows/0/0'), facts([])).spacing).toEqual({
      source: 'catalog',
      spacing: rows,
    });
    expect(estimateBasis(choose('old/0/0'), facts([]))).not.toHaveProperty('spacing');
    const spacing = { source: 'own' as const, withinRow: 10, betweenRows: 20 };
    expect(estimateBasis({ spacing }, { status: 'own-crop' })).toEqual({
      spacing,
      yield: { kind: 'missing', reason: 'own-crop' },
    });
  });
});
