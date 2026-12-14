import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { requireEnabledGarden } from './activity-target';
import { type ForecastRecord } from './forecast-record';
import { PlantingUnavailable } from './planting-persistence';
import { toPlantName } from './planting-record';
import { TaskUnavailable } from './task-persistence';
import { type PlantingTargetDetails } from '../../features/activity';
import {
  type Forecast,
  type GardenForecast,
  type PrecautionCopy,
  type PrecautionTask,
  type Warning,
} from '../../features/forecast';
import { precautionKey } from '../../features/forecast/forecast.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The garden's forecast is not the one a precaution task was asked for. */
export class ForecastChanged extends Error {}

/** A precaution task to add for a planting under a warning of the garden's forecast. */
export interface PrecautionTaskInput {
  /** The forecast the task is added from; it must still be the garden's forecast. */
  forecast: Forecast;
  plantingId: HortinisUuid;
  warning: Warning;
  taskId: HortinisUuid;
  title: string;
  due: LocalDate;
  copy: PrecautionCopy;
}

/** A precaution task's ID and its due date now; the gardener may have cleared it. */
export interface AddedPrecautionTask {
  taskId: HortinisUuid;
  due?: LocalDate;
}

function toForecast(record: ForecastRecord): Forecast {
  return {
    gardenId: record.gardenId,
    date: record.date as LocalDate,
    low: record.low,
    high: record.high,
    enteredOn: record.enteredOn as LocalDate,
    source: 'gardener',
  };
}

function sameForecast(record: ForecastRecord | undefined, forecast: Forecast): boolean {
  return (
    record?.date === forecast.date &&
    record.low === forecast.low &&
    record.high === forecast.high &&
    record.enteredOn === forecast.enteredOn
  );
}

/**
 * A garden's forecast and its precaution tasks (ADR-0025). A precaution row goes with its
 * task: they are written and deleted together.
 */
@Service()
export class ForecastPersistence {
  private readonly database = inject(HortinisDatabase);

  /** Replaces the garden's forecast. */
  async save(forecast: Forecast): Promise<void> {
    const { garden } = this.database;
    await this.database.transaction('rw', garden, this.database.forecast, async () => {
      await requireEnabledGarden(this.database, forecast.gardenId);
      await this.database.forecast.put({
        gardenId: forecast.gardenId,
        date: forecast.date,
        low: forecast.low,
        high: forecast.high,
        enteredOn: forecast.enteredOn,
      });
    });
  }

  /** The garden's forecast, if any: a plain read for commands. */
  async get(gardenId: HortinisUuid): Promise<Forecast | undefined> {
    const record = await this.database.forecast.get(gardenId);
    return record && toForecast(record);
  }

  /**
   * What the garden's forecast evaluation reads: its forecast, its plantings not cleared by
   * space then creation order, and its precaution rows with their task's due date and done state.
   */
  async listGarden(gardenId: HortinisUuid): Promise<GardenForecast> {
    const [record, spaces, plantings, precautions] = await Promise.all([
      this.database.forecast.get(gardenId),
      this.database.space.where('gardenId').equals(gardenId).sortBy('id'),
      this.database.planting
        .where('gardenId')
        .equals(gardenId)
        .filter(({ clearedOn }) => !clearedOn)
        .sortBy('id'),
      this.database.precaution.where('gardenId').equals(gardenId).toArray(),
    ]);
    const tasks = await this.database.task.bulkGet(precautions.map(({ taskId }) => taskId));
    const result: GardenForecast = {
      plantings: spaces.flatMap((space) =>
        plantings
          .filter(({ spaceId }) => spaceId === space.id)
          .map((planting) => {
            const target: PlantingTargetDetails = {
              kind: 'planting',
              plantingId: planting.id,
              spaceId: space.id,
              spaceName: space.name,
              crop: toPlantName(planting.crop),
            };
            if (planting.variety) {
              target.variety = toPlantName(planting.variety);
            }
            return target;
          }),
      ),
      precautions: precautions.flatMap((precaution, index) => {
        const task = tasks[index];
        if (!task) {
          return [];
        }
        const state: PrecautionTask = {
          id: precaution.id,
          plantingId: precaution.plantingId,
          warning: precaution.warning,
          date: precaution.date as LocalDate,
          taskId: precaution.taskId,
          done: task.completedOn !== undefined,
        };
        if (task.due) {
          state.due = task.due as LocalDate;
        }
        return [state];
      }),
    };
    if (record) {
      result.forecast = toForecast(record);
    }
    return result;
  }

