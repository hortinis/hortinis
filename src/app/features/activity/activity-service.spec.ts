import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivityService } from './activity-service';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type LogWorkInput } from '../activity';
import { type Planting } from '../planting';
import { TaskService } from '../task/task-service';

describe('ActivityService', () => {
  let database: HortinisDatabase;
  let service: ActivityService;
  let gardenId: HortinisUuid;
  let patioId: HortinisUuid;
  let spiralId: HortinisUuid;
  let patioBasil: Planting;
  let spiralBasil: Planting;

  const watering = (plantingId: HortinisUuid, litres?: number): LogWorkInput => ({
    work: litres === undefined ? { kind: 'watering' } : { kind: 'watering', litres },
    target: { kind: 'planting', plantingId },
    date: '2026-06-16' as LocalDate,
  });

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-activity-service-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 9, 30)) },
      ],
    });
    service = TestBed.inject(ActivityService);
    const spaces = TestBed.inject(SpacePersistence);
    const plantings = TestBed.inject(PlantingPersistence);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    spiralId = (await spaces.createSpace(gardenId, { name: 'Herb spiral' })).id;
    patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
    const basil = {
      crop: { source: 'own', name: 'Basil' },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    } as const;
    spiralBasil = await plantings.add(gardenId, generateUuidV7(), { ...basil, spaceId: spiralId });
    patioBasil = await plantings.add(gardenId, generateUuidV7(), { ...basil, spaceId: patioId });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  async function settled(read: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 50 && !read(); attempt++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(read()).toBe(true);
  }

  it('logs watering on the chosen Basil only, once even when the save is retried', async () => {
    const id = generateUuidV7();

    await expect(
      service.logWork(gardenId, id, { ...watering(patioBasil.id, 2), note: '  Dry soil ' }),
    ).resolves.toEqual({ ok: true });
    await expect(service.logWork(gardenId, id, watering(patioBasil.id, 2))).resolves.toEqual({
      ok: true,
    });

    await expect(database.activity.toArray()).resolves.toEqual([
      {
        id,
        gardenId,
        kind: 'watering',
        plantingId: patioBasil.id,
        date: '2026-06-16',
        litres: 2,
        note: 'Dry soil',
      },
    ]);
    expect(spiralBasil.id).not.toBe(patioBasil.id);
  });

  it('trims the name of other work and drops a blank note', async () => {
    const id = generateUuidV7();

    await service.logWork(gardenId, id, {
      work: { kind: 'other', name: ' Mulching ' },
      target: { kind: 'space', spaceId: spiralId },
      date: '2026-06-15' as LocalDate,
      note: '   ',
    });

    await expect(database.activity.get(id)).resolves.toEqual({
      id,
      gardenId,
      kind: 'other',
      name: 'Mulching',
      spaceId: spiralId,
      date: '2026-06-15',
    });
  });

  it.each([
    [
      'other work without a name',
      { work: { kind: 'other', name: '  ' }, target: { kind: 'space', spaceId: 'missing' } },
      'other-name-blank',
    ],
    ['zero litres', { work: { kind: 'watering', litres: 0 } }, 'litres-invalid'],
    ['negative litres', { work: { kind: 'watering', litres: -1 } }, 'litres-invalid'],
    ['a date after today', { date: '2026-06-17' }, 'date-in-future'],
    ['a missing space', { target: { kind: 'space', spaceId: 'missing' } }, 'space-unavailable'],
    [
      'a missing planting',
      { target: { kind: 'planting', plantingId: 'missing' } },
      'planting-unavailable',
    ],
  ])('refuses %s', async (_, change, failure) => {
    const input = { ...watering(patioBasil.id), ...change } as LogWorkInput;

    await expect(service.logWork(gardenId, generateUuidV7(), input)).resolves.toEqual({
      ok: false,
      failure,
    });
    await expect(database.activity.count()).resolves.toBe(0);
  });

  it('reports an unavailable garden or entry', async () => {
    const id = generateUuidV7();
    await service.logWork(gardenId, id, watering(patioBasil.id));
    const orchard = await TestBed.inject(GardenPersistence).createGarden({ name: 'Orchard' });
    await expect(service.deleteEntry(orchard.id, id)).resolves.toEqual({
      ok: false,
      failure: 'entry-unavailable',
    });
    await TestBed.inject(GardenPersistence).disableGarden(gardenId);
    await expect(
      service.logWork(gardenId, generateUuidV7(), watering(patioBasil.id)),
    ).resolves.toEqual({ ok: false, failure: 'garden-unavailable' });
  });

  it('follows the history as work is logged, deleted and restored', async () => {
    const history = TestBed.runInInjectionContext(() => service.history(() => gardenId));
    await settled(() => history.value()?.length === 2);
    expect(history.value()?.map(({ type }) => type)).toEqual(['planting-start', 'planting-start']);
    const id = generateUuidV7();

    await service.logWork(gardenId, id, watering(patioBasil.id, 0.5));
    await settled(() => history.value()?.length === 3);
    const entry = history.value()?.find((item) => item.id === id);
    expect(entry?.target).toMatchObject({
      spaceName: 'Patio container',
      plantingId: patioBasil.id,
    });

    if (entry?.type !== 'activity') throw new Error('Entry not logged.');
    expect(entry.activity).toEqual({ id, gardenId, ...watering(patioBasil.id, 0.5) });
    await expect(service.deleteEntry(gardenId, id)).resolves.toEqual({ ok: true });
    await expect(service.deleteEntry(gardenId, id)).resolves.toEqual({ ok: true });
    await settled(() => history.value()?.length === 2);

    await expect(service.restoreEntry(entry.activity)).resolves.toEqual({ ok: true });
    await settled(() => history.value()?.length === 3);
  });

  it('reopens a task when its Done entry is deleted and completes it again on Undo', async () => {
    const tasks = TestBed.inject(TaskService);
    const open = TestBed.runInInjectionContext(() => tasks.openTasks(() => gardenId));
    const taskId = generateUuidV7();
    await tasks.add(gardenId, taskId, {
      title: 'Stake tomatoes',
      target: { kind: 'space', spaceId: patioId },
    });
    await tasks.complete(gardenId, taskId);
    await settled(() => open.value()?.length === 0);
    const history = TestBed.runInInjectionContext(() => service.history(() => gardenId));
    await settled(() => history.value()?.some(({ type }) => type === 'activity') === true);
    const done = history.value()?.find(({ type }) => type === 'activity');
    if (done?.type !== 'activity') throw new Error('No Done entry.');

    await expect(service.deleteEntry(gardenId, done.id)).resolves.toEqual({ ok: true });
    await settled(() => open.value()?.length === 1);

    await expect(service.restoreEntry(done.activity)).resolves.toEqual({ ok: true });
    await settled(() => open.value()?.length === 0);

    await tasks.reopen(gardenId, taskId);
    await tasks.delete(taskId);
    await expect(service.restoreEntry(done.activity)).resolves.toEqual({
      ok: false,
      failure: 'task-unavailable',
    });
  });
});
