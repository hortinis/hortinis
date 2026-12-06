import { type LocalDate } from '../../utils/local-date.rule';

/**
 * Whether a task may be saved with `due`. A newly chosen date is today or later; a task's
 * stored due date may stay as it is, even once it has passed.
 */
export function dueDateAllowed(
  due: LocalDate | undefined,
  today: LocalDate,
  storedDue?: LocalDate,
): boolean {
  return due === undefined || due >= today || due === storedDue;
}
