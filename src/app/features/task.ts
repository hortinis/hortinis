import { type TargetDetails, type WorkTarget } from './activity';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/**
 * An open task. Completed tasks appear only through their Done history entry, or their
 * Watering entry for a task made from a suggestion.
 */
export interface Task {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  title: string;
  due?: LocalDate;
  /** The last day it is of use, as for sowing seedlings indoors. Never before `due`. */
  until?: LocalDate;
  target?: TargetDetails;
  /** The suggestion the task was made from; its evidence copy explains the task. */
  suggestionId?: string;
  /** The precaution the task was added for; its saved copy explains the task. */
  precautionId?: string;
}

export interface TaskInput {
  title: string;
  due?: LocalDate;
  target?: WorkTarget;
}
