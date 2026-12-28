import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { ActivityPersistence } from './activity-persistence';
import { GardenPersistence } from './garden-persistence';
import { PlantingPersistence, PlantingUnavailable } from './planting-persistence';
import { GardenUnavailable, SpacePersistence, SpaceUnavailable } from './space-persistence';
import { DueDatePast, TaskPersistence, TaskUnavailable } from './task-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type Planting } from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

const today = '2026-06-16' as LocalDate;
const yesterday = '2026-06-15' as LocalDate;
const tomorrow = '2026-06-17' as LocalDate;

describe('TaskPersistence', () => {
  let database: HortinisDatabase;
  let tasks: TaskPersistence;
  let gardenId: HortinisUuid;
  let bedId: HortinisUuid;
  let patioId: HortinisUuid;
  let basil: Planting;

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-tasks-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    tasks = TestBed.inject(TaskPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    bedId = (await spaces.createSpace(gardenId, { name: 'East bed' })).id;
    patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
    basil = await TestBed.inject(PlantingPersistence).add(gardenId, generateUuidV7(), {
      spaceId: patioId,
      crop: { source: 'own', name: 'Basil' },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('adds tasks once and lists open tasks with their targets named', async () => {
    const id = generateUuidV7();
    await tasks.add(
      gardenId,
      id,
      { title: 'Pinch out', due: today, target: { kind: 'planting', plantingId: basil.id } },
      today,
    );
    await tasks.add(gardenId, id, { title: 'Retried' }, today);
    await tasks.add(
      gardenId,
      generateUuidV7(),
      { title: 'Weed', target: { kind: 'space', spaceId: bedId } },
      today,
    );
    await tasks.add(gardenId, generateUuidV7(), { title: 'Fix the hose reel' }, today);

    await expect(tasks.listOpen(gardenId)).resolves.toEqual([
      {
        id,
        gardenId,
        title: 'Pinch out',
        due: today,
        target: {
          kind: 'planting',
          plantingId: basil.id,
          spaceId: patioId,
          spaceName: 'Patio container',
          crop: { source: 'own', name: 'Basil' },
        },
      },
      {
        id: expect.any(String),
        gardenId,
        title: 'Weed',
        target: { kind: 'space', spaceId: bedId, spaceName: 'East bed' },
      },
      { id: expect.any(String), gardenId, title: 'Fix the hose reel' },
    ]);
  });

  it('refuses a target of another garden, a past due date and a disabled garden', async () => {
    const gardens = TestBed.inject(GardenPersistence);
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const row = await TestBed.inject(SpacePersistence).createSpace(orchard.id, { name: 'Row' });
    const add = (input: Parameters<TaskPersistence['add']>[2]) =>
      tasks.add(orchard.id, generateUuidV7(), input, today);

    await expect(
      add({ title: 'Prune', target: { kind: 'space', spaceId: bedId } }),
    ).rejects.toBeInstanceOf(SpaceUnavailable);
    await expect(
      add({ title: 'Prune', target: { kind: 'planting', plantingId: basil.id } }),
    ).rejects.toBeInstanceOf(PlantingUnavailable);
    await expect(
      add({ title: 'Prune', due: yesterday, target: { kind: 'space', spaceId: row.id } }),
    ).rejects.toBeInstanceOf(DueDatePast);
    await gardens.disableGarden(orchard.id);
    await expect(add({ title: 'Prune' })).rejects.toBeInstanceOf(GardenUnavailable);
    await expect(database.task.count()).resolves.toBe(0);
  });

  it('keeps a stored past due date on change but refuses a newly chosen past date', async () => {
    const id = generateUuidV7();
    await tasks.add(
      gardenId,
      id,
      { title: 'Stake tomatoes', due: '2026-06-10' as LocalDate },
      '2026-06-01' as LocalDate,
    );

    await tasks.change(id, { title: 'Stake the tomatoes', due: '2026-06-10' as LocalDate }, today);
    await expect(
      tasks.change(id, { title: 'Stake the tomatoes', due: yesterday }, today),
    ).rejects.toBeInstanceOf(DueDatePast);
    await tasks.change(id, { title: 'Stake the tomatoes', due: today }, today);
    await tasks.change(id, { title: 'Stake the tomatoes' }, today);

    await expect(tasks.listOpen(gardenId)).resolves.toEqual([
      { id, gardenId, title: 'Stake the tomatoes' },
    ]);
    await expect(
      tasks.change(generateUuidV7(), { title: 'Missing' }, today),
    ).rejects.toBeInstanceOf(TaskUnavailable);
  });

  it('lists due tasks for a space and its plantings', async () => {
    const add = (
      title: string,
      due?: LocalDate,
      target?: Parameters<TaskPersistence['add']>[2]['target'],
    ) => tasks.add(gardenId, generateUuidV7(), { title, due, target }, '2026-06-01' as LocalDate);
    await add('Overdue on basil', '2026-06-10' as LocalDate, {
      kind: 'planting',
      plantingId: basil.id,
    });
    await add('Today on patio', today, { kind: 'space', spaceId: patioId });
    await add('Tomorrow on patio', tomorrow, { kind: 'space', spaceId: patioId });
    await add('Undated on patio', undefined, { kind: 'space', spaceId: patioId });
    await add('Today on bed', today, { kind: 'space', spaceId: bedId });
    await add('Today anywhere', today);

    expect((await tasks.listDueHere(gardenId, patioId, today)).map(({ title }) => title)).toEqual([
      'Overdue on basil',
      'Today on patio',
    ]);
  });

  it('completes a task with one Done entry on its target and reopens it once', async () => {
    const id = generateUuidV7();
    await tasks.add(
      gardenId,
      id,
      { title: 'Stake tomatoes', target: { kind: 'planting', plantingId: basil.id } },
      today,
    );

    await tasks.complete(gardenId, id, today);

    await expect(tasks.listOpen(gardenId)).resolves.toEqual([]);
    await expect(database.task.get(id)).resolves.toMatchObject({ completedOn: today });
    const history = await TestBed.inject(ActivityPersistence).history(gardenId);
    expect(history.find(({ type }) => type === 'activity')).toMatchObject({
      date: today,
      activity: {
        work: { kind: 'task-done', taskId: id, taskTitle: 'Stake tomatoes' },
        target: { kind: 'planting', plantingId: basil.id },
      },
      target: { kind: 'planting', spaceName: 'Patio container' },
    });
    await tasks.complete(gardenId, id, tomorrow);
    await expect(database.activity.count()).resolves.toBe(1);
    await expect(database.task.get(id)).resolves.toMatchObject({ completedOn: today });

    const put = vi.spyOn(database.task, 'put');
    await tasks.reopen(gardenId, id);
    await tasks.reopen(gardenId, id);
    expect(put).toHaveBeenCalledTimes(1);

    await expect(tasks.listOpen(gardenId)).resolves.toEqual([
      expect.objectContaining({ id, title: 'Stake tomatoes' }),
    ]);
    await expect(database.task.get(id)).resolves.not.toHaveProperty('completedOn');
    await expect(database.activity.count()).resolves.toBe(0);
  });

  it('refuses to complete or reopen a missing task or a task of another garden', async () => {
    const orchard = await TestBed.inject(GardenPersistence).createGarden({ name: 'Orchard' });
    const id = generateUuidV7();
    await tasks.add(gardenId, id, { title: 'Weed' }, today);

    for (const [garden, task] of [
      [orchard.id, id],
      [gardenId, generateUuidV7()],
    ] as const) {
      await expect(tasks.complete(garden, task, today)).rejects.toBeInstanceOf(TaskUnavailable);
      await expect(tasks.reopen(garden, task)).rejects.toBeInstanceOf(TaskUnavailable);
    }
    await expect(database.activity.count()).resolves.toBe(0);
  });

  it('records a Done entry without a target for a task without one', async () => {
    const id = generateUuidV7();
    await tasks.add(gardenId, id, { title: 'Buy seed potatoes' }, today);

    await tasks.complete(gardenId, id, today);

    const [entry] = await database.activity.toArray();
    expect(entry).toEqual({
      id: expect.any(String),
      gardenId,
      kind: 'task-done',
      taskId: id,
      taskTitle: 'Buy seed potatoes',
      date: today,
    });
  });

  it('deletes open tasks only', async () => {
    const open = generateUuidV7();
    const done = generateUuidV7();
    await tasks.add(gardenId, open, { title: 'Weed' }, today);
    await tasks.add(gardenId, done, { title: 'Water' }, today);
    await tasks.complete(gardenId, done, today);

    await tasks.delete(open);

    await expect(database.task.get(open)).resolves.toBeUndefined();
    await expect(tasks.delete(open)).rejects.toBeInstanceOf(TaskUnavailable);
    await expect(tasks.delete(done)).rejects.toBeInstanceOf(TaskUnavailable);
  });

  it('tells whether a garden has tasks, open or done', async () => {
    const other = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Allotment' })).id;
    await expect(tasks.hasTasks(gardenId)).resolves.toBe(false);

    const id = generateUuidV7();
    await tasks.add(gardenId, id, { title: 'Weed' }, today);
    await expect(tasks.hasTasks(gardenId)).resolves.toBe(true);
    await expect(tasks.hasTasks(other)).resolves.toBe(false);

    await tasks.complete(gardenId, id, today);
    await expect(tasks.hasTasks(gardenId)).resolves.toBe(true);
  });

  it('keeps the last day of a task until its due date passes it', async () => {
    const id = generateUuidV7();
    await database.task.add({ id, gardenId, title: 'Sow', due: today, until: tomorrow });
    await expect(tasks.listOpen(gardenId)).resolves.toMatchObject([{ until: tomorrow }]);

    await tasks.change(id, { title: 'Sow indoors', due: tomorrow }, today);
    await expect(tasks.listOpen(gardenId)).resolves.toMatchObject([
      { title: 'Sow indoors', until: tomorrow },
    ]);
    await tasks.change(id, { title: 'Sow indoors' }, today);
    await expect(tasks.listOpen(gardenId)).resolves.toMatchObject([{ until: tomorrow }]);

    await tasks.change(id, { title: 'Sow', due: '2026-06-18' as LocalDate }, today);
    expect((await tasks.listOpen(gardenId))[0]).not.toHaveProperty('until');
  });
});
