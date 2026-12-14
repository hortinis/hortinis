import 'fake-indexeddb/auto';
import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ForecastChanged,
  ForecastPersistence,
  type PrecautionTaskInput,
} from './forecast-persistence';
import { GardenPersistence } from './garden-persistence';
import { PlantingPersistence, PlantingUnavailable } from './planting-persistence';
import { GardenUnavailable, SpacePersistence } from './space-persistence';
import { TaskPersistence, TaskUnavailable } from './task-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type Forecast, type PrecautionCopy } from '../../features/forecast';
import { precautionKey } from '../../features/forecast/forecast.rule';
import { type Planting } from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

const today = '2026-05-05' as LocalDate;
const tomorrow = '2026-05-06' as LocalDate;

describe('ForecastPersistence', () => {
  let database: HortinisDatabase;
  let forecasts: ForecastPersistence;
  let tasks: TaskPersistence;
  let gardenId: HortinisUuid;
  let otherGardenId: HortinisUuid;
  let bedId: HortinisUuid;
  let patioId: HortinisUuid;
  let courgette: Planting;
  let tomato: Planting;
  let otherPlanting: Planting;

  const forecast = (overrides: Partial<Forecast> = {}): Forecast => ({
    gardenId,
    date: tomorrow,
    low: -2,
    high: 13,
    enteredOn: today,
    source: 'gardener',
    ...overrides,
  });

  const copy: PrecautionCopy = {
    warning: 'frost',
    threshold: 0,
    due: today,
    forecast: { date: tomorrow, low: -2, high: 13, enteredOn: today },
    planting: { crop: { source: 'own', name: 'Courgette' } },
    frost: { kind: 'not-known', reason: 'own-crop' },
    savedOn: today,
  };

  const input = (overrides: Partial<PrecautionTaskInput> = {}): PrecautionTaskInput => ({
    forecast: forecast(),
    plantingId: courgette.id,
    warning: 'frost',
    taskId: generateUuidV7(),
    title: 'Protect from frost: Courgette',
    due: today,
    copy,
    ...overrides,
  });

  async function addPlanting(garden: HortinisUuid, spaceId: HortinisUuid, name: string) {
    return TestBed.inject(PlantingPersistence).add(garden, generateUuidV7(), {
      spaceId,
      crop: { source: 'own', name },
      start: 'planted',
      date: '2026-04-28' as LocalDate,
    });
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-forecasts-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    forecasts = TestBed.inject(ForecastPersistence);
    tasks = TestBed.inject(TaskPersistence);
    const gardens = TestBed.inject(GardenPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    gardenId = (await gardens.createGarden({ name: 'Home' })).id;
    bedId = (await spaces.createSpace(gardenId, { name: 'East bed' })).id;
    patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
    tomato = await addPlanting(gardenId, patioId, 'Tomato');
    courgette = await addPlanting(gardenId, bedId, 'Courgette');
    otherGardenId = (await gardens.createGarden({ name: 'Allotment' })).id;
    const plot = await spaces.createSpace(otherGardenId, { name: 'Plot' });
    otherPlanting = await addPlanting(otherGardenId, plot.id, 'Courgette');
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  describe('save', () => {
    it('replaces the garden’s forecast and keeps each garden’s own', async () => {
      await forecasts.save(forecast());
      await forecasts.save(forecast({ date: '2026-05-07' as LocalDate, low: 1, high: 33 }));
      await forecasts.save(forecast({ gardenId: otherGardenId, low: 5, high: 20 }));

      await expect(forecasts.get(gardenId)).resolves.toEqual(
        forecast({ date: '2026-05-07' as LocalDate, low: 1, high: 33 }),
      );
      await expect(forecasts.get(otherGardenId)).resolves.toMatchObject({ low: 5, high: 20 });
      await expect(database.forecast.count()).resolves.toBe(2);
    });

    it('refuses a disabled garden', async () => {
      await TestBed.inject(GardenPersistence).disableGarden(otherGardenId);

      await expect(forecasts.save(forecast({ gardenId: otherGardenId }))).rejects.toBeInstanceOf(
        GardenUnavailable,
      );
    });
  });

  describe('listGarden', () => {
    it('lists the plantings by space, then creation order', async () => {
      const read = await forecasts.listGarden(gardenId);

      expect(read.forecast).toBeUndefined();
      expect(read.plantings).toEqual([
        {
          kind: 'planting',
          plantingId: courgette.id,
          spaceId: bedId,
          spaceName: 'East bed',
          crop: { source: 'own', name: 'Courgette' },
        },
        {
          kind: 'planting',
          plantingId: tomato.id,
          spaceId: patioId,
          spaceName: 'Patio container',
          crop: { source: 'own', name: 'Tomato' },
        },
      ]);
      expect(read.precautions).toEqual([]);
    });

    it('lists the precautions with their task’s due date and done state', async () => {
      await forecasts.save(forecast());
      const taskId = generateUuidV7();
      await forecasts.addTask(input({ taskId }));
      await tasks.complete(gardenId, taskId, today);

      const read = await forecasts.listGarden(gardenId);

      expect(read.forecast).toEqual(forecast());
      expect(read.precautions).toEqual([
        {
          id: precautionKey(gardenId, courgette.id, 'frost', tomorrow),
          plantingId: courgette.id,
          warning: 'frost',
          date: tomorrow,
          taskId,
          due: today,
          done: true,
        },
      ]);
    });
  });

  describe('addTask', () => {
    beforeEach(() => forecasts.save(forecast()));

    it('adds the task and its precaution in one write', async () => {
      const taskId = generateUuidV7();

      await expect(forecasts.addTask(input({ taskId }))).resolves.toMatchObject({ taskId });

      const id = precautionKey(gardenId, courgette.id, 'frost', tomorrow);
      await expect(database.task.toArray()).resolves.toEqual([
        {
          id: taskId,
          gardenId,
          title: 'Protect from frost: Courgette',
          due: today,
          plantingId: courgette.id,
          precautionId: id,
        },
      ]);
      await expect(database.precaution.toArray()).resolves.toEqual([
        { id, gardenId, plantingId: courgette.id, warning: 'frost', date: tomorrow, taskId, copy },
      ]);
      const [listed] = await tasks.listOpen(gardenId);
      expect(listed?.precautionId).toBe(id);
    });

    it('returns the task already added when the key is taken', async () => {
      const first = generateUuidV7();
      await forecasts.addTask(input({ taskId: first }));

      await expect(forecasts.addTask(input())).resolves.toMatchObject({ taskId: first });
      await expect(forecasts.addTask(input({ taskId: first }))).resolves.toMatchObject({
        taskId: first,
      });
      await expect(database.task.count()).resolves.toBe(1);
    });

    it('returns the stored task’s due date when the key is taken', async () => {
      const first = generateUuidV7();
      await forecasts.addTask(input({ taskId: first }));
      const key = precautionKey(gardenId, courgette.id, 'frost', tomorrow);
      const target = { kind: 'planting', plantingId: courgette.id } as const;

      await tasks.change(first, { title: 'Protect', due: tomorrow, target }, today);
      await expect(forecasts.addTask(input())).resolves.toEqual({ taskId: first, due: tomorrow });
      await expect(forecasts.addedTask(gardenId, key)).resolves.toEqual({
        taskId: first,
        due: tomorrow,
      });

      await tasks.change(first, { title: 'Protect', target }, today);
      await expect(forecasts.addTask(input())).resolves.toEqual({ taskId: first });
      await expect(forecasts.addedTask(otherGardenId, key)).resolves.toBeUndefined();
    });

    it('adds the task over a precaution row whose task is gone', async () => {
      const key = precautionKey(gardenId, courgette.id, 'frost', tomorrow);
      await database.precaution.put({
        id: key,
        gardenId,
        plantingId: courgette.id,
        warning: 'frost',
        date: tomorrow,
        taskId: generateUuidV7(),
        copy,
      });
      const taskId = generateUuidV7();

      await expect(forecasts.addTask(input({ taskId }))).resolves.toEqual({ taskId, due: today });

      await expect(database.task.toArray()).resolves.toMatchObject([
        { id: taskId, precautionId: key },
      ]);
      await expect(database.precaution.toArray()).resolves.toMatchObject([{ id: key, taskId }]);
    });

    it('refuses a task ID already used by another task', async () => {
      const taskId = generateUuidV7();
      await forecasts.addTask(input({ taskId }));
      const plain = generateUuidV7();
      await tasks.add(gardenId, plain, { title: 'Weed' }, today);

      await expect(forecasts.addTask(input({ taskId, warning: 'heat' }))).rejects.toBeInstanceOf(
        TaskUnavailable,
      );
      await expect(
        forecasts.addTask(input({ taskId: plain, plantingId: tomato.id })),
      ).rejects.toBeInstanceOf(TaskUnavailable);
      await expect(database.precaution.count()).resolves.toBe(1);
    });

    it('adds one task from two database connections', async () => {
      const otherTab = new HortinisDatabase(database.name);
      const injector = Injector.create({
        providers: [{ provide: HortinisDatabase, useValue: otherTab }],
      });
      const otherForecasts = runInInjectionContext(injector, () => new ForecastPersistence());

      const results = await Promise.all([
        forecasts.addTask(input()),
        otherForecasts.addTask(input()),
      ]);
      otherTab.close();

      expect(results[0]).toEqual(results[1]);
      await expect(database.task.count()).resolves.toBe(1);
      await expect(database.precaution.count()).resolves.toBe(1);
    });

    it('adds separate tasks per planting, warning and date', async () => {
      await forecasts.addTask(input());
      await forecasts.addTask(input({ plantingId: tomato.id }));
      await forecasts.addTask(input({ warning: 'heat' }));
      await forecasts.save(forecast({ date: '2026-05-07' as LocalDate }));
      await forecasts.addTask(input({ forecast: forecast({ date: '2026-05-07' as LocalDate }) }));

      await expect(database.task.count()).resolves.toBe(4);
    });

    it('refuses a cleared planting', async () => {
      await TestBed.inject(PlantingPersistence).setCleared(courgette.id, today);

      await expect(forecasts.addTask(input())).rejects.toBeInstanceOf(PlantingUnavailable);
    });

    it('refuses a planting of another garden', async () => {
      await expect(
        forecasts.addTask(input({ plantingId: otherPlanting.id })),
      ).rejects.toBeInstanceOf(PlantingUnavailable);
    });

    it('refuses a forecast that is no longer the garden’s', async () => {
      await forecasts.save(forecast({ low: -3 }));

      await expect(forecasts.addTask(input())).rejects.toBeInstanceOf(ForecastChanged);
      await expect(database.task.count()).resolves.toBe(0);
    });

    it('refuses a garden with no forecast', async () => {
      await expect(
        forecasts.addTask(
          input({ forecast: forecast({ gardenId: otherGardenId }), plantingId: otherPlanting.id }),
        ),
      ).rejects.toBeInstanceOf(ForecastChanged);
    });
  });

  describe('undoAdd and task links', () => {
    let taskId: HortinisUuid;
    const id = () => precautionKey(gardenId, courgette.id, 'frost', tomorrow);

    beforeEach(async () => {
      await forecasts.save(forecast());
      taskId = generateUuidV7();
      await forecasts.addTask(input({ taskId }));
    });

    it('undoes an add, which frees the key', async () => {
      await forecasts.undoAdd(gardenId, id(), taskId);

      await expect(database.task.count()).resolves.toBe(0);
      await expect(database.precaution.count()).resolves.toBe(0);
      const again = generateUuidV7();
      await expect(forecasts.addTask(input({ taskId: again }))).resolves.toMatchObject({
        taskId: again,
      });
    });

    it('does not undo a done task, another task or another garden’s', async () => {
      await expect(forecasts.undoAdd(gardenId, id(), generateUuidV7())).rejects.toBeInstanceOf(
        TaskUnavailable,
      );
      await expect(forecasts.undoAdd(otherGardenId, id(), taskId)).rejects.toBeInstanceOf(
        TaskUnavailable,
      );
      await tasks.complete(gardenId, taskId, today);
      await expect(forecasts.undoAdd(gardenId, id(), taskId)).rejects.toBeInstanceOf(
        TaskUnavailable,
      );
      await expect(database.precaution.count()).resolves.toBe(1);
    });

    it('deletes the precaution with its task, which frees the key', async () => {
      await tasks.delete(taskId);

      await expect(database.precaution.count()).resolves.toBe(0);
      const again = generateUuidV7();
      await expect(forecasts.addTask(input({ taskId: again }))).resolves.toMatchObject({
        taskId: again,
      });
    });

    it('keeps the precaution of a done task and records a Done entry', async () => {
      await tasks.complete(gardenId, taskId, today);

      await expect(database.precaution.count()).resolves.toBe(1);
      await expect(database.activity.toArray()).resolves.toMatchObject([
        { kind: 'task-done', taskId, taskTitle: 'Protect from frost: Courgette', date: today },
      ]);
      await expect(forecasts.addTask(input())).resolves.toMatchObject({ taskId });
    });

    it('keeps the precaution when the task changes on its planting', async () => {
      await tasks.change(
        taskId,
        {
          title: 'Fleece the courgette',
          due: tomorrow,
          target: { kind: 'planting', plantingId: courgette.id },
        },
        today,
      );

      await expect(database.task.get(taskId)).resolves.toMatchObject({ precautionId: id() });
      await expect(database.precaution.count()).resolves.toBe(1);
    });

    it('frees the key when the task moves to another planting', async () => {
      await tasks.change(
        taskId,
        { title: 'Protect', target: { kind: 'planting', plantingId: tomato.id } },
        today,
      );

      const moved = await database.task.get(taskId);
      expect(moved?.precautionId).toBeUndefined();
      await expect(database.precaution.count()).resolves.toBe(0);
    });

    it('removes the precautions of a removed planting with its tasks', async () => {
      await forecasts.addTask(input({ warning: 'heat' }));
      await forecasts.addTask(input({ plantingId: tomato.id }));

      await TestBed.inject(PlantingPersistence).remove(courgette.id);

      await expect(database.precaution.toArray()).resolves.toMatchObject([
        { plantingId: tomato.id },
      ]);
      const read = await forecasts.listGarden(gardenId);
      expect(read.plantings.map(({ plantingId }) => plantingId)).toEqual([tomato.id]);
    });

    it('reads a task’s saved copy, only in its garden', async () => {
      await expect(forecasts.forTask(gardenId, taskId)).resolves.toEqual(copy);
      await expect(forecasts.forTask(otherGardenId, taskId)).resolves.toBeUndefined();
      const plain = generateUuidV7();
      await tasks.add(gardenId, plain, { title: 'Weed' }, today);
      await expect(forecasts.forTask(gardenId, plain)).resolves.toBeUndefined();
    });
  });
});
