import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import {
  requireEnabledGarden,
  requireTarget,
  targetNames,
  toTargetFields,
  toWorkTarget,
} from './activity-target';
import { type ActivityRecord } from './activity-record';
import { afterTaskDeleted, settleByWatering, unsettleByWatering } from './suggestion-links';
import { type TaskRecord } from './task-record';
import { dueDateAllowed } from '../../features/task/due-date.rule';
import { type Task, type TaskInput } from '../../features/task';
import { type TargetDetails } from '../../features/activity';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

/** The task is missing, belongs to another garden, or is done when it must be open. */
export class TaskUnavailable extends Error {}

/** A newly chosen due date is before today. */
export class DueDatePast extends Error {}

function toTask(record: TaskRecord, target: TargetDetails | undefined): Task {
  const task: Task = { id: record.id, gardenId: record.gardenId, title: record.title };
  if (record.due) {
    task.due = record.due as LocalDate;
  }
  if (record.until) {
    task.until = record.until as LocalDate;
  }
  if (target) {
    task.target = target;
  }
  if (record.suggestionId) {
    task.suggestionId = record.suggestionId;
  }
  if (record.precautionId) {
    task.precautionId = record.precautionId;
  }
  return task;
}

function toRecord(id: HortinisUuid, gardenId: HortinisUuid, input: TaskInput): TaskRecord {
  const record: TaskRecord = { id, gardenId, title: input.title, ...toTargetFields(input.target) };
  if (input.due) {
    record.due = input.due;
  }
  return record;
}

@Service()
export class TaskPersistence {
  private readonly database = inject(HortinisDatabase);

  /**
   * A garden's open tasks in creation order, with their targets named. Tasks on a cleared
   * planting leave Tasks and the walk; they stay stored.
   */
  async listOpen(gardenId: HortinisUuid): Promise<Task[]> {
    const [records, names] = await Promise.all([
      this.database.task.where('gardenId').equals(gardenId).sortBy('id'),
      targetNames(this.database, gardenId),
    ]);
    const cleared = new Set(names.plantings.filter((p) => p.clearedOn).map(({ id }) => id));
    return records
      .filter(
        (record) => !record.completedOn && !(record.plantingId && cleared.has(record.plantingId)),
      )
      .map((record) => toTask(record, names.details(record)));
  }

  /** Whether a garden has at least one task, open or done. */
  async hasTasks(gardenId: HortinisUuid): Promise<boolean> {
    return (await this.database.task.where('gardenId').equals(gardenId).count()) > 0;
  }

  /** Open tasks due on or before `today` for a space or a planting in it. */
  async listDueHere(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid,
    today: LocalDate,
  ): Promise<Task[]> {
    return (await this.listOpen(gardenId)).filter(
      ({ due, target }) => due !== undefined && due <= today && target?.spaceId === spaceId,
    );
  }

  /** Adds a task once: a retry with the same ID succeeds without writing again. */
  async add(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: TaskInput,
    today: LocalDate,
  ): Promise<void> {
    const { garden, space, planting, task } = this.database;
    await this.database.transaction('rw', garden, space, planting, task, async () => {
      if (await task.get(id)) {
        return;
      }
      await requireEnabledGarden(this.database, gardenId);
      await requireTarget(this.database, gardenId, input.target, true);
      if (!dueDateAllowed(input.due, today)) {
        throw new DueDatePast('Due date past.');
      }
      await task.add(toRecord(id, gardenId, input));
    });
  }

  /**
   * Changes an open task. Its stored due date may stay in the past; a new one may not. A task
   * made from a suggestion keeps its link while it targets the suggestion's planting; moved
   * elsewhere, it becomes a plain task and the suggestion closes as if the task were deleted.
   * A precaution task likewise keeps its precaution only on its planting; moved elsewhere,
   * the precaution goes, which frees its key. Its last day stays unless the new due date is later.
   */
  async change(id: HortinisUuid, input: TaskInput, today: LocalDate): Promise<void> {
    const { garden, space, planting, task, suggestion, precaution } = this.database;
    const tables = [garden, space, planting, task, suggestion, precaution];
    await this.database.transaction('rw', tables, async () => {
      const existing = await this.openTask(id);
      await requireEnabledGarden(this.database, existing.gardenId);
      // A task may keep a planting that was cleared, but not move to one.
      const moved =
        input.target?.kind === 'planting' && input.target.plantingId !== existing.plantingId;
      await requireTarget(this.database, existing.gardenId, input.target, moved);
      if (!dueDateAllowed(input.due, today, existing.due as LocalDate | undefined)) {
        throw new DueDatePast('Due date past.');
      }
      const record = toRecord(id, existing.gardenId, input);
      if (existing.until && (!input.due || input.due <= existing.until)) {
        record.until = existing.until;
      }
      if (existing.suggestionId) {
        const linked = await suggestion.get(existing.suggestionId);
        if (input.target?.kind === 'planting' && input.target.plantingId === linked?.plantingId) {
          record.suggestionId = existing.suggestionId;
        } else {
          await afterTaskDeleted(this.database, existing.suggestionId, id);
        }
      }
      if (existing.precautionId) {
        const linked = await precaution.get(existing.precautionId);
        if (input.target?.kind === 'planting' && input.target.plantingId === linked?.plantingId) {
          record.precautionId = existing.precautionId;
        } else {
          await precaution.delete(existing.precautionId);
        }
      }
      await task.put(record);
    });
  }

