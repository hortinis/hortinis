import { type ProjectWindow } from '../crop-project';
import { type LastFrost } from '../garden';
import { nextOccurrence } from '../plan/catalog-windows.rule';
import {
  type FilledValues,
  type GreenManureStay,
  type PlanningFacts,
  type PlanningTime,
  type PlanningWindows,
  type SeasonRow,
} from '../season-draft';
import { type MonthDay } from '../suggestion';
import { addDays, type LocalDate } from '../../utils/local-date.rule';

/*
 * The dates automatic planning fills in (ADR-0025): the days the window counted from the last
 * spring frost and the catalog calendar share. How they combine is Hortinis's own rule.
 */

export interface PlannedDates {
  dates: ProjectWindow;
  reason: NonNullable<FilledValues['dates']>;
  /** For a single day that means "from that day on": the last day it can still be used. */
  openUntil?: LocalDate;
}

/**
 * The days after the last frost that a window without an end stays open: the longest any window
 * counted from the last spring frost runs in release 2026.12.22-internal-r13.
 */
const openDays = 84;

const yearOf = (day: LocalDate) => Number(day.slice(0, 4));
const firstOf = (year: number) => `${String(year).padStart(4, '0')}-01-01` as LocalDate;
const later = (a: LocalDate, b: LocalDate) => (a > b ? a : b);
const earlier = (a: LocalDate, b: LocalDate) => (a < b ? a : b);
const byStart = (a: PlannedDates, b: PlannedDates) => (a.dates.start < b.dates.start ? -1 : 1);

function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/** The next time a day of the year comes, `from` included. */
const nextDay = (day: MonthDay, from: LocalDate) => nextOccurrence({ start: day, end: day }, from);

/**
 * The dates of one year. With a frost date, those of its spring: the days shared with a calendar
 * window, or the later of the two when none is shared. Without one, every calendar window that
 * ends that year.
 */
function datesIn(
  year: number,
  { frost, calendar }: PlanningWindows,
  lastFrost: LastFrost | undefined,
): PlannedDates[] {
  const [firstFrost] = frost;
  const known = lastFrost ? { lastFrost } : {};
  if (!firstFrost || lastFrost?.kind !== 'date') {
    return calendar.map(({ id, timing }) => ({
      dates: nextOccurrence(timing, firstOf(year)),
      reason: {
        rule: 'calendar',
        calendarRuleId: id,
        ...(firstFrost ? { frostRuleId: firstFrost.id } : {}),
        ...known,
      },
    }));
  }

  const { start: frostDay } = nextDay(lastFrost, firstOf(year));
  // A window of a single day means "from that day on", so it has no end.
  const counted = frost.map(({ id, timing: { startOffsetDays, endOffsetDays } }) => ({
    id,
    start: addDays(frostDay, startOffsetDays),
    ...(startOffsetDays === endOffsetDays ? {} : { end: addDays(frostDay, endOffsetDays) }),
  }));
  // A calendar window over the year end belongs to both years.
  const windows = calendar
    .flatMap(({ id, timing }) =>
      [year, year + 1].map((ending) => ({ id, ...nextOccurrence(timing, firstOf(ending)) })),
    )
    .filter(({ start }) => yearOf(start) <= year)
    .sort((a, b) => (a.start < b.start ? -1 : 1));

  const shared = counted.flatMap((from) =>
    windows
      .map((window) => ({
        dates: {
          start: later(from.start, window.start),
          end: from.end ? earlier(from.end, window.end) : window.end,
        },
        reason: {
          rule: 'shared' as const,
          frostRuleId: from.id,
          calendarRuleId: window.id,
          ...known,
        },
      }))
      .filter(({ dates }) => dates.start <= dates.end),
  );
  const [from] = counted;
  if (shared.length || !from) {
    return shared;
  }
  const alone = {
    dates: { start: from.start, end: from.end ?? from.start },
    ...(from.end ? {} : { openUntil: later(from.start, addDays(frostDay, openDays)) }),
  };
  if (!windows.length) {
    return [{ ...alone, reason: { rule: 'frost', frostRuleId: from.id, ...known } }];
  }
  const after = windows.find(({ start }) => start > from.start);
  const calendarRuleId = (after ?? windows.at(-1))?.id;
  return [
    {
      ...(after ? { dates: { start: after.start, end: after.end } } : alone),
      reason: {
        rule: 'later',
        frostRuleId: from.id,
        ...(calendarRuleId ? { calendarRuleId } : {}),
        ...known,
      },
    },
  ];
}

