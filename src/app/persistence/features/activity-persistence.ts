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
import { reopened, TaskUnavailable } from './task-persistence';
import { type Activity, type HistoryEntry, type Work } from '../../features/activity';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The history entry belongs to another garden. */
export class EntryUnavailable extends Error {}

function toWork(record: ActivityRecord): Work {
  switch (record.kind) {
    case 'watering':
      return record.litres === undefined
        ? { kind: 'watering' }
        : { kind: 'watering', litres: record.litres };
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

function toActivity(record: ActivityRecord): Activity {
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
  return activity;
}

function toRecord(activity: Activity): ActivityRecord {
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
  if (work.kind === 'watering' && work.litres !== undefined) {
    record.litres = work.litres;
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

  /** A garden's activities and its plantings' Sown or Planted entries, targets named. */
  async history(gardenId: HortinisUuid): Promise<HistoryEntry[]> {
    const [records, names] = await Promise.all([
      this.database.activity.where('gardenId').equals(gardenId).toArray(),
      targetNames(this.database, gardenId),
    ]);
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
    const starts = names.plantings.map((planting): HistoryEntry => ({
      type: 'planting-start',
      id: planting.id,
      date: planting.date as LocalDate,
      start: planting.start,
      target: names.plantingDetails(planting),
    }));
    return [...activities, ...starts];
  }

  /** Records an activity once: a retry with the same ID succeeds without writing again. */
  async log(activity: Activity): Promise<void> {
    const { garden, space, planting } = this.database;
    await this.database.transaction(
      'rw',
      garden,
      space,
      planting,
      this.database.activity,
      async () => {
        if (await this.database.activity.get(activity.id)) {
          return;
        }
        await requireEnabledGarden(this.database, activity.gardenId);
        await requireTarget(this.database, activity.gardenId, activity.target);
        await this.database.activity.add(toRecord(activity));
      },
    );
  }

  /**
   * Deletes an entry; Undo restores the activity its history entry shows. Deleting a Done
   * entry opens its task again. An entry that is already gone stays gone.
   */
  async delete(gardenId: HortinisUuid, id: HortinisUuid): Promise<void> {
    const { garden, task, activity } = this.database;
    await this.database.transaction('rw', garden, task, activity, async () => {
      const record = await activity.get(id);
      if (record && record.gardenId !== gardenId) {
        throw new EntryUnavailable('Entry unavailable.');
      }
      await requireEnabledGarden(this.database, gardenId);
      if (!record) {
        return;
      }
      const done = record.taskId && (await task.get(record.taskId));
      if (record.kind === 'task-done' && done) {
        await task.put(reopened(done));
      }
      await activity.delete(id);
    });
  }

  /**
   * Puts a deleted entry back. A Done entry completes its task again on the entry's day and
   * takes the task's current title and target, so the entry and its task always match.
   */
  async restore(entry: Activity): Promise<void> {
    const { garden, space, planting, task, activity } = this.database;
    await this.database.transaction('rw', garden, space, planting, task, activity, async () => {
      if (await activity.get(entry.id)) {
        return;
      }
      await requireEnabledGarden(this.database, entry.gardenId);
      let restored = entry;
      if (entry.work.kind === 'task-done') {
        const done = await task.get(entry.work.taskId);
        if (done?.gardenId !== entry.gardenId || done.completedOn) {
          throw new TaskUnavailable('Task unavailable.');
        }
        await task.put({ ...done, completedOn: entry.date });
        restored = {
          ...entry,
          work: { ...entry.work, taskTitle: done.title },
          target: toWorkTarget(done),
        };
      }
      await requireTarget(this.database, restored.gardenId, restored.target);
      await activity.add(toRecord(restored));
    });
  }
}
