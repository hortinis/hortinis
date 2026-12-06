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

/** The work an activity records. Litres are in litres. */
export type Work =
  | { kind: 'watering'; litres?: number }
  | { kind: 'weeding' }
  | { kind: 'feeding' }
  | { kind: 'harvest' }
  | { kind: 'other'; name: string }
  | { kind: 'task-done'; taskId: HortinisUuid; taskTitle: string };

export type ActivityKind = Work['kind'];

/** Work the gardener logs, as opposed to the entry that completing a task records. */
export type LoggedWork = Exclude<Work, { kind: 'task-done' }>;

/** A history entry the gardener can delete. Only a task-done entry may lack a target. */
export interface Activity {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  work: Work;
  target?: WorkTarget;
  date: LocalDate;
  note?: string;
}

export interface LogWorkInput {
  work: LoggedWork;
  target: WorkTarget;
  date: LocalDate;
  note?: string;
}

/**
 * An Activity history entry: a stored activity, or the Sown or Planted entry that a planting
 * shows. The latter follows its planting and cannot be deleted on its own.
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
    };
