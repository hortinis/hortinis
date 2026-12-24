import {
  type CropProject,
  type EarlierWindow,
  type GardenProjects,
  type ProjectStatus,
  type ProjectTiming,
  type ProjectView,
  type ProjectWait,
  type ProjectWindow,
} from '../crop-project';
import { type Planting } from '../planting';
import { type LocalDate } from '../../utils/local-date.rule';

/** An amount of seeds or plants is a whole number from 1 to 100 000. */
export function isAmount(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 100_000;
}

/**
 * What is left to plan of a recorded project: its planned amount minus its planting's, when
 * both exist, count the same thing (seeds or plants) and no project plans the rest already.
 */
export function remainingAmount(
  project: CropProject,
  planting: Planting | undefined,
  projects: readonly CropProject[],
): number | undefined {
  if (
    project.amount === undefined ||
    planting?.amount === undefined ||
    planting.start !== project.start ||
    projects.some(({ remainderOf }) => remainderOf === project.id)
  ) {
    return undefined;
  }
  const remaining = project.amount - planting.amount;
  return remaining > 0 ? remaining : undefined;
}

export type WindowProblem = 'start-missing' | 'end-missing' | 'window-reversed';

/** A project window has both days or neither, and ends on or after its start. */
export function checkWindow(start?: LocalDate, end?: LocalDate): WindowProblem | undefined {
  if (start === undefined && end === undefined) {
    return undefined;
  }
  if (start === undefined) {
    return 'start-missing';
  }
  if (end === undefined) {
    return 'end-missing';
  }
  return end < start ? 'window-reversed' : undefined;
}

function sameWindow(a: ProjectWindow | undefined, b: ProjectWindow | undefined): boolean {
  return a?.start === b?.start && a?.end === b?.end;
}

/**
 * A project's window and earlier windows after the window changes on `today`. The window it
 * had is kept as an earlier window; an unchanged window, or none before, adds nothing.
 */
export function withWindow(
  project: Pick<CropProject, 'window' | 'earlierWindows'>,
  window: ProjectWindow | undefined,
  today: LocalDate,
): { window?: ProjectWindow; earlierWindows: EarlierWindow[] } {
  const earlierWindows =
    project.window && !sameWindow(project.window, window)
      ? [...project.earlierWindows, { ...project.window, movedOn: today }]
      : [...project.earlierWindows];
  return window ? { window: { ...window }, earlierWindows } : { earlierWindows };
}

/** Where a project stands on `today`: done once recorded, else by its window. */
export function projectTiming(project: CropProject, today: LocalDate): ProjectTiming {
  if (project.recorded) {
    return 'done';
  }
  if (!project.window) {
    return 'no-date';
  }
  if (today < project.window.start) {
    return 'coming-up';
  }
  return today > project.window.end ? 'overdue' : 'open';
}

/**
 * Whether a project still waits: it waits while a planting it waits for is still in the
 * garden and not cleared. `plantings` are the garden's plantings, cleared ones included.
 */
export function projectWait(project: CropProject, plantings: readonly Planting[]): ProjectWait {
  if (!project.waitFor || project.recorded) {
    return { kind: 'none' };
  }
  const byId = new Map(plantings.map((planting) => [planting.id, planting]));
  const waiting = project.waitFor
    .map((id) => byId.get(id))
    .filter((planting) => planting !== undefined && !planting.cleared) as Planting[];
  return waiting.length ? { kind: 'waiting', plantings: waiting } : { kind: 'ready' };
}

export function projectStatus(
  project: CropProject,
  plantings: readonly Planting[],
  today: LocalDate,
): ProjectStatus {
  return { timing: projectTiming(project, today), wait: projectWait(project, plantings) };
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Groups projects as Tasks groups tasks: Overdue (window ended, by end), Today (window open),
 * Coming up and No date, each by start then creation order, which UUIDv7 IDs give. Done
 * projects come apart, the latest recorded first.
 */
export function groupProjects(views: readonly ProjectView[], today: LocalDate): GardenProjects {
  const result: GardenProjects = {
    groups: { overdue: [], today: [], comingUp: [], noDate: [] },
    done: [],
  };
  const byStart = (a: ProjectView, b: ProjectView) =>
    compare(a.project.window?.start ?? '', b.project.window?.start ?? '') ||
    compare(a.project.id, b.project.id);
  for (const view of [...views].sort(byStart)) {
    switch (projectTiming(view.project, today)) {
      case 'overdue':
        result.groups.overdue.push(view);
        break;
      case 'open':
        result.groups.today.push(view);
        break;
      case 'coming-up':
        result.groups.comingUp.push(view);
        break;
      case 'no-date':
        result.groups.noDate.push(view);
        break;
      case 'done':
        result.done.push(view);
    }
  }
  result.groups.overdue.sort(
    (a, b) =>
      compare(a.project.window?.end ?? '', b.project.window?.end ?? '') ||
      compare(a.project.id, b.project.id),
  );
  result.done.sort(
    (a, b) =>
      compare(b.project.recorded?.on ?? '', a.project.recorded?.on ?? '') ||
      compare(b.project.id, a.project.id),
  );
  return result;
}

/** "Planned here" on the walk: a space's projects not done whose window has started. */
export function plannedHere(views: readonly ProjectView[], spaceId: string): ProjectView[] {
  return views.filter(
    ({ project, status }) =>
      project.spaceId === spaceId && (status.timing === 'open' || status.timing === 'overdue'),
  );
}

export type ClearedDayProblem = 'before-start' | 'in-future';

/** A planting is cleared on a day from its sowing or planting day through today. */
export function checkClearedDay(
  start: LocalDate,
  day: LocalDate,
  today: LocalDate,
): ClearedDayProblem | undefined {
  if (day < start) {
    return 'before-start';
  }
  return day > today ? 'in-future' : undefined;
}
