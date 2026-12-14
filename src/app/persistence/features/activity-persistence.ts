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
import {
  afterCheckDeleted,
  afterCheckRestored,
  settleByWatering,
  unsettleByWatering,
} from './suggestion-links';
import { reopened, TaskUnavailable } from './task-persistence';
import { type Activity, type HistoryEntry, type Work } from '../../features/activity';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The history entry belongs to another garden. */
export class EntryUnavailable extends Error {}

function toWork(record: ActivityRecord): Work {
  switch (record.kind) {
    case 'watering': {
      const work: Work = { kind: 'watering' };
      if (record.litres !== undefined) {
        work.litres = record.litres;
      }
      if (record.taskId) {
        work.task = { id: record.taskId, title: record.taskTitle ?? '' };
      }
      return work;
    }
    case 'check':
      return record.check === 'emergence'
        ? {
            kind: 'check',
            check: 'emergence',
            observation: record.observation === 'nothing' ? 'nothing' : 'came-up',
          }
        : {
            kind: 'check',
            check: 'watering',
            observation: record.observation === 'moist' ? 'moist' : 'dry',
          };
    case 'other':
      return { kind: 'other', name: record.name ?? '' };
    case 'task-done':
      return {
        kind: 'task-done',
        taskId: record.taskId as HortinisUuid,
        taskTitle: record.taskTitle ?? '',
      };
    default:
      return { kind: record.kind };
  }
}

export function toActivity(record: ActivityRecord): Activity {
  const activity: Activity = {
    id: record.id,
    gardenId: record.gardenId,
    work: toWork(record),
    date: record.date as LocalDate,
  };
  const target = toWorkTarget(record);
  if (target) {
    activity.target = target;
  }
  if (record.note !== undefined) {
    activity.note = record.note;
  }
  if (record.suggestionId !== undefined) {
    activity.suggestionId = record.suggestionId;
  }
  return activity;
}

export function toActivityRecord(activity: Activity): ActivityRecord {
  const { work } = activity;
  const record: ActivityRecord = {
    id: activity.id,
    gardenId: activity.gardenId,
    kind: work.kind,
    date: activity.date,
    ...toTargetFields(activity.target),
  };
  if (activity.note !== undefined) {
    record.note = activity.note;
  }
  if (activity.suggestionId !== undefined) {
    record.suggestionId = activity.suggestionId;
  }
  if (work.kind === 'watering' && work.litres !== undefined) {
    record.litres = work.litres;
  }
  if (work.kind === 'watering' && work.task) {
    record.taskId = work.task.id;
    record.taskTitle = work.task.title;
  }
  if (work.kind === 'check') {
    record.check = work.check;
    record.observation = work.observation;
  }
  if (work.kind === 'other') {
    record.name = work.name;
  }
  if (work.kind === 'task-done') {
    record.taskId = work.taskId;
    record.taskTitle = work.taskTitle;
  }
  return record;
}

@Service()
export class ActivityPersistence {
  private readonly database = inject(HortinisDatabase);

  /**
   * A garden's activities, checks included, and its plantings' Sown or Planted entries, each
   * naming the crop project that recorded it, and Cleared entries.
   */
  async history(gardenId: HortinisUuid): Promise<HistoryEntry[]> {
    const [records, names, projects] = await Promise.all([
      this.database.activity.where('gardenId').equals(gardenId).toArray(),
      targetNames(this.database, gardenId),
      this.database.cropProject.where('gardenId').equals(gardenId).toArray(),
    ]);
    const recordedBy = new Map(
      projects.flatMap(({ id, plantingId }) => (plantingId ? [[plantingId, id] as const] : [])),
    );
    const activities = records.map((record): HistoryEntry => {
      const entry: HistoryEntry = {
        type: 'activity',
        id: record.id,
        date: record.date as LocalDate,
        activity: toActivity(record),
      };
      const target = names.details(record);
      if (target) {
        entry.target = target;
      }
      return entry;
    });
    const plantings = names.plantings.flatMap((planting): HistoryEntry[] => {
      const target = names.plantingDetails(planting);
      const start: HistoryEntry = {
        type: 'planting-start',
        id: planting.id,
        date: planting.date as LocalDate,
        start: planting.start,
        target,
      };
      const projectId = recordedBy.get(planting.id);
      if (projectId) {
        start.projectId = projectId;
      }
      return planting.clearedOn && planting.clearedEntryId
        ? [
            start,
            {
              type: 'planting-cleared',
              id: planting.clearedEntryId,
              date: planting.clearedOn as LocalDate,
              target,
            },
          ]
        : [start];
    });
    return [...activities, ...plantings];
  }

