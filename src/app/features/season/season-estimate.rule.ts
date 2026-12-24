import {
  type CatalogYield,
  type EstimateBasis,
  type ValueRange,
  type YieldMissing,
} from '../crop-project';
import {
  type Estimate,
  type MissingReason,
  type SeasonEntry,
  type SeasonEstimate,
  type SeasonFacts,
  type SeasonRow,
} from '../season-draft';

/*
 * Season estimates (ADR-0025): yield and spacing arithmetic on the one value the gardener
 * enters. Ranges combine by their extremes and nothing is rounded here.
 */

/** The yields to use or choose from: the usable ones of the nearest level that has any. */
export function nearestYields(yields: readonly CatalogYield[]): CatalogYield[] {
  const usable = yields.filter((item) => item.usable);
  return usable.filter(({ scope }) => scope === usable[0]?.scope);
}

/**
 * The spacing and yield a row's estimate uses. A choice the catalog no longer has, after
 * another crop or another release, counts as not chosen.
 */
export function estimateBasis(
  { spacing, yieldId }: Pick<SeasonRow, 'spacing' | 'yieldId'>,
  facts: SeasonFacts,
): EstimateBasis {
  const basis: EstimateBasis = { yield: yieldOf(facts, yieldId) };
  if (facts.status === 'facts') {
    basis.release = facts.release;
  }
  if (spacing?.source === 'own') {
    basis.spacing = { ...spacing };
  } else if (spacing && facts.status === 'facts') {
    const chosen = facts.spacings.find(({ id }) => id === spacing.id);
    if (chosen) {
      basis.spacing = { source: 'catalog', spacing: chosen };
    }
  }
  return basis;
}

function yieldOf(facts: SeasonFacts, yieldId: string | undefined): EstimateBasis['yield'] {
  if (facts.status !== 'facts') {
    return { kind: 'missing', reason: facts.status };
  }
  const choices = nearestYields(facts.yields);
  const used = choices.length === 1 ? choices[0] : choices.find(({ factId }) => factId === yieldId);
  if (used) {
    return { kind: 'used', yield: used };
  }
  if (choices.length) {
    return { kind: 'missing', reason: 'yield-not-chosen' };
  }
  return { kind: 'missing', reason: facts.yields.length ? 'yield-not-used' : 'no-yield' };
}

/** Plants per m² at a spacing. */
export function plantsPerSquareMetre(spacing: NonNullable<EstimateBasis['spacing']>): ValueRange {
  if (spacing.source === 'own') {
    const density = 10_000 / (spacing.withinRow * spacing.betweenRows);
    return { minimum: density, maximum: density };
  }
  const { withinRow, betweenRows } = spacing.spacing;
  return {
    minimum: 10_000 / (withinRow.maximum * betweenRows.maximum),
    maximum: 10_000 / (withinRow.minimum * betweenRows.minimum),
  };
}

const times = (a: ValueRange, b: ValueRange): ValueRange => ({
  minimum: a.minimum * b.minimum,
  maximum: a.maximum * b.maximum,
});

const dividedBy = (a: ValueRange, b: ValueRange): ValueRange => ({
  minimum: a.minimum / b.maximum,
  maximum: a.maximum / b.minimum,
});

const exactly = (value: number): ValueRange => ({ minimum: value, maximum: value });

const estimated = (range: ValueRange): Estimate => ({ kind: 'estimated', ...range });

const missing = (reason: MissingReason): Estimate => ({ kind: 'missing', reason });

/**
 * The value entered and the two estimated from it. A whole-space entry needs `spaceArea`, the
 * area in m² of the row's space on the plan. When both a yield and a spacing are missing, the
 * reason given is the yield's if the gardener cannot choose one.
 */
export function estimateSeason(
  entry: SeasonEntry,
  basis: EstimateBasis,
  spaceArea?: number,
): SeasonEstimate {
  const density = basis.spacing && plantsPerSquareMetre(basis.spacing);
  const used = basis.yield.kind === 'used' ? basis.yield.yield : undefined;
  const yieldReason: YieldMissing | undefined =
    basis.yield.kind === 'missing' ? basis.yield.reason : undefined;
  const noSpacing = missing(
    yieldReason === 'own-crop' || yieldReason === 'no-catalog' ? yieldReason : 'no-spacing-chosen',
  );
  const noYield = missing(yieldReason ?? 'no-yield');
  const neither =
    density || (yieldReason && yieldReason !== 'yield-not-chosen') ? noYield : noSpacing;

  if (entry.kind === 'count') {
    const area = density && dividedBy(exactly(entry.amount), density);
    return {
      count: { kind: 'entered', value: entry.amount },
      area: area ? estimated(area) : noSpacing,
      harvest: area && used ? estimated(times(area, used)) : neither,
    };
  }
  if (entry.kind === 'harvest') {
    const area = used && dividedBy(exactly(entry.kilograms), used);
    return {
      count: area && density ? estimated(times(area, density)) : neither,
      area: area ? estimated(area) : noYield,
      harvest: { kind: 'entered', value: entry.kilograms },
    };
  }
  const squareMetres = entry.kind === 'area' ? entry.squareMetres : spaceArea;
  if (squareMetres === undefined) {
    const offPlan = missing('space-not-on-plan');
    return { count: offPlan, area: offPlan, harvest: offPlan };
  }
  return {
    count: density ? estimated(times(exactly(squareMetres), density)) : noSpacing,
    area: { kind: 'entered', value: squareMetres },
    harvest: used ? estimated(times(exactly(squareMetres), used)) : noYield,
  };
}
