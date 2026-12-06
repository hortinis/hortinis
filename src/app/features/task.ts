import { type TargetDetails, type WorkTarget } from './activity';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/** An open task. Completed tasks appear only through their Done history entry. */
export interface Task {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  title: string;
  due?: LocalDate;
  target?: TargetDetails;
}

export interface TaskInput {
  title: string;
  due?: LocalDate;
  target?: WorkTarget;
}
