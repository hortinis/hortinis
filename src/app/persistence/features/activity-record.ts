import { type HortinisUuid } from '../../utils/uuid-v7';

/**
 * Stored shape of an activity. It stays inside persistence; services receive `Activity`. A
 * target is a space or a planting, never both; a planting's space is read from the planting.
 */
export interface ActivityRecord {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  kind: 'watering' | 'weeding' | 'feeding' | 'harvest' | 'other' | 'task-done';
  spaceId?: HortinisUuid;
  plantingId?: HortinisUuid;
  /** Local day, `YYYY-MM-DD`. */
  date: string;
  note?: string;
  /** Watering only, in litres. */
  litres?: number;
  /** Other only: the work the gardener named. */
  name?: string;
  /** Task-done only. */
  taskId?: HortinisUuid;
  taskTitle?: string;
}
