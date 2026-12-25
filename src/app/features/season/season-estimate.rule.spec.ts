import {
  type CatalogSpacing,
  type CatalogYield,
  type DefaultSpacing,
  type EstimateBasis,
} from '../crop-project';
import { type Estimate, type SeasonEntry, type SeasonFacts } from '../season-draft';
import { estimateBasis, estimateSeason } from './season-estimate.rule';

const value = { factId: 'fact', context: {}, subjectId: 'crop', subjectNames: {}, release: 'r1' };

const yieldOf = (factId: string, fields: Partial<CatalogYield> = {}): CatalogYield => ({
  ...value,
  factId,
  scope: 'crop',
  minimum: 5,
  maximum: 8,
  massBasis: 'not-stated',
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

const defaultOf = (
  factId: string,
  method: DefaultSpacing['method'],
  scope: DefaultSpacing['scope'] = 'crop',
): DefaultSpacing => ({
  ...value,
  factId,
  scope,
  method,
  withinRow: { minimum: 20, maximum: 20 },
  betweenRows: { minimum: 50, maximum: 50 },
});

const facts = (yields: CatalogYield[], defaults: DefaultSpacing[] = []): SeasonFacts => ({
  status: 'facts',
  release: 'r1',
  spacings: [rows],
  defaults,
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

  it('estimates with a default spacing', () => {
    const basis: EstimateBasis = {
      spacing: { source: 'default', spacing: defaultOf('d', 'sown') },
      yield: used,
    };
    expect(readAll(kilograms, basis)).toEqual([[12.5, 20], [1.25, 2], 10]);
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
    ['several-yields', none, 'several-yields'],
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
      yield: { kind: 'missing', reason: 'several-yields' },
    };
    expect(readAll(count, noYield)).toEqual([100, [10, 10], 'several-yields']);
    expect(readAll(kilograms, noYield)).toEqual(['several-yields', 'several-yields', 10]);
    expect(readAll(count, { yield: used })).toEqual([100, none, none]);
    expect(readAll(kilograms, { yield: used })).toEqual([none, [1.25, 2], 10]);
  });
});

describe('estimateBasis', () => {
  const yields = {
    variety: yieldOf('v', { scope: 'variety' }),
    crop: yieldOf('c'),
    broader: yieldOf('b', { scope: 'broader-crop' }),
  };
  const unusable = (item: CatalogYield) => ({ ...item, usable: false });

  it.each<[string, CatalogYield[], string]>([
    ['the variety first', [yields.variety, yields.crop, yields.broader], 'v'],
    ['the crop next', [unusable(yields.variety), yields.crop, yields.broader], 'c'],
    ['the broader crop last', [unusable(yields.crop), yields.broader], 'b'],
    ['none of several at one level', [yields.crop, yieldOf('c2')], 'several-yields'],
    [
      'no broader yield in place of several',
      [yields.crop, yieldOf('c2'), yields.broader],
      'several-yields',
    ],
    ['the usable one of two', [unusable(yields.crop), yieldOf('c2')], 'c2'],
    ['no unusable one', [unusable(yields.crop)], 'yield-not-used'],
    ['nothing without one', [], 'no-yield'],
  ])('uses %s', (_, found, expected) => {
    const basis = estimateBasis({ start: 'sown' }, facts(found));
    expect(basis.yield.kind === 'used' ? basis.yield.yield.factId : basis.yield.reason).toBe(
      expected,
    );
    expect(basis.release).toBe('r1');
  });

  describe('spacing', () => {
    const defaults = [
      defaultOf('crop-sown', 'sown'),
      defaultOf('broader-sown', 'sown', 'broader-crop'),
      defaultOf('broader-planted', 'planted', 'broader-crop'),
    ];

    it.each([
      ['sown', 'crop-sown'],
      ['planted', 'broader-planted'],
    ] as const)('takes the nearest default of a %s row', (start, factId) => {
      expect(estimateBasis({ start }, facts([], defaults)).spacing).toMatchObject({
        source: 'default',
        spacing: { factId, method: start },
      });
    });

    it('has none without a default for the method', () => {
      const basis = estimateBasis({ start: 'planted' }, facts([], [defaultOf('d', 'sown')]));
      expect(basis).not.toHaveProperty('spacing');
    });

    it('keeps the gardener’s choice over a default', () => {
      const choose = (id: string) => ({
        start: 'sown' as const,
        spacing: { source: 'catalog' as const, id },
      });
      expect(estimateBasis(choose('rows/0/0'), facts([], defaults)).spacing).toEqual({
        source: 'catalog',
        spacing: rows,
      });
      const spacing = { source: 'own' as const, withinRow: 10, betweenRows: 20 };
      expect(estimateBasis({ start: 'sown', spacing }, facts([], defaults)).spacing).toEqual(
        spacing,
      );
      expect(estimateBasis({ start: 'sown', spacing }, { status: 'own-crop' })).toEqual({
        spacing,
        yield: { kind: 'missing', reason: 'own-crop' },
      });
    });

    it('counts a choice the catalog no longer has as not chosen', () => {
      const gone = {
        start: 'sown' as const,
        spacing: { source: 'catalog' as const, id: 'old/0/0' },
      };
      expect(estimateBasis(gone, facts([]))).not.toHaveProperty('spacing');
      expect(estimateBasis(gone, facts([], defaults)).spacing).toMatchObject({ source: 'default' });
    });
  });
});
