import { type ProjectWindow } from '../crop-project';
import { type LastFrost } from '../garden';
import { nextOccurrence } from '../plan/catalog-windows.rule';
import { type PlantName } from '../planting';
import {
  type CalendarTiming,
  type FilledValues,
  type FrostTiming,
  type GreenManureStay,
  type LeftEmpty,
  type PlanningFacts,
  type PlanningTime,
  type PlanningWindow,
  type PlanningWindows,
  type SeasonRow,
} from '../season-draft';
import { sameEvidencePlanting } from '../suggestion/catalog-evidence.rule';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { lastDigInDay } from './planning-dates.rule';
import {
  greenManureStay,
  type PlannedSpace,
  plannedSpaces,
  type PlanningInput,
} from './planning-space.rule';
import { type FilledValue, filledFields, filledValues } from './season-draft.rule';
import { monthsBetween } from './season-review.rule';

/*
 * What the season screens show of the reasons a run left in a row (ADR-0025): which still hold,
 * and the dates and crops they rest on, worked out from the facts read live.
 */

/** The facts read for a row; `undefined` while they are read for the crop it has now. */
export function factsFor(
  row: SeasonRow,
  input: PlanningInput | undefined,
): PlanningFacts | undefined {
  const read = input?.rows.find(({ id }) => id === row.id);
  return read && sameEvidencePlanting(read, row) ? input?.facts.get(row.id) : undefined;
}

/** Whether a run gave the row values or reasons. A repeat just turned on is no run. */
export function wasFilled({ filled, left }: SeasonRow): boolean {
  return (
    Object.keys(left ?? {}).length > 0 ||
    Object.entries(filled ?? {}).some(([value, reason]) => value !== 'repeat' || !!reason.factId)
  );
}

/** The values of a row Hortinis filled in, but for the numbers a repeat starts with. */
export function filledIn({ filled }: SeasonRow): FilledValue[] {
  return filledValues.filter((value) =>
    value === 'repeat' ? !!filled?.repeat?.factId : !!filled?.[value],
  );
}

/**
 * Whether the reason of a filled value still holds: the row may have another crop since, or the
 * installed catalog may no longer have the fact or rule it names.
 */
export type ReasonState = 'holds' | 'other-crop' | 'source-gone';

export function reasonState(
  { start, filled, reasonsFor }: SeasonRow,
  value: FilledValue,
  facts: PlanningFacts | undefined,
): ReasonState {
  // A repeat marked without a fact always means the numbers it starts with.
  if (reasonsFor && !(value === 'repeat' && !filled?.repeat?.factId)) {
    return 'other-crop';
  }
  if (!facts) {
    return 'holds';
  }
  const known = facts.status === 'facts' ? facts : undefined;
  const windows = start && known?.windows[start];
  const has = (id: string | undefined, items: readonly { id: string }[] | undefined) =>
    !id || !!items?.some((item) => item.id === id);
  const holds = {
    space: () => !!known,
    start: () =>
      has(filled?.start?.factId, [
        ...(known?.defaults ?? []).map(({ factId }) => ({ id: factId })),
        ...(known?.greenManure?.stays ?? []),
      ]),
    dates: () =>
      has(filled?.dates?.calendarRuleId, windows?.calendar) &&
      has(filled?.dates?.frostRuleId, windows?.frost),
    repeat: () => has(filled?.repeat?.factId, known?.harvest.picking && [known.harvest.picking]),
    entry: () => true,
  }[value];
  return holds() ? 'holds' : 'source-gone';
}

/**
 * Why a value is still empty. A reason of the last run goes when the crop changed, or when what
 * it waited for was entered since, such as a space the gardener chose.
 */
export function leftReason<V extends keyof LeftEmpty>(
  row: SeasonRow,
  value: V,
): LeftEmpty[V] | undefined {
  const reason = row.left?.[value];
  const field = row[filledFields[value]];
  if (!reason || row.reasonsFor || (field !== undefined && value !== 'repeat')) {
    return undefined;
  }
  const done =
    (reason === 'needs-method' && row.start) ||
    (reason === 'needs-dates' && row.dates && row.dates !== 'no-date') ||
    (reason === 'needs-space' && row.spaceId) ||
    (value === 'repeat' && !field);
  return done ? undefined : reason;
}

/** One line of the small calendar that explains filled dates. */
export interface DateBar {
  window: ProjectWindow;
  /** Counted from a frost day that means "from that day on". */
  open?: true;
}

/** The windows filled dates come from, on the months they cover. */
export interface DateBars {
  /** The first day of each month shown. */
  months: LocalDate[];
  frost?: DateBar & { rule: PlanningWindow<FrostTiming> };
  calendar?: DateBar & { rule: PlanningWindow<CalendarTiming> };
  /** The days used: those of the dates, or of all the sowings they are split between. */
  used: ProjectWindow;
  /** The calendar windows of the same use that were not used. */
  others: ProjectWindow[];
}

const later = (a: LocalDate, b: LocalDate) => (a > b ? a : b);
const earlier = (a: LocalDate, b: LocalDate) => (a < b ? a : b);
const inYear = (day: LocalDate, years: number) =>
  `${Number(day.slice(0, 4)) + years}-01-01` as LocalDate;

/** The occurrence of a calendar window the dates are in, or else the last one before them. */
function occurrence(timing: CalendarTiming, dates: ProjectWindow): ProjectWindow {
  const next = nextOccurrence(timing, dates.start);
  return next.start <= dates.end ? next : nextOccurrence(timing, addDays(dates.start, -365));
}

