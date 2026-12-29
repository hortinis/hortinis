import {
  type FilledValues,
  type LeftEmpty,
  type PlanningFacts,
  type SeasonRow,
  type SeasonRun,
} from '../season-draft';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { firstSowing, nextDates, sowingsBy, splitDates, weeksApart } from './planning-dates.rule';
import {
  earlierCrop,
  emptySpell,
  type EmptySpell,
  freeArea,
  greenWindows,
  hasRoom,
  hasSun,
  notPlanned,
  onePlant,
  type PlannedSpace,
  plannedSpaces,
  type PlanningInput,
  rowArea,
  rowUses,
  type Sharer,
  shareOf,
  stayDays,
} from './planning-space.rule';
import {
  type FilledValue,
  filledFields,
  filledValues,
  sameValue,
  startingRepeat,
} from './season-draft.rule';

/** A row while it is planned, with what the run fills in and what it leaves empty. */
interface Draft {
  row: SeasonRow;
  facts: PlanningFacts;
  filled: FilledValues;
  left: LeftEmpty;
}

/**
 * Fills in what is empty in a season draft (ADR-0025). The values Hortinis filled in before are
 * worked out again; the gardener's own never change. First come the rows whose space the gardener
 * chose, then those with an amount, then the others, and green manures last.
 */
export function planSeason(input: PlanningInput): SeasonRow[] {
  const { rows, spaces, facts } = input;
  const drafts = rows.map((row): Draft => {
    const draft: Draft = {
      row: withoutFilled(row),
      facts: facts.get(row.id) ?? { status: 'no-catalog' },
      filled: {},
      left: {},
    };
    if (!spaces.some(({ id }) => id === row.spaceId)) {
      delete draft.row.spaceId;
    }
    if (!leaveUnplanned(draft)) {
      planMethod(draft);
      planDates(draft, input);
    }
    planRepeat(draft, row, input);
    return draft;
  });

  const isGreen = ({ facts: known }: Draft) => known.status === 'facts' && !!known.greenManure;
  const hasArea = ({ row, facts: known }: Draft) => rowArea(row, known, 0) !== undefined;

  // A green manure with its own space and dates is settled, so the others are placed around it.
  const settled = drafts.filter(
    (draft) => draft.row.spaceId && (!isGreen(draft) || hasDates(draft)),
  );
  const planned = plannedSpaces(input, settled);
  for (const draft of settled) {
    const own = planned.find(({ space }) => space.id === draft.row.spaceId);
    if (own && !notPlanned(draft.facts)) {
      shareSpace(draft, own);
    }
  }
  const free = drafts.filter(
    (draft) => !settled.includes(draft) && !isGreen(draft) && !notPlanned(draft.facts),
  );
  for (const draft of [...free.filter(hasArea), ...free.filter((draft) => !hasArea(draft))]) {
    chooseSpace(draft, planned);
  }
  shareFreeArea(drafts, planned);
  for (const draft of drafts) {
    if (isGreen(draft) && !settled.includes(draft)) {
      placeGreenManure(draft, planned, input);
    }
  }
  return drafts.map(plannedRow);
}

/** A row with only the gardener's own values and no reasons. Its repeat stays on. */
function withoutFilled(row: SeasonRow): SeasonRow {
  const result = { ...row };
  for (const value of filledValues) {
    if (value !== 'repeat' && row.filled?.[value]) {
      delete result[filledFields[value]];
    }
  }
  delete result.filled;
  delete result.left;
  delete result.reasonsFor;
  return result;
}

function plannedRow({ row, filled, left }: Draft): SeasonRow {
  const result = { ...row };
  const reasons = { ...filled };
  // A repeat needs dates to shift.
  if (!hasDates({ row })) {
    delete result.repeat;
    delete reasons.repeat;
    delete left.repeat;
  }
  return {
    ...result,
    ...(Object.keys(reasons).length ? { filled: reasons } : {}),
    ...(Object.keys(left).length ? { left } : {}),
  };
}

const hasDates = ({ row }: Pick<Draft, 'row'>) => !!row.dates && row.dates !== 'no-date';

