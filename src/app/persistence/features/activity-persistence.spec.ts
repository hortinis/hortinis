import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { ActivityPersistence, EntryUnavailable } from './activity-persistence';
import { GardenPersistence } from './garden-persistence';
import { PlantingPersistence, PlantingUnavailable } from './planting-persistence';
import { GardenUnavailable, SpacePersistence, SpaceUnavailable } from './space-persistence';
import { TaskPersistence, TaskUnavailable } from './task-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type Activity } from '../../features/activity';
import { type Planting } from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

const today = '2026-06-16' as LocalDate;

describe('ActivityPersistence', () => {
  let database: HortinisDatabase;
  let activities: ActivityPersistence;
  let tasks: TaskPersistence;
  let gardenId: HortinisUuid;
  let spiralId: HortinisUuid;
  let patioId: HortinisUuid;
  let patioBasil: Planting;
  let spiralBasil: Planting;

  const watering = (plantingId: HortinisUuid, litres?: number): Activity => ({
    id: generateUuidV7(),
    gardenId,
    work: litres === undefined ? { kind: 'watering' } : { kind: 'watering', litres },
    target: { kind: 'planting', plantingId },
    date: today,
  });

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-activities-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    activities = TestBed.inject(ActivityPersistence);
    tasks = TestBed.inject(TaskPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    const plantings = TestBed.inject(PlantingPersistence);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
    spiralId = (await spaces.createSpace(gardenId, { name: 'Herb spiral' })).id;
    const basil = {
      crop: {
        source: 'catalog',
        subjectId: 'basil',
        release: '1.0.0',
        names: { en: 'Basil', fr: 'Basilic' },
      },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    } as const;
    patioBasil = await plantings.add(gardenId, generateUuidV7(), { ...basil, spaceId: patioId });
    spiralBasil = await plantings.add(gardenId, generateUuidV7(), {
      ...basil,
      spaceId: spiralId,
      start: 'planted',
      date: '2026-05-28' as LocalDate,
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it("logs work on one of two Basil plantings and leaves the other's history alone", async () => {
    const entry = { ...watering(patioBasil.id, 2), note: 'Soil was dry 3 cm down' };

    await activities.log(entry);
    await activities.log({ ...entry, work: { kind: 'weeding' } });

    const history = await activities.history(gardenId);
    expect(history.filter(({ type }) => type === 'activity')).toEqual([
      {
        type: 'activity',
        id: entry.id,
        date: today,
        activity: entry,
        target: {
          kind: 'planting',
          plantingId: patioBasil.id,
          spaceId: patioId,
          spaceName: 'Patio container',
          crop: patioBasil.crop,
        },
      },
    ]);
    expect(
      history.filter(
        ({ target }) => target?.kind === 'planting' && target.plantingId === spiralBasil.id,
      ),
    ).toEqual([
      {
        type: 'planting-start',
        id: spiralBasil.id,
        date: '2026-05-28',
        start: 'planted',
        target: expect.objectContaining({ spaceName: 'Herb spiral' }),
      },
    ]);
  });

  it('stores each kind of work and names a space target', async () => {
    const space = { kind: 'space', spaceId: spiralId } as const;
    const logged: Activity[] = [
      { id: generateUuidV7(), gardenId, work: { kind: 'weeding' }, target: space, date: today },
      { id: generateUuidV7(), gardenId, work: { kind: 'feeding' }, target: space, date: today },
      { id: generateUuidV7(), gardenId, work: { kind: 'harvest' }, target: space, date: today },
      {
        id: generateUuidV7(),
        gardenId,
        work: { kind: 'other', name: 'Mulching' },
        target: space,
        date: today,
      },
      watering(patioBasil.id),
    ];
    for (const entry of logged) {
      await activities.log(entry);
    }

    const history = await activities.history(gardenId);
    expect(history.flatMap((entry) => (entry.type === 'activity' ? [entry.activity] : []))).toEqual(
      logged,
    );
    expect(history[0]?.target).toEqual({
      kind: 'space',
      spaceId: spiralId,
      spaceName: 'Herb spiral',
    });
  });

  it('refuses work in a disabled garden or on a target of another garden', async () => {
    const gardens = TestBed.inject(GardenPersistence);
    const orchard = await gardens.createGarden({ name: 'Orchard' });

    await expect(
      activities.log({ ...watering(patioBasil.id), gardenId: orchard.id }),
    ).rejects.toBeInstanceOf(PlantingUnavailable);
    await expect(
      activities.log({
        ...watering(patioBasil.id),
        gardenId: orchard.id,
        target: { kind: 'space', spaceId: patioId },
      }),
    ).rejects.toBeInstanceOf(SpaceUnavailable);
    await gardens.disableGarden(gardenId);
    await expect(activities.log(watering(patioBasil.id))).rejects.toBeInstanceOf(GardenUnavailable);
    await expect(database.activity.count()).resolves.toBe(0);
  });

  it('writes once when work is logged again with the same ID', async () => {
    const entry = watering(patioBasil.id, 2);

    await activities.log(entry);
    await activities.log({ ...entry, work: { kind: 'watering', litres: 3 } });

    await expect(database.activity.toArray()).resolves.toEqual([
      expect.objectContaining({ id: entry.id, litres: 2 }),
    ]);
  });

  it('deletes an entry and restores it for Undo', async () => {
    const entry = watering(patioBasil.id, 0.5);
    await activities.log(entry);

    await expect(activities.delete(entry.id)).resolves.toEqual(entry);
    await expect(database.activity.count()).resolves.toBe(0);
    await expect(activities.delete(entry.id)).rejects.toBeInstanceOf(EntryUnavailable);

    await activities.restore(entry);
    await activities.restore(entry);

    await expect(database.activity.toArray()).resolves.toEqual([
      expect.objectContaining({ id: entry.id, litres: 0.5 }),
    ]);
  });

  it('reopens the task of a deleted Done entry and completes it again on restore', async () => {
    const taskId = generateUuidV7();
    await tasks.add(
      gardenId,
      taskId,
      { title: 'Thin the lettuce', target: { kind: 'space', spaceId: patioId } },
      today,
    );
    await tasks.complete(taskId, today);
    const [done] = await database.activity.toArray();

    const deleted = await activities.delete(done!.id);

    expect(deleted.work).toEqual({ kind: 'task-done', taskId, taskTitle: 'Thin the lettuce' });
    await expect(tasks.listOpen(gardenId)).resolves.toEqual([
      expect.objectContaining({ id: taskId }),
    ]);

    await activities.restore(deleted);

    await expect(tasks.listOpen(gardenId)).resolves.toEqual([]);
    await expect(database.task.get(taskId)).resolves.toMatchObject({ completedOn: today });
    await expect(database.activity.count()).resolves.toBe(1);
  });

  it('refuses to restore a Done entry whose task was deleted or completed again', async () => {
    const taskId = generateUuidV7();
    await tasks.add(gardenId, taskId, { title: 'Feed tomatoes' }, today);
    await tasks.complete(taskId, today);
    const deleted = await activities.delete((await database.activity.toArray())[0]!.id);

    await tasks.complete(taskId, today);
    await expect(activities.restore(deleted)).rejects.toBeInstanceOf(TaskUnavailable);

    await tasks.reopen(taskId);
    await tasks.delete(taskId);
    await expect(activities.restore(deleted)).rejects.toBeInstanceOf(TaskUnavailable);
    await expect(database.activity.count()).resolves.toBe(0);
  });
});
