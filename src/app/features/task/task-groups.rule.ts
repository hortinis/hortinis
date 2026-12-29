import { type LocalDate } from '../../utils/local-date.rule';

export interface TaskGroups<T> {
  overdue: T[];
  today: T[];
  comingUp: T[];
  noDate: T[];
}

/**
 * Groups open tasks by local day. Dated groups run by due date, then by creation order,
 * which UUIDv7 IDs give; undated tasks run by creation order. A task with a last day counts as
 * due today until that day has passed.
 */
export function groupTasks<T extends { id: string; due?: LocalDate; until?: LocalDate }>(
  tasks: readonly T[],
  today: LocalDate,
): TaskGroups<T> {
  const groups: TaskGroups<T> = { overdue: [], today: [], comingUp: [], noDate: [] };
  const sorted = [...tasks].sort(
    (a, b) => compare(a.due ?? '', b.due ?? '') || compare(a.id, b.id),
  );
  for (const task of sorted) {
    if (task.due === undefined) {
      groups.noDate.push(task);
    } else if (isOverdue(task, today)) {
      groups.overdue.push(task);
    } else if (task.due <= today) {
      groups.today.push(task);
    } else {
      groups.comingUp.push(task);
    }
  }
  return groups;
}

/** Whether a task's due day has passed, or its last day when it has one. */
export function isOverdue(
  { due, until }: { due?: LocalDate; until?: LocalDate },
  today: LocalDate,
): boolean {
  return !!due && (until && until > due ? until : due) < today;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