/** Leaves the empty values of a crop Hortinis does not plan, with the reason. */
function leaveUnplanned({ row, facts, left }: Draft): boolean {
  const reason = notPlanned(facts);
  if (reason) {
    for (const value of ['space', 'start', 'dates', 'entry'] as const) {
      if (!row[filledFields[value]]) {
        left[value] = reason;
      }
    }
  }
  return !!reason;
}

/** The method of the default spacing at the nearest level; a green manure is sown. */
function planMethod({ row, facts, filled, left }: Draft): void {
  if (row.start || facts.status !== 'facts') {
    return;
  }
  const [stay] = facts.greenManure?.stays ?? [];
  if (stay) {
    row.start = 'sown';
    filled.start = { factId: stay.id };
    return;
  }
  const [usual, ...others] = facts.defaults.filter(
    ({ scope }) => scope === facts.defaults[0]?.scope,
  );
  if (!usual) {
    left.start = 'no-default';
  } else if (others.some(({ method }) => method !== usual.method)) {
    left.start = 'both-methods';
  } else {
    row.start = usual.method;
    filled.start = { factId: usual.factId };
  }
}

/** The dates of a crop. Those of a green manure depend on its space. */
function planDates({ row, facts, filled, left }: Draft, { lastFrost, today }: PlanningInput): void {
  if (row.dates || facts.status !== 'facts') {
    return;
  }
  if (!row.start) {
    left.dates = 'needs-method';
    return;
  }
  if (facts.greenManure) {
    return;
  }
  const next = nextDates(facts.windows[row.start], lastFrost, today);
  if (next) {
    row.dates = next.dates;
    filled.dates = next.reason;
  } else {
    left.dates = 'no-dates';
  }
}

/**
 * The numbers of a repeat the gardener turned on, and its first dates. Dates Hortinis filled in
 * are split between the sowings; typed ones stay. A repeat that does not fit keeps its numbers.
 * A green manure is sown once, so its repeat goes.
 */
function planRepeat(
  { row, facts, filled, left }: Draft,
  saved: SeasonRow,
  { lastFrost }: PlanningInput,
): void {
  if (!row.repeat) {
    return;
  }
  if (facts.status === 'facts' && facts.greenManure) {
    delete row.repeat;
    return;
  }
  const own = !saved.filled?.repeat;
  if (!own) {
    row.repeat = { ...startingRepeat };
    filled.repeat = {};
  }
  if (facts.status !== 'facts' || notPlanned(facts)) {
    return;
  }
  const { picking } = facts.harvest;
  if (!own && !picking) {
    left.repeat = 'no-picking-period';
    return;
  }
  if (!row.start || !row.dates || row.dates === 'no-date') {
    return;
  }
  const next = nextDates(facts.windows[row.start], lastFrost, row.dates.start);
  const season = next && { start: next.dates.start, end: next.openUntil ?? next.dates.end };
  if (own || !picking) {
    if (filled.dates && season) {
      const { start, end } = row.dates;
      const first = firstSowing(row.dates, row.repeat.weeksApart);
      const split = splitDates(season, row.repeat);
      if (!split) {
        left.repeat = 'too-short';
      }
      row.dates = split ?? { start, end: first.end < end ? first.end : end };
    }
    return;
  }
  const weeks = weeksApart(picking);
  const first = filled.dates ? firstSowing(row.dates, weeks) : row.dates;
  // Typed dates outside the catalog's window have no last day to keep to.
  const count =
    season && season.start <= first.end
      ? sowingsBy(first, weeks, season.end)
      : startingRepeat.count;
  if (count < 2) {
    left.repeat = 'too-short';
    return;
  }
  row.repeat = { count, weeksApart: weeks };
  row.dates = first;
  filled.repeat = { factId: picking.id };
}

/** What a crop without a usable amount asks of a space: a share with room for one plant. */
const sharersOf = ({ row, facts }: Draft): Sharer[] =>
  rowUses(row, facts, 0).map((use) => ({ ...use, needs: onePlant(row, facts) }));

/** Shares the space the gardener chose with a row without a usable amount, or says why not. */
function shareSpace(draft: Draft, planned: PlannedSpace): void {
  const { row, facts, left } = draft;
  if (planned.area === undefined) {
    if (!row.entry) {
      left.entry = 'space-not-on-plan';
    }
  } else if (!row.start || !hasDates(draft)) {
    if (!row.entry) {
      left.entry = row.start ? 'needs-dates' : 'needs-method';
    }
  } else if (rowArea(row, facts, planned.area) === undefined) {
    planned.sharers.push(...sharersOf(draft));
  }
}

