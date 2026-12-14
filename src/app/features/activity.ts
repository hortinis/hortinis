import { type PlantName, type PlantingStart } from './planting';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/** Where work is done: a whole space or one planting in it. */
export type WorkTarget =
  { kind: 'space'; spaceId: HortinisUuid } | { kind: 'planting'; plantingId: HortinisUuid };

/** A work target with the names a view shows for it. */
export type TargetDetails =
  { kind: 'space'; spaceId: HortinisUuid; spaceName: string } | PlantingTargetDetails;

export interface PlantingTargetDetails {
  kind: 'planting';
  plantingId: HortinisUuid;
  spaceId: HortinisUuid;
  spaceName: string;
  crop: PlantName;
  variety?: PlantName;
}

/**
 * A check Hortinis can suggest work from: the soil check that can lead to watering, and the
 * sowing checks that ask whether a crop came up and whether it is ready to harvest.
 */
export type CheckKind = 'watering' | 'emergence' | 'harvest';

/** The gardener's answer to "Soil near the roots". */
export type SoilObservation = 'dry' | 'moist';

/** An answer to "Has … come up?" that history keeps. "Not yet" is a reminder instead. */
export type EmergenceObservation = 'came-up' | 'nothing';

/** A check entry: the soil near the roots of a planting, or whether it came up. */
export type CheckWork =
  | { kind: 'check'; check: 'watering'; observation: SoilObservation }
  | { kind: 'check'; check: 'emergence'; observation: EmergenceObservation };

/**
 * The work an activity records. Litres are in litres. A watering made by marking a suggested
 * task done names that task. A check records the gardener's answer on a planting.
 */
export type Work =
  | { kind: 'watering'; litres?: number; task?: { id: HortinisUuid; title: string } }
  | { kind: 'weeding' }
  | { kind: 'feeding' }
  | { kind: 'harvest' }
  | { kind: 'other'; name: string }
  | { kind: 'task-done'; taskId: HortinisUuid; taskTitle: string }
  | CheckWork;

export type ActivityKind = Work['kind'];

/** Work the gardener logs, as opposed to the entries that completing a task or a check records. */
export type LoggedWork = Exclude<Work, { kind: 'task-done' } | { kind: 'check' }>;

/**
 * A history entry the gardener can delete. Only a task-done entry may lack a target. A Dry
 * check counted in a suggestion and a watering made from one name that suggestion.
 */
export interface Activity {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  work: Work;
  target?: WorkTarget;
  date: LocalDate;
  note?: string;
  suggestionId?: string;
}

export interface LogWorkInput {
  work: LoggedWork;
  target: WorkTarget;
  date: LocalDate;
  note?: string;
}

/**
 * An Activity history entry: a stored activity, or the Sown or Planted and the Cleared entry
 * that a planting shows. A Sown or Planted entry has the planting's ID, follows its planting
 * and names the crop project that recorded it. A Cleared entry has its own ID, which orders it
 * from when the planting was first cleared; it acts on `target.plantingId`: changing its day
 * changes the cleared day, deleting it un-clears the planting.
 */
export type HistoryEntry =
  | {
      type: 'activity';
      id: HortinisUuid;
      date: LocalDate;
      activity: Activity;
      target?: TargetDetails;
    }
  | {
      type: 'planting-start';
      id: HortinisUuid;
      date: LocalDate;
      start: PlantingStart;
      target: PlantingTargetDetails;
      projectId?: HortinisUuid;
    }
  | {
      type: 'planting-cleared';
      id: HortinisUuid;
      date: LocalDate;
      target: PlantingTargetDetails;
    };
