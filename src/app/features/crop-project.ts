import { type CatalogNames, type Planting, type PlantingStart, type PlantName } from './planting';
import {
  type CatalogText,
  type EvidenceContext,
  type EvidenceScope,
  type EvidenceSource,
  type ReviewStatus,
} from './suggestion';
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

/** Two ends of a value; both are the same for a single value. */
export interface ValueRange {
  minimum: number;
  maximum: number;
}

/** Where a catalog value of a season estimate comes from. */
interface CatalogValue {
  factId: string;
  context: EvidenceContext;
  scope: EvidenceScope;
  subjectId: string;
  subjectNames: CatalogNames;
  /** Missing when the catalog names no source. */
  source?: EvidenceSource;
  /** Missing when the fact's content review is not in the snapshot. */
  reviewStatus?: ReviewStatus;
  release: string;
}

/** A distance in cm. `reference` says what it is measured between, when the source does. */
export interface SpacingDistance extends ValueRange {
  approximate?: boolean;
  reference?: CatalogText;
}

/** A catalog spacing: a step of `establishment_guidance` with both distances, as recorded. */
export interface CatalogSpacing extends CatalogValue {
  /** The fact with the place of the step in it, since one fact may hold several spacings. */
  id: string;
  withinRow: SpacingDistance;
  betweenRows: SpacingDistance;
  /** Catalog codes, such as `direct-sow`, `seed`, `rows` and `outdoor`. */
  action: string;
  material: string;
  layout?: string;
  setting?: string;
  /** What it applies to, such as "Winter root radish". */
  applicability: CatalogText[];
  conditions: CatalogText[];
  guidance?: CatalogText;
  sourceSetting?: CatalogText;
  qualifications: CatalogText[];
}

/** The catalog's `default_spacing` of a crop for one method, used when none is chosen. */
export interface DefaultSpacing extends CatalogValue {
  method: PlantingStart;
  withinRow: SpacingDistance;
  betweenRows: SpacingDistance;
}

/** A catalog yield in kg per m² planted. */
export interface CatalogYield extends CatalogValue, ValueRange {
  harvestedPart?: CatalogText;
  /** How it was weighed: fresh and before grading, or the source does not say. */
  massBasis: 'total-fresh-before-grading' | 'not-stated';
  /** The period it covers, as the catalog codes it: `crop-cycle` or `production-year`. */
  timeBasis?: string;
  /** The places the source describes. */
  places: CatalogText[];
  /** Notes on the growing context: how and where the crop was grown. */
  notes: CatalogText[];
  /** False for a growth chamber, hydroponics or soilless growing: never used (ADR-0025). */
  usable: boolean;
}

/** Why there is no yield to calculate with. */
export type YieldMissing =
  'no-yield' | 'yield-not-used' | 'several-yields' | 'own-crop' | 'no-catalog';

/**
 * The spacing and yield an estimate uses, or why there is no yield. A project planned by area
 * or harvest keeps a copy, readable after any catalog change.
 */
export interface EstimateBasis {
  spacing?:
    | { source: 'catalog'; spacing: CatalogSpacing }
    /** The gardener chose none: the catalog's default for the method. */
    | { source: 'default'; spacing: DefaultSpacing }
    /** The gardener's own, in cm. */
    | { source: 'own'; withinRow: number; betweenRows: number };
  yield: { kind: 'used'; yield: CatalogYield } | { kind: 'missing'; reason: YieldMissing };
  /** The catalog release read; missing with no catalog or an own crop. */
  release?: string;
}

/** What the gardener plans for in place of a number of seeds or plants. */
export type ProjectGoal =
  { kind: 'area'; squareMetres: number } | { kind: 'harvest'; kilograms: number };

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
  /** Planned seeds (`sown`) or plants (`planted`). Never with a goal. */
  amount?: number;
  goal?: ProjectGoal;
  /** What the goal was estimated with. Dropped when crop, variety or method changes. */
  evidence?: EstimateBasis;
  /** Its place in a repeated sowing or planting, from 1: "Sowing 2 of 4". */
  repeat?: { index: number; count: number };
  /** The recorded project whose remaining seeds or plants this one plans. */
  remainderOf?: HortinisUuid;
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
  /** A whole number from 1 to 100 000. It replaces the project's goal. */
  amount?: number;
  /** Set when the project is created; a later change keeps it. */
  remainderOf?: HortinisUuid;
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
  /** The seeds or plants recorded, when the planting has an amount and still counts the same. */
  recordedAmount?: number;
  /** What is left to plan after recording fewer than planned. */
  remaining?: number;
}

/** A garden's projects for Tasks and the Plan: the open ones by group, then the done ones. */
export interface GardenProjects {
  groups: TaskGroups<ProjectView>;
  done: ProjectView[];
}