  /**
   * The task already added under a precaution key of the garden, with its due date now; a
   * plain read for commands.
   */
  async addedTask(gardenId: HortinisUuid, id: string): Promise<AddedPrecautionTask | undefined> {
    return this.database.transaction('r', this.database.task, this.database.precaution, () =>
      this.added(gardenId, id),
    );
  }

  /**
   * Adds a precaution task and its precaution row in one transaction. When the key is taken,
   * returns the task already added for it, so a retry or a second tab never adds a second
   * one. Otherwise the task ID must be new, the planting must belong to the garden and the
   * garden's forecast must still be the one given.
   */
  async addTask(input: PrecautionTaskInput): Promise<AddedPrecautionTask> {
    const { gardenId, date } = input.forecast;
    const id = precautionKey(gardenId, input.plantingId, input.warning, date);
    const { garden, planting, forecast, task, precaution } = this.database;
    return this.database.transaction(
      'rw',
      [garden, planting, forecast, task, precaution],
      async () => {
        const existing = await this.added(gardenId, id);
        if (existing) {
          return existing;
        }
        if (await task.get(input.taskId)) {
          throw new TaskUnavailable('Task ID taken.');
        }
        await requireEnabledGarden(this.database, gardenId);
        const target = await planting.get(input.plantingId);
        if (target?.gardenId !== gardenId || target.clearedOn) {
          throw new PlantingUnavailable('Planting unavailable.');
        }
        if (!sameForecast(await forecast.get(gardenId), input.forecast)) {
          throw new ForecastChanged('Forecast changed.');
        }
        await task.add({
          id: input.taskId,
          gardenId,
          title: input.title,
          due: input.due,
          plantingId: input.plantingId,
          precautionId: id,
        });
        // A row whose task is gone frees its key: `put` replaces it.
        await precaution.put({
          id,
          gardenId,
          plantingId: input.plantingId,
          warning: input.warning,
          date,
          taskId: input.taskId,
          copy: input.copy,
        });
        return { taskId: input.taskId, due: input.due };
      },
    );
  }

  /** The task under a precaution key of the garden. Call inside a transaction. */
  private async added(
    gardenId: HortinisUuid,
    id: string,
  ): Promise<AddedPrecautionTask | undefined> {
    const record = await this.database.precaution.get(id);
    const added = record?.gardenId === gardenId && (await this.database.task.get(record.taskId));
    if (!added) {
      return undefined;
    }
    return added.due ? { taskId: added.id, due: added.due as LocalDate } : { taskId: added.id };
  }

  /** Undoes `addTask`: deletes the open task and its precaution row, which frees the key. */
  async undoAdd(gardenId: HortinisUuid, precautionId: string, taskId: HortinisUuid) {
    const { garden, task, precaution } = this.database;
    await this.database.transaction('rw', garden, task, precaution, async () => {
      await requireEnabledGarden(this.database, gardenId);
      const record = await precaution.get(precautionId);
      const added = await task.get(taskId);
      if (
        record?.gardenId !== gardenId ||
        record.taskId !== taskId ||
        !added ||
        added.completedOn
      ) {
        throw new TaskUnavailable('Task unavailable.');
      }
      await task.delete(taskId);
      await precaution.delete(precautionId);
    });
  }

  /** The saved copy of a garden's precaution task; `undefined` for any other task. */
  async forTask(gardenId: HortinisUuid, taskId: HortinisUuid): Promise<PrecautionCopy | undefined> {
    const task = await this.database.task.get(taskId);
    if (task?.gardenId !== gardenId || !task.precautionId) {
      return undefined;
    }
    return (await this.database.precaution.get(task.precautionId))?.copy;
  }
}