/** A window counted from the last frost, in the spring closest before the end of the dates. */
function frostBar(
  { startOffsetDays, endOffsetDays }: FrostTiming,
  lastFrost: Extract<LastFrost, { kind: 'date' }>,
  dates: ProjectWindow,
): ProjectWindow | undefined {
  return [-1, 0, 1]
    .map((years) => {
      const { start } = nextOccurrence(
        { start: lastFrost, end: lastFrost },
        inYear(dates.start, years),
      );
      return { start: addDays(start, startOffsetDays), end: addDays(start, endOffsetDays) };
    })
    .filter(({ start }) => start <= dates.end)
    .at(-1);
}

/**
 * The windows behind filled dates; `undefined` when their rules are not in the catalog. With
 * `split`, the dates are only the first of several sowings the days are split between.
 */
export function dateBars(
  { rule, calendarRuleId, frostRuleId, lastFrost }: NonNullable<FilledValues['dates']>,
  dates: ProjectWindow,
  windows: PlanningWindows,
  split = false,
): DateBars | undefined {
  const calendarRule = windows.calendar.find(({ id }) => id === calendarRuleId);
  const frostRule =
    lastFrost?.kind === 'date' && rule !== 'calendar'
      ? windows.frost.find(({ id }) => id === frostRuleId)
      : undefined;
  if ((calendarRuleId && !calendarRule) || (rule !== 'calendar' && frostRuleId && !frostRule)) {
    return undefined;
  }
  const calendar = calendarRule && occurrence(calendarRule.timing, dates);
  const counted =
    frostRule && lastFrost?.kind === 'date'
      ? frostBar(frostRule.timing, lastFrost, dates)
      : undefined;
  const open = !!counted && counted.start === counted.end;
  const all = [calendar, counted, dates].filter((window) => !!window);
  const last = all.map(({ end }) => end).reduce(later);
  // The end of an open window is not known: it runs to the end of the months shown.
  const frost = counted && {
    window: open ? { start: counted.start, end: monthEnd(later(last, counted.start)) } : counted,
    ...(open ? { open: true as const } : {}),
  };
  const ends =
    rule === 'shared' && calendar && counted
      ? open
        ? calendar.end
        : earlier(calendar.end, counted.end)
      : rule === 'later' && calendar && counted && counted.start > calendar.start
        ? counted.end
        : (calendar ?? counted)?.end;
  const first = all.map(({ start }) => start).reduce(earlier);
  return {
    months: monthsBetween(first, last),
    ...(frost && frostRule ? { frost: { ...frost, rule: frostRule } } : {}),
    ...(calendar && calendarRule ? { calendar: { window: calendar, rule: calendarRule } } : {}),
    used: { start: dates.start, end: split && ends ? later(ends, dates.end) : dates.end },
    others: frostRule
      ? windows.calendar
          .filter(({ id }) => calendarRuleId && id !== calendarRuleId)
          .map(({ timing }) => nextOccurrence(timing, inYear(dates.start, 0)))
      : [],
  };
}

function monthEnd(day: LocalDate): LocalDate {
  const next = addDays(`${day.slice(0, 7)}-01` as LocalDate, 31);
  return addDays(`${next.slice(0, 7)}-01` as LocalDate, -1);
}

/** What comes before and after a green manure in its space, and when to dig it in. */
export interface GreenGap {
  /** Missing when nothing recorded there ends before it. */
  before?: { crop: PlantName; until: LocalDate };
  stay?: GreenManureStay;
  /** The last day to dig it in; missing without sowing dates. */
  digIn?: LocalDate;
  wait?: PlanningTime;
  next?: { crop: PlantName; from: LocalDate };
}

/** The space of a row as a run sees it, without the row itself. */
export function spaceOf(row: SeasonRow, input: PlanningInput): PlannedSpace | undefined {
  const others = input.rows
    .filter(({ id }) => id !== row.id)
    .map((other) => ({
      row: other,
      facts: input.facts.get(other.id) ?? { status: 'no-catalog' as const },
    }));
  return plannedSpaces(input, others).find(({ space }) => space.id === row.spaceId);
}

export function greenGap(
  row: SeasonRow,
  input: PlanningInput,
  facts: PlanningFacts,
): GreenGap | undefined {
  const planned = spaceOf(row, input);
  if (!planned || facts.status !== 'facts' || !facts.greenManure) {
    return undefined;
  }
  const dates = row.dates && row.dates !== 'no-date' ? row.dates : undefined;
  const from = dates?.start ?? row.filled?.space?.from;
  const reason = row.reasonsFor ? undefined : row.filled?.dates;
  const uses = planned.uses.filter(({ area }) => area > 0);
  const before = uses
    .filter(({ until }) => !!until && !!from && until < from)
    .sort((a, b) => ((a.until ?? '') < (b.until ?? '') ? 1 : -1))[0];
  // The run kept the crop that needs the space next; for typed dates it is the next to arrive.
  const next = reason
    ? reason.next
    : uses.filter((use) => !!from && use.from > from).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  const stay = dates ? greenManureStay(facts, dates) : facts.greenManure.stays[0];
  const { wait } = facts.greenManure;
  return {
    ...(before?.until ? { before: { crop: before.crop, until: before.until } } : {}),
    ...(stay ? { stay } : {}),
    ...(stay && dates ? { digIn: lastDigInDay(dates, stay) } : {}),
    ...(wait ? { wait } : {}),
    ...(next ? { next: { crop: next.crop, from: next.from } } : {}),
  };
}
