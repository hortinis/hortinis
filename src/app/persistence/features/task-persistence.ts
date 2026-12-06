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
import { type TaskRecord } from './task-record';
import { type Task, type TaskInput } from '../../features/task';
import { type TargetDetails } from '../../features/activity';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

/** The task is missing, or is done when it must be open, or open when it must be done. */
export class TaskUnavailable extends Error {}

/** A newly chosen due date is before today. */
export class DueDatePast extends Error {}

function toTask(record: TaskRecord, target: TargetDetails | undefined): Task {
  const task: Task = { id: record.id, gardenId: record.gardenId, title: record.title };
  if (record.due) {
    task.due = record.due as LocalDate;
  }
  if (target) {
    task.target = target;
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

  /** A garden's open tasks in creation order, with their targets named. */
  async listOpen(gardenId: HortinisUuid): Promise<Task[]> {
    const [records, names] = await Promise.all([
      this.database.task.where('gardenId').equals(gardenId).sortBy('id'),
      targetNames(this.database, gardenId),
    ]);
    return records
      .filter((record) => !record.completedOn)
      .map((record) => toTask(record, names.details(record)));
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
      await requireTarget(this.database, gardenId, input.target);
      if (input.due && input.due < today) {
        throw new DueDatePast('Due date past.');
      }
      await task.add(toRecord(id, gardenId, input));
    });
  }

  /** Changes an open task. Its stored due date may stay in the past; a new one may not. */
  async change(id: HortinisUuid, input: TaskInput, today: LocalDate): Promise<void> {
    const { garden, space, planting, task } = this.database;
    await this.database.transaction('rw', garden, space, planting, task, async () => {
      const existing = await this.openTask(id);
      await requireEnabledGarden(this.database, existing.gardenId);
      await requireTarget(this.database, existing.gardenId, input.target);
      if (input.due && input.due < today && input.due !== existing.due) {
        throw new DueDatePast('Due date past.');
      }
      await task.put(toRecord(id, existing.gardenId, input));
    });
  }

  async delete(id: HortinisUuid): Promise<void> {
    const { garden, task } = this.database;
    await this.database.transaction('rw', garden, task, async () => {
      const existing = await this.openTask(id);
      await requireEnabledGarden(this.database, existing.gardenId);
      await task.delete(id);
    });
  }

  /** Completes an open task and records its Done entry on the task's target, dated today. */
  async complete(id: HortinisUuid, today: LocalDate): Promise<void> {
    const { garden, task, activity } = this.database;
    await this.database.transaction('rw', garden, task, activity, async () => {
      const existing = await this.openTask(id);
      await requireEnabledGarden(this.database, existing.gardenId);
      await task.put({ ...existing, completedOn: today });
      const entry: ActivityRecord = {
        id: generateUuidV7(),
        gardenId: existing.gardenId,
        kind: 'task-done',
        taskId: id,
        taskTitle: existing.title,
        date: today,
      };
      await activity.add({ ...entry, ...toTargetFields(toWorkTarget(existing)) });
    });
  }

  /** Opens a done task again and removes its Done entry. */
  async reopen(id: HortinisUuid): Promise<void> {
    const { garden, task, activity } = this.database;
    await this.database.transaction('rw', garden, task, activity, async () => {
      const existing = await task.get(id);
      if (!existing?.completedOn) {
        throw new TaskUnavailable('Task unavailable.');
      }
      await requireEnabledGarden(this.database, existing.gardenId);
      await task.put(reopened(existing));
      await activity
        .where('taskId')
        .equals(id)
        .filter(({ kind }) => kind === 'task-done')
        .delete();
    });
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