/** The dates for the next time they come round, never before `today`. */
export function nextDates(
  windows: PlanningWindows,
  lastFrost: LastFrost | undefined,
  today: LocalDate,
): PlannedDates | undefined {
  const next = [-1, 0, 1, 2]
    .flatMap((years) => datesIn(yearOf(today) + years, windows, lastFrost))
    .filter(({ dates, openUntil }) => (openUntil ?? dates.end) >= today)
    .sort(byStart)[0];
  return (
    next && {
      ...next,
      dates: { start: later(next.dates.start, today), end: later(next.dates.end, today) },
    }
  );
}

/** When to sow seedlings indoors, from today on, with the whole window and where it comes from. */
export interface IndoorSowing extends Omit<PlannedDates, 'openUntil'> {
  due: LocalDate;
  until: LocalDate;
}

/**
 * When to sow a planted crop's seedlings indoors: the last indoor window that opens by its first
 * planting day, or the next one while it has no dates. `over` once it has passed; `undefined`
 * when the catalog has no indoor dates. The caller checks that the gardener grows their own.
 */
export function indoorWindow(
  { start, dates }: Pick<SeasonRow, 'start' | 'dates'>,
  facts: PlanningFacts,
  lastFrost: LastFrost | undefined,
  today: LocalDate,
): IndoorSowing | 'over' | undefined {
  if (start !== 'planted' || facts.status !== 'facts') {
    return undefined;
  }
  const { indoors } = facts.windows;
  if (!dates || dates === 'no-date') {
    const next = nextDates(indoors, lastFrost, today);
    return (
      next && {
        due: next.dates.start,
        until: next.dates.end,
        dates: next.dates,
        reason: next.reason,
      }
    );
  }
  const window = [-1, 0, 1]
    .flatMap((years) => datesIn(yearOf(dates.start) + years, indoors, lastFrost))
    .filter((item) => item.dates.start <= dates.start)
    .sort(byStart)
    .at(-1);
  if (!window) {
    return undefined;
  }
  // A window without an end closes at the latest when planting starts.
  const lastDay = window.openUntil ? earlier(window.openUntil, dates.start) : window.dates.end;
  return lastDay < today
    ? 'over'
    : {
        due: later(window.dates.start, today),
        until: later(window.dates.end, today),
        dates: window.dates,
        reason: window.reason,
      };
}

/** The weeks between two sowings: the longest picking period, from 1 to 12. */
export function weeksApart({ longestDays }: PlanningTime): number {
  return Math.min(12, Math.max(1, Math.ceil(longestDays / 7)));
}

/** How many sowings, 12 at most, whose dates start with `first` end by `lastDay`. */
export function sowingsBy(first: ProjectWindow, weeks: number, lastDay: LocalDate): number {
  return Math.min(12, 1 + Math.floor(daysBetween(first.end, lastDay) / (weeks * 7)));
}

/** The first sowing's dates when `season` is split: as many weeks as there are between two. */
export function firstSowing({ start }: ProjectWindow, weeks: number): ProjectWindow {
  return { start, end: addDays(start, weeks * 7 - 1) };
}

/** The first dates of a repeat whose last sowing still ends within `season`, if it fits. */
export function splitDates(
  season: ProjectWindow,
  repeat: NonNullable<SeasonRow['repeat']>,
): ProjectWindow | undefined {
  const latest = addDays(season.end, -7 * repeat.weeksApart * (repeat.count - 1));
  const { start, end } = firstSowing(season, repeat.weeksApart);
  return latest < start ? undefined : { start, end: earlier(end, latest) };
}

/**
 * The last day to dig in a green manure: after its longest time in the ground, but no later than
 * the end of the last month it is cut in.
 */
export function lastDigInDay(
  dates: ProjectWindow,
  { longestDays, months }: Pick<GreenManureStay, 'longestDays' | 'months'>,
): LocalDate {
  const longest = addDays(dates.end, longestDays);
  if (!months?.length) {
    return longest;
  }
  const following = { month: (Math.max(...months) % 12) + 1, day: 1 };
  return earlier(longest, addDays(nextDay(following, addDays(dates.start, 1)).start, -1));
}

/** Whether a row's filled dates depend on another last frost than the garden's. */
export function usesOldFrost({ filled }: SeasonRow, lastFrost: LastFrost | undefined): boolean {
  const dayOf = (frost: LastFrost | undefined) =>
    frost?.kind === 'date' ? `${frost.month}-${frost.day}` : '';
  const reason = filled?.dates;
  return !!reason?.frostRuleId && dayOf(reason.lastFrost) !== dayOf(lastFrost);
}
