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

/** A check Hortinis can suggest work from. Subsession 3 adds emergence and harvest. */
export type CheckKind = 'watering';

/** The gardener's answer to "Soil near the roots". */
export type SoilObservation = 'dry' | 'moist';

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
  | { kind: 'check'; check: CheckKind; observation: SoilObservation };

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

/**
 * Work that Activity history shows. Check entries stay out until history has labels for
 * them (Garden walk milestone 3, subsession 2).
 */
export type HistoryWork = Exclude<Work, { kind: 'check' }>;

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
      activity: Activity & { work: HistoryWork };
      target?: TargetDetails;
    }
  | {
      type: 'planting-start';
      id: HortinisUuid;
      date: LocalDate;
      start: PlantingStart;
      target: PlantingTargetDetails;
    };
