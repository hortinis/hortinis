import { type Planting, type PlantingStart, type PlantName } from './planting';
import { type TaskGroups } from './task/task-groups.rule';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/** The days the gardener means to sow or plant, both included. */
export interface ProjectWindow {
  start: LocalDate;
  end: LocalDate;
}

/** A window the project had before it was rescheduled, and the day it was moved. */
export interface EarlierWindow extends ProjectWindow {
  movedOn: LocalDate;
}

/**
 * A point in a space, as fractions (0 to 1) of the space's width from its left edge and of
 * its length from its top edge, so moving or resizing the space keeps the point inside.
 */
export interface ProjectPoint {
  across: number;
  down: number;
}

/**
 * A crop the gardener plans to sow or plant in a space. Recording it adds the real planting
 * and makes the project done.
 */
export interface CropProject {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  spaceId: HortinisUuid;
  crop: PlantName;
  variety?: PlantName;
  /** Sow gives a `sown` planting, Plant a `planted` one. */
  start: PlantingStart;
  window?: ProjectWindow;
  /** Earlier windows, oldest first. */
  earlierWindows: EarlierWindow[];
  /** Shown only while the space is on the plan. */
  point?: ProjectPoint;
  /**
   * "Wait until this space is clear": the space's plantings when the gardener turned it on,
   * possibly none. Present means the wait is on. Plantings added later do not count.
   */
  waitFor?: HortinisUuid[];
  /** The day it was sown or planted and the planting that recording it added. */
  recorded?: { on: LocalDate; plantingId: HortinisUuid };
}

export interface CropProjectInput {
  spaceId: HortinisUuid;
  crop: PlantName;
  variety?: PlantName;
  start: PlantingStart;
  window?: ProjectWindow;
  point?: ProjectPoint;
  /** Waits for the space's current plantings to be cleared. */
  wait: boolean;
}

/** Where a project stands for a day. */
export type ProjectTiming = 'overdue' | 'open' | 'coming-up' | 'no-date' | 'done';

/** Whether the plantings it waits for are still in the space. */
export type ProjectWait =
  { kind: 'none' } | { kind: 'waiting'; plantings: Planting[] } | { kind: 'ready' };

export interface ProjectStatus {
  timing: ProjectTiming;
  wait: ProjectWait;
}

/** A project with its space's name and its status for today. */
export interface ProjectView {
  project: CropProject;
  spaceName: string;
  status: ProjectStatus;
}

/** A garden's projects for Tasks and the Plan: the open ones by group, then the done ones. */
export interface GardenProjects {
  groups: TaskGroups<ProjectView>;
  done: ProjectView[];
}
