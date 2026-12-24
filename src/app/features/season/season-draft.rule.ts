import { type ProjectGoal, type ProjectWindow } from '../crop-project';
import { checkWindow, isAmount, type WindowProblem } from '../plan/crop-project.rule';
import { type SeasonNeed, type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { addDays } from '../../utils/local-date.rule';

export type SeasonRowProblem =
  WindowProblem | 'amount-invalid' | 'repeat-invalid' | 'spacing-invalid';

const positive = (value: number) => Number.isFinite(value) && value > 0;

const from = (value: number, minimum: number, maximum: number) =>
  Number.isInteger(value) && value >= minimum && value <= maximum;

/** The first thing wrong with a row's values. A value not entered yet is not wrong. */
export function checkRow({
  dates,
  repeat,
  entry,
  spacing,
}: SeasonRow): SeasonRowProblem | undefined {
  const window = dates === 'no-date' ? undefined : dates;
  const problem = checkWindow(window?.start, window?.end);
  if (problem) {
    return problem;
  }
  if (repeat && !(window && from(repeat.count, 2, 12) && from(repeat.weeksApart, 1, 12))) {
    return 'repeat-invalid';
  }
  if (
    (entry?.kind === 'count' && !isAmount(entry.amount)) ||
    (entry?.kind === 'area' && !positive(entry.squareMetres)) ||
    (entry?.kind === 'harvest' && !positive(entry.kilograms))
  ) {
    return 'amount-invalid';
  }
  return spacing?.source === 'own' &&
    !(positive(spacing.withinRow) && positive(spacing.betweenRows))
    ? 'spacing-invalid'
    : undefined;
}

/** The area in m² of a space on the plan, whose sides are whole centimetres. */
export function spaceArea(space: Space | undefined): number | undefined {
  const centimetres = (metres: number) => Math.round(metres * 100);
  return (
    space?.rectangle &&
    (centimetres(space.rectangle.width) * centimetres(space.rectangle.length)) / 10_000
  );
}

/**
 * What a row still needs: a space of the garden, dates or "No date yet", and for a whole
 * space, that the space is on the plan. A row that needs nothing is ready.
 */
export function rowNeeds(row: SeasonRow, spaces: readonly Space[]): SeasonNeed[] {
  const space = spaces.find(({ id }) => id === row.spaceId);
  const needs: SeasonNeed[] = [];
  if (!space) {
    needs.push('space');
  }
  if (!row.dates) {
    needs.push('dates');
  }
  if (space && row.entry?.kind === 'whole-space' && !space.rectangle) {
    needs.push('space-size');
  }
  return needs;
}

/** The window of each project a row gives, one per sowing; `undefined` with no date yet. */
export function projectWindows({ dates, repeat }: SeasonRow): (ProjectWindow | undefined)[] {
  if (!dates || dates === 'no-date') {
    return [undefined];
  }
  return Array.from({ length: repeat?.count ?? 1 }, (_, index) => {
    const days = index * 7 * (repeat?.weeksApart ?? 0);
    return { start: addDays(dates.start, days), end: addDays(dates.end, days) };
  });
}

/** What a row's projects are planned by: a number, or a goal once a whole space has its area. */
export function projectPlan(
  { entry }: SeasonRow,
  space: Space | undefined,
): { amount?: number; goal?: ProjectGoal } {
  if (!entry) {
    return {};
  }
  if (entry.kind === 'count') {
    return { amount: entry.amount };
  }
  if (entry.kind !== 'whole-space') {
    return { goal: { ...entry } };
  }
  const squareMetres = spaceArea(space);
  return squareMetres === undefined ? {} : { goal: { kind: 'area', squareMetres } };
}