/** A space that fits, with what Hortinis says about it. */
interface Choice<T> {
  planned: PlannedSpace;
  /** In m²: of the whole space, or for a green manure of its empty area. */
  size: number;
  /** Set for a green manure, which is there to cover the soil: the largest area comes first. */
  largest?: boolean;
  before: NonNullable<FilledValues['space']>['before'];
  fit: T;
}

/**
 * The best of the spaces that fit: without the same family, then after the step before in the
 * rotation, then the smallest, or the largest for a green manure, then the first created.
 */
function best<T>(choices: readonly Choice<T>[]): Choice<T> | undefined {
  const rank = ({ before }: Choice<T>) =>
    before?.kind === 'same-family' ? 2 : before?.kind === 'follows' ? 0 : 1;
  const bySize = (a: Choice<T>, b: Choice<T>) => (a.largest ? b.size - a.size : a.size - b.size);
  return [...choices].sort((a, b) => rank(a) - rank(b) || bySize(a, b))[0];
}

function chooseSpace(draft: Draft, planned: PlannedSpace[]): void {
  const { row, facts, left } = draft;
  const { start, dates } = row;
  if (!start || !dates || dates === 'no-date') {
    left.space = start ? 'needs-dates' : 'needs-method';
  } else {
    const largest = facts.status === 'facts' && !!facts.greenManure;
    const placed = best(
      planned.flatMap((space) => {
        const area = rowArea(row, facts, space.area);
        const uses = area === undefined ? [] : rowUses(row, facts, area);
        const sharers = area === undefined ? sharersOf(draft) : [];
        return hasSun(space.space, facts) && hasRoom(space, uses, sharers)
          ? [
              {
                planned: space,
                size: largest ? freeArea(space, [...uses, ...sharers]) : (space.area ?? 0),
                largest,
                before: earlierCrop(space, row, facts, dates.start),
                fit: { area, uses, sharers },
              },
            ]
          : [];
      }),
    );
    if (placed) {
      const { area, uses, sharers } = placed.fit;
      fillSpace(draft, placed, {
        from: dates.start,
        free: freeArea(placed.planned, [...uses, ...sharers]),
        ...(area === undefined ? {} : { needs: area }),
      });
      placed.planned.uses.push(...uses);
      placed.planned.sharers.push(...sharers);
      return;
    }
    left.space = noSpace(planned);
  }
  if (!row.entry) {
    left.entry = 'needs-space';
  }
}

const noSpace = (planned: readonly PlannedSpace[]) =>
  planned.some(({ area }) => area !== undefined) ? 'none-fits' : 'none-on-plan';

function fillSpace(
  { row, filled }: Draft,
  { planned: { space }, before }: Choice<unknown>,
  reason: Pick<NonNullable<FilledValues['space']>, 'from' | 'free' | 'needs'>,
): void {
  row.spaceId = space.id;
  filled.space = {
    ...reason,
    ...(space.sun ? { sun: space.sun } : {}),
    ...(before ? { before } : {}),
  };
}

/** An area to fill in, rounded down so that the crops never need more than there is. */
const filledArea = (area: number) => Math.floor(area * 100 + 1e-6) / 100;

/** Gives the crops without a usable amount their share, which then counts as taken. */
function shareFreeArea(drafts: readonly Draft[], planned: readonly PlannedSpace[]): void {
  for (const space of planned) {
    const shares = new Map(space.sharers.map(({ id }) => [id, shareOf(space, id)]));
    for (const { row, filled, left } of drafts) {
      const share = shares.get(row.id);
      if (!share || row.entry) {
        continue;
      }
      const squareMetres = filledArea(share.area);
      if (squareMetres) {
        row.entry = { kind: 'area', squareMetres };
        filled.entry = { free: share.free, sharedBy: share.sharedBy };
      } else {
        left.entry = 'no-free-area';
      }
    }
    space.uses.push(
      ...space.sharers.map((use) => ({ ...use, area: filledArea(shares.get(use.id)?.area ?? 0) })),
    );
    space.sharers = [];
  }
}

/**
 * Places a green manure where a space is empty long enough between two crops, for the first of
 * its sowing windows that fits. Without catalog dates only the space and area are filled in.
 */