  /**
   * Deletes an open task. A suggestion it was accepted from closes; its precaution goes, which
   * frees the precaution's key.
   */
  async delete(id: HortinisUuid): Promise<void> {
    const { garden, task, suggestion, precaution } = this.database;
    await this.database.transaction('rw', [garden, task, suggestion, precaution], async () => {
      const existing = await this.openTask(id);
      await requireEnabledGarden(this.database, existing.gardenId);
      await task.delete(id);
      if (existing.suggestionId) {
        await afterTaskDeleted(this.database, existing.suggestionId, id);
      }
      if (existing.precautionId) {
        await precaution.delete(existing.precautionId);
      }
    });
  }

  /**
   * Completes a task and records its Done entry on the task's target, dated today. A task
   * made from a suggestion records a Watering entry instead, which settles the suggestion. A
   * task that is already done stays as it is, so a repeated command records one entry.
   */
  async complete(gardenId: HortinisUuid, id: HortinisUuid, today: LocalDate): Promise<void> {
    const { garden, planting, task, activity, suggestion } = this.database;
    await this.database.transaction(
      'rw',
      [garden, planting, task, activity, suggestion],
      async () => {
        const existing = await this.gardenTask(gardenId, id);
        await requireEnabledGarden(this.database, gardenId);
        if (existing.completedOn) {
          return;
        }
        await task.put({ ...existing, completedOn: today });
        const entry: ActivityRecord = existing.suggestionId
          ? {
              id: generateUuidV7(),
              gardenId,
              kind: 'watering',
              taskId: id,
              taskTitle: existing.title,
              suggestionId: existing.suggestionId,
              date: today,
            }
          : {
              id: generateUuidV7(),
              gardenId,
              kind: 'task-done',
              taskId: id,
              taskTitle: existing.title,
              date: today,
            };
        const record = { ...entry, ...toTargetFields(toWorkTarget(existing)) };
        await activity.add(record);
        await settleByWatering(this.database, record);
      },
    );
  }

  /**
   * Opens a done task again and removes its Done or Watering entry, with what that watering
   * settled. An open task stays as it is.
   */
  async reopen(gardenId: HortinisUuid, id: HortinisUuid): Promise<void> {
    const { garden, planting, task, activity, suggestion } = this.database;
    await this.database.transaction(
      'rw',
      [garden, planting, task, activity, suggestion],
      async () => {
        const existing = await this.gardenTask(gardenId, id);
        await requireEnabledGarden(this.database, gardenId);
        if (!existing.completedOn) {
          return;
        }
        await task.put(reopened(existing));
        const entries = await activity
          .where('taskId')
          .equals(id)
          .filter(({ kind }) => kind === 'task-done' || kind === 'watering')
          .toArray();
        await activity.bulkDelete(entries.map((entry) => entry.id));
        for (const entry of entries) {
          await unsettleByWatering(this.database, entry);
        }
      },
    );
  }

  private async gardenTask(gardenId: HortinisUuid, id: HortinisUuid): Promise<TaskRecord> {
    const existing = await this.database.task.get(id);
    if (existing?.gardenId !== gardenId) {
      throw new TaskUnavailable('Task unavailable.');
    }
    return existing;
  }

  private async openTask(id: HortinisUuid): Promise<TaskRecord> {
    const existing = await this.database.task.get(id);
    if (!existing || existing.completedOn) {
      throw new TaskUnavailable('Task unavailable.');
    }
    return existing;
  }
}

/** The task record without its completion. */
export function reopened(record: TaskRecord): TaskRecord {
  const open = { ...record };
  delete open.completedOn;
  return open;
}
