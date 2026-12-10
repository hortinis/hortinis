import {
  type CheckKind,
  type EmergenceObservation,
  type SoilObservation,
} from '../../features/activity';
import { type HortinisUuid } from '../../utils/uuid-v7';

/**
 * Stored shape of an activity. It stays inside persistence; services receive `Activity`. A
 * target is a space or a planting, never both; a planting's space is read from the planting.
 */
export interface ActivityRecord {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  kind: 'watering' | 'weeding' | 'feeding' | 'harvest' | 'other' | 'task-done' | 'check';
  spaceId?: HortinisUuid;
  plantingId?: HortinisUuid;
  /** Local day, `YYYY-MM-DD`. */
  date: string;
  note?: string;
  /** Watering only, in litres. */
  litres?: number;
  /** Other only: the work the gardener named. */
  name?: string;
  /** Task-done, and watering recorded by marking a suggested task done. */
  taskId?: HortinisUuid;
  taskTitle?: string;
  /** Check only, always on a planting: the soil near the roots, or whether it came up. */
  check?: CheckKind;
  observation?: SoilObservation | EmergenceObservation;
  /**
   * A Dry check counted in a suggestion, a watering made from one or from its task, or the
   * Came up or Nothing came up entry that answered an emergence check.
   */
  suggestionId?: string;
}