  /**
   * Records an activity once: a retry with the same ID succeeds without writing again. A
   * watering settles the open watering suggestions it answers.
   */
  async log(activity: Activity): Promise<void> {
    const { garden, space, planting, task, suggestion } = this.database;
    await this.database.transaction(
      'rw',
      [garden, space, planting, task, this.database.activity, suggestion],
      async () => {
        if (await this.database.activity.get(activity.id)) {
          return;
        }
        await requireEnabledGarden(this.database, activity.gardenId);
        await requireTarget(this.database, activity.gardenId, activity.target, true);
        const record = toActivityRecord(activity);
        await this.database.activity.add(record);
        await settleByWatering(this.database, record);
      },
    );
  }

  /**
   * Deletes an entry; Undo restores the activity its history entry shows. Deleting a Done
   * entry, or the Watering entry of a suggested task, opens its task again. Deleting a
   * watering undoes what it settled; deleting the last Dry check of an unanswered suggestion
   * closes it. An entry that is already gone stays gone.
   */
  async delete(gardenId: HortinisUuid, id: HortinisUuid): Promise<void> {
    const { garden, planting, task, activity, suggestion } = this.database;
    await this.database.transaction(
      'rw',
      [garden, planting, task, activity, suggestion],
      async () => {
        const record = await activity.get(id);
        if (record && record.gardenId !== gardenId) {
          throw new EntryUnavailable('Entry unavailable.');
        }
        await requireEnabledGarden(this.database, gardenId);
        if (!record) {
          return;
        }
        const done = record.taskId && (await task.get(record.taskId));
        if ((record.kind === 'task-done' || record.kind === 'watering') && done) {
          await task.put(reopened(done));
        }
        await activity.delete(id);
        if (record.kind === 'watering') {
          await unsettleByWatering(this.database, record);
        }
        if (record.kind === 'check') {
          await afterCheckDeleted(this.database, record);
        }
      },
    );
  }

  /**
   * Puts a deleted entry back. A Done entry completes its task again on the entry's day and
   * takes the task's current title and target, so the entry and its task always match.
   */
  async restore(entry: Activity): Promise<void> {
    const { garden, space, planting, task, activity, suggestion } = this.database;
    const tables = [garden, space, planting, task, activity, suggestion];
    await this.database.transaction('rw', tables, async () => {
      if (await activity.get(entry.id)) {
        return;
      }
      await requireEnabledGarden(this.database, entry.gardenId);
      let restored = entry;
      const work = entry.work;
      const taskId =
        work.kind === 'task-done'
          ? work.taskId
          : work.kind === 'watering'
            ? work.task?.id
            : undefined;
      if (taskId) {
        const done = await task.get(taskId);
        if (done?.gardenId !== entry.gardenId || done.completedOn) {
          throw new TaskUnavailable('Task unavailable.');
        }
        await task.put({ ...done, completedOn: entry.date });
        const title = done.title;
        restored = {
          ...entry,
          work:
            work.kind === 'task-done'
              ? { ...work, taskTitle: title }
              : work.kind === 'watering'
                ? { ...work, task: { id: taskId, title } }
                : work,
          target: toWorkTarget(done),
        };
      }
      await requireTarget(this.database, restored.gardenId, restored.target);
      const record = toActivityRecord(restored);
      await activity.add(record);
      await settleByWatering(this.database, record);
      if (record.kind === 'check') {
        await afterCheckRestored(this.database, record);
      }
    });
  }
}
