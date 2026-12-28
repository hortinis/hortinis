import { type ProjectGoal, type ProjectWindow } from '../crop-project';
import { checkWindow, isAmount, type WindowProblem } from '../plan/crop-project.rule';
import {
  type FilledValues,
  type SeasonNeed,
  type SeasonRow,
  type SeasonRun,
} from '../season-draft';
import { type PlantName } from '../planting';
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
 * What a row still needs: a space of the garden, Sow or Plant, dates or "No date yet", and for a
 * whole space, that the space is on the plan. A row that needs nothing is ready.
 */
export function rowNeeds(row: SeasonRow, spaces: readonly Space[]): SeasonNeed[] {
  const space = spaces.find(({ id }) => id === row.spaceId);
  const needs: SeasonNeed[] = [];
  if (!space) {
    needs.push('space');
  }
  if (!row.start) {
    needs.push('start');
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

/** The values Hortinis can fill in, with the row field that holds each. */
export const filledFields = {
  space: 'spaceId',
  start: 'start',
  dates: 'dates',
  repeat: 'repeat',
  entry: 'entry',
} as const satisfies Record<keyof FilledValues, keyof SeasonRow>;

export type FilledValue = keyof FilledValues;

export const filledValues = Object.keys(filledFields) as FilledValue[];

/** The numbers a repeat starts with when it is turned on. */
export const startingRepeat = { count: 2, weeksApart: 2 };

const ordered = (item: unknown) =>
  JSON.stringify(item, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  );

/** Whether two values are the same, whatever the order of their keys. */
export function sameValue(a: unknown, b: unknown): boolean {
  return ordered(a) === ordered(b);
}

/** `row` with the reasons `from` has for one value. */
function withReasons(row: SeasonRow, from: SeasonRow, value: FilledValue): SeasonRow {
  const result = { ...row };
  for (const kind of ['filled', 'left'] as const) {
    const reasons: Record<string, unknown> = { ...result[kind] };
    delete reasons[value];
    const reason = from[kind]?.[value];
    if (reason !== undefined) {
      reasons[value] = reason;
    }
    delete result[kind];
    if (Object.keys(reasons).length) {
      Object.assign(result, { [kind]: reasons });
    }
  }
  return result;
}

/** `row` with one value of `from` and its reasons. */
function withValue(row: SeasonRow, from: SeasonRow, value: FilledValue): SeasonRow {
  const field = filledFields[value];
  const result = { ...row };
  delete result[field];
  if (from[field] !== undefined) {
    Object.assign(result, { [field]: from[field] });
  }
  return withReasons(result, from, value);
}

const withoutValue = (row: SeasonRow, value: FilledValue) =>
  withValue(row, { id: row.id, crop: row.crop }, value);

/** A repeat needs dates to shift, so it goes with them. */
const withoutLoneRepeat = (row: SeasonRow) =>
  row.dates && row.dates !== 'no-date' ? row : withoutValue(row, 'repeat');

type Crop = Pick<SeasonRow, 'crop' | 'variety'>;

/** What a plant name names, whatever the catalog release it was chosen from. */
const named = (name: PlantName | undefined) =>
  name && (name.source === 'own' ? { own: name.name } : { subjectId: name.subjectId });

const sameCrop = (a: Crop, b: Crop) =>
  sameValue(named(a.crop), named(b.crop)) && sameValue(named(a.variety), named(b.variety));

/** The crop and variety the reasons of a row were worked out for. */
const reasonedCrop = (row: SeasonRow): Crop => row.reasonsFor ?? row;

/** Whether a run gave a row reasons. A repeat just turned on has none yet. */
const hasReasons = ({ filled, left }: SeasonRow) =>
  Object.keys(left ?? {}).length > 0 ||
  Object.keys(filled ?? {}).some((value) => value !== 'repeat') ||
  filled?.repeat?.factId !== undefined;

/** `row` saying which crop its reasons are for, when that is another one than its own. */
function withReasonedCrop(row: SeasonRow, { crop, variety }: Crop): SeasonRow {
  const result = { ...row };
  delete result.reasonsFor;
  if (hasReasons(row) && !sameCrop(row, { crop, variety })) {
    result.reasonsFor = { crop, ...(variety ? { variety } : {}) };
  }
  return result;
}

/**
 * A row the gardener edited, with the reasons `saved` has for each value that is still the same:
 * a value they changed is theirs. The form saves half-typed names, so the reasons stay with the
 * crop they are for and hold again once it is back. A repeat just turned on holds the starting
 * numbers, which Hortinis may replace.
 */
export function keepReasons(row: SeasonRow, saved: SeasonRow): SeasonRow {
  const kept = withReasonedCrop(
    filledValues
      .filter((value) => sameValue(row[filledFields[value]], saved[filledFields[value]]))
      .reduce((result, value) => withReasons(result, saved, value), row),
    reasonedCrop(saved),
  );
  return !saved.repeat && sameValue(row.repeat, startingRepeat)
    ? { ...kept, filled: { ...kept.filled, repeat: {} } }
    : kept;
}

/**
 * The rows of a draft with its last run undone value by value: each goes back to what it was
 * before, unless the gardener changed it since, which drops its reason. Rows that joined the
 * draft since stay as they are. The reasons left all come from before the run, so from one crop.
 */
export function undoneRows(
  rows: readonly SeasonRow[],
  { before, after }: Pick<SeasonRun, 'before' | 'after'>,
): SeasonRow[] {
  return rows.map((row) => {
    const old = before.find(({ id }) => id === row.id);
    const filled = after.find(({ id }) => id === row.id);
    if (!old || !filled) {
      return row;
    }
    const undone = filledValues
      .filter(
        (value) =>
          sameValue(row[filledFields[value]], filled[filledFields[value]]) &&
          sameValue(row.filled?.[value], filled.filled?.[value]),
      )
      .reduce((result, value) => withValue(result, old, value), row);
    return withReasonedCrop(withoutLoneRepeat(undone), reasonedCrop(old));
  });
}

/**
 * The rows without any value Hortinis filled in, nor its reasons for the empty ones. A repeat the
 * gardener turned on stays on with the starting numbers, unless its dates go.
 */
export function unfilledRows(rows: readonly SeasonRow[]): SeasonRow[] {
  return rows.map((row) => {
    const result = {
      ...filledValues.filter((value) => row.filled?.[value]).reduce(withoutValue, row),
    };
    delete result.left;
    delete result.reasonsFor;
    if (row.filled?.repeat) {
      result.repeat = { ...startingRepeat };
      result.filled = { repeat: {} };
    }
    return withoutLoneRepeat(result);
  });
}