function placeGreenManure(draft: Draft, planned: PlannedSpace[], input: PlanningInput): void {
  const { row, facts, filled, left } = draft;
  if (hasDates(draft)) {
    chooseSpace(draft, planned);
    shareFreeArea([draft], planned);
    return;
  }
  if (row.dates === 'no-date') {
    leaveGreen(draft, 'needs-dates', planned);
    return;
  }

  const candidates = planned.filter(({ space }) => !row.spaceId || space.id === row.spaceId);
  const onPlan = candidates.some(({ area }) => area !== undefined);
  const choose = (from: LocalDate, lastDay: LocalDate | undefined, days: number) =>
    best(
      candidates.flatMap((space): Choice<EmptySpell>[] => {
        const fit = emptySpell(space, from, lastDay, days, rowArea(row, facts, space.area));
        return fit && (row.spaceId || hasSun(space.space, facts))
          ? [
              {
                planned: space,
                size: fit.free,
                largest: true,
                before: earlierCrop(space, row, facts, fit.dates.start),
                fit,
              },
            ]
          : [];
      }),
    );
  const windows = row.start === 'sown' ? greenWindows(facts, input.today) : [];
  const [found] = windows.flatMap((window) => {
    const choice = choose(window.dates.start, window.dates.end, window.days);
    return choice ? [{ window, choice }] : [];
  });
  let placed = found?.choice;
  if (found) {
    const { dates, next } = found.choice.fit;
    row.dates = dates;
    filled.dates = {
      rule: 'green-manure',
      calendarRuleId: found.window.ruleId,
      ...(dates.start > found.window.dates.start ? { emptyFrom: dates.start } : {}),
      ...(next ? { next } : {}),
    };
  } else if (!windows[0]) {
    left.dates = 'no-dates';
    const { today } = input;
    placed = choose(
      today,
      undefined,
      stayDays(facts, row.start, { start: today, end: today }) ?? 0,
    );
  } else if (onPlan) {
    left.dates = 'no-time';
  } else {
    row.dates = windows[0].dates;
    filled.dates = { rule: 'green-manure', calendarRuleId: windows[0].ruleId };
  }

  if (!placed) {
    leaveGreen(draft, onPlan ? 'none-fits' : 'none-on-plan', planned);
    return;
  }
  const { planned: space, fit } = placed;
  const area = rowArea(row, facts, space.area);
  if (!row.spaceId) {
    fillSpace(draft, placed, {
      from: fit.dates.start,
      free: fit.free,
      ...(area === undefined ? {} : { needs: area }),
    });
  }
  const taken = area ?? filledArea(fit.free);
  if (!row.entry) {
    row.entry = { kind: 'area', squareMetres: taken };
    filled.entry = { free: fit.free, sharedBy: 1 };
  }
  space.uses.push(...rowUses({ ...row, dates: fit.dates }, facts, taken));
}

/** Leaves the space and the area of a green manure empty, with the reason. */
function leaveGreen(
  { row, left }: Draft,
  reason: NonNullable<LeftEmpty['space']>,
  planned: readonly PlannedSpace[],
): void {
  if (!row.spaceId) {
    left.space = reason;
  }
  if (!row.entry) {
    const space = planned.find(({ space: { id } }) => id === row.spaceId);
    left.entry = !space
      ? 'needs-space'
      : space.area === undefined
        ? 'space-not-on-plan'
        : 'needs-dates';
  }
}

/** A value a run changed in a row, as the row holds it. */
export interface RowChange {
  rowId: HortinisUuid;
  value: FilledValue;
  before?: SeasonRow[(typeof filledFields)[FilledValue]];
  after?: SeasonRow[(typeof filledFields)[FilledValue]];
}

/** The values a run filled in, changed or removed, in the order of the rows. */
export function runChanges({ before, after }: Pick<SeasonRun, 'before' | 'after'>): RowChange[] {
  return after.flatMap((row) => {
    const old = before.find(({ id }) => id === row.id);
    return filledValues.flatMap((value) => {
      const change = { before: old?.[filledFields[value]], after: row[filledFields[value]] };
      return sameValue(change.before, change.after) ? [] : [{ rowId: row.id, value, ...change }];
    });
  });
}
