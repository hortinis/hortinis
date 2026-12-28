import { type HortinisUuid } from '../../utils/uuid-v7';

/**
 * Stored shape of a task. It stays inside persistence; services receive `Task`. A target is
 * a space or a planting, never both; a planting's space is read from the planting.
 */
export interface TaskRecord {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  title: string;
  /** Local day, `YYYY-MM-DD`. */
  due?: string;
  /** Local day, the last one the task is of use. */
  until?: string;
  spaceId?: HortinisUuid;
  plantingId?: HortinisUuid;
  /** Local day of completion. Set while the task is done. */
  completedOn?: string;
  /** The suggestion the task was accepted from. */
  suggestionId?: string;
  /** The precaution the task was added for: `precautionKey(...)`. */
  precautionId?: string;
}
