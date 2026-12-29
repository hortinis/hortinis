import { type ProjectWindow } from '../crop-project';
import { type SeasonRow } from '../season-draft';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { projectWindows } from './season-draft.rule';

/** A crop project a row would give: one of its sowings, from 1. */
export interface ReviewProject {
  row: SeasonRow;
  index: number;
  window: ProjectWindow | undefined;
}

/** The projects whose window starts in a month, named by its first day; none have no date yet. */
export interface ReviewMonth {
  month: LocalDate | undefined;
  projects: ReviewProject[];
}

/** The projects of ready rows by the month they start, earliest first, with no date yet last. */
export function reviewMonths(rows: readonly SeasonRow[]): ReviewMonth[] {
  const projects = rows
    .flatMap((row) =>
      projectWindows(row).map((window, index) => ({ row, index: index + 1, window })),
    )
    .sort((a, b) => (a.window?.start ?? '9').localeCompare(b.window?.start ?? '9'));
  const months: ReviewMonth[] = [];
  for (const project of projects) {
    const month = project.window && firstOfMonth(project.window.start);
    const last = months.at(-1);
    if (last && last.month === month) {
      last.projects.push(project);
    } else {
      months.push({ month, projects: [project] });
    }
  }
  return months;
}

/** Every month from the first window's start to the last window's end, by its first day. */
export function calendarMonths(months: readonly ReviewMonth[]): LocalDate[] {
  const windows = months.flatMap(({ projects }) => projects.flatMap(({ window }) => window ?? []));
  const [first] = windows;
  if (!first) {
    return [];
  }
  const end = windows.reduce(
    (latest, window) => (window.end > latest ? window.end : latest),
    first.end,
  );
  return monthsBetween(first.start, end);
}

/** The first day of every month from the one of `start` to the one of `end`. */
export function monthsBetween(start: LocalDate, end: LocalDate): LocalDate[] {
  const months: LocalDate[] = [];
  for (let month = firstOfMonth(start); month <= end; month = nextMonth(month)) {
    months.push(month);
  }
  return months;
}

/** Where a window lies on the calendar, each month as wide as the others, in percent. */
export function calendarBar(
  { start, end }: ProjectWindow,
  calendar: readonly LocalDate[],
): { left: number; width: number } {
  const position = (date: LocalDate, days: number) => {
    const month = firstOfMonth(date);
    const length = Number(addDays(nextMonth(month), -1).slice(8));
    return (
      ((calendar.indexOf(month) + (Number(date.slice(8)) - 1 + days) / length) * 100) /
      calendar.length
    );
  };
  const left = position(start, 0);
  return { left, width: position(end, 1) - left };
}

const firstOfMonth = (date: LocalDate) => `${date.slice(0, 7)}-01` as LocalDate;

const nextMonth = (month: LocalDate) => firstOfMonth(addDays(month, 31));
