import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TaskService } from './task-service';
import { ForecastPersistence } from '../../persistence/features/forecast-persistence';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { TaskPersistence } from '../../persistence/features/task-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type Planting } from '../planting';

describe('TaskService', () => {
  let database: HortinisDatabase;
  let service: TaskService;
  let today: ReturnType<typeof signal<LocalDate>>;
  let gardenId: HortinisUuid;
  let patioId: HortinisUuid;
  let basil: Planting;

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-task-service-${crypto.randomUUID()}`);
    today = signal('2026-06-16' as LocalDate);
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 9, 30)) },
        { provide: Today, useValue: { date: today } },
      ],
    });
    service = TestBed.inject(TaskService);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    patioId = (await TestBed.inject(SpacePersistence).createSpace(gardenId, { name: 'Patio' })).id;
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

  async function settled(read: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 50 && !read(); attempt++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(read()).toBe(true);
  }

  it('adds a task once with a trimmed title', async () => {
    const id = generateUuidV7();

    await expect(service.add(gardenId, id, { title: ' Stake tomatoes ' })).resolves.toEqual({
      ok: true,
    });
    await expect(service.add(gardenId, id, { title: 'Stake tomatoes' })).resolves.toEqual({
      ok: true,
    });

    await expect(database.task.toArray()).resolves.toEqual([
      { id, gardenId, title: 'Stake tomatoes' },
    ]);
  });

  it.each([
    ['a blank title', { title: '   ' }, 'title-blank'],
    ['a due date before today', { title: 'Weed', due: '2026-06-15' }, 'due-date-past'],
    [
      'a target in no space of the garden',
      { title: 'Weed', target: { kind: 'space', spaceId: 'missing' } },
      'space-unavailable',
    ],
    [
      'a missing planting',
      { title: 'Weed', target: { kind: 'planting', plantingId: 'missing' } },
      'planting-unavailable',
    ],
  ])('refuses %s', async (_, input, failure) => {
    await expect(
      service.add(gardenId, generateUuidV7(), input as Parameters<TaskService['add']>[2]),
    ).resolves.toEqual({ ok: false, failure });
  });

  it('reports an unavailable garden or task', async () => {
    const id = generateUuidV7();
    await service.add(gardenId, id, { title: 'Weed', due: '2026-06-16' as LocalDate });

    await expect(service.change(id, { title: '' })).resolves.toEqual({
      ok: false,
      failure: 'title-blank',
    });
    await expect(service.reopen(gardenId, id)).resolves.toEqual({ ok: true });
    await TestBed.inject(GardenPersistence).disableGarden(gardenId);
    await expect(service.complete(gardenId, id)).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
    const missing = generateUuidV7();
    for (const result of [
      service.complete(gardenId, missing),
      service.reopen(gardenId, missing),
      service.delete(missing),
    ]) {
      await expect(result).resolves.toEqual({ ok: false, failure: 'task-unavailable' });
    }
  });

  it('follows open tasks as tasks are added, completed, reopened, changed and deleted', async () => {
    const tasks = TestBed.runInInjectionContext(() => service.openTasks(() => gardenId));
    await settled(() => tasks.value()?.length === 0);
    const id = generateUuidV7();

    await service.add(gardenId, id, {
      title: 'Pinch out basil flowers',
      target: { kind: 'planting', plantingId: basil.id },
    });
    await settled(() => tasks.value()?.[0]?.target?.spaceName === 'Patio');

    await expect(service.complete(gardenId, id)).resolves.toEqual({ ok: true });
    await settled(() => tasks.value()?.length === 0);
    await expect(service.complete(gardenId, id)).resolves.toEqual({ ok: true });
    await expect(database.activity.count()).resolves.toBe(1);

    await expect(service.reopen(gardenId, id)).resolves.toEqual({ ok: true });
    await settled(() => tasks.value()?.length === 1);

    await expect(service.change(id, { title: 'Pinch out' })).resolves.toEqual({ ok: true });
    await settled(() => tasks.value()?.[0]?.title === 'Pinch out');

    await expect(service.delete(id)).resolves.toEqual({ ok: true });
    await settled(() => tasks.value()?.length === 0);
  });

  it('deletes a precaution task with its precaution, which frees its key', async () => {
    const forecasts = TestBed.inject(ForecastPersistence);
    const forecast = {
      gardenId,
      date: '2026-06-17' as LocalDate,
      low: -1,
      high: 12,
      enteredOn: '2026-06-16' as LocalDate,
      source: 'gardener' as const,
    };
    await forecasts.save(forecast);
    const input = (taskId: HortinisUuid) => ({
      forecast,
      plantingId: basil.id,
      warning: 'frost' as const,
      taskId,
      title: 'Protect from frost: Basil',
      due: '2026-06-16' as LocalDate,
      copy: {
        warning: 'frost' as const,
        threshold: 0,
        due: '2026-06-16' as LocalDate,
        forecast: { date: forecast.date, low: -1, high: 12, enteredOn: forecast.enteredOn },
        planting: { crop: basil.crop },
        savedOn: '2026-06-16' as LocalDate,
      },
    });
    const { taskId: id } = await forecasts.addTask(input(generateUuidV7()));
    const tasks = TestBed.runInInjectionContext(() => service.openTasks(() => gardenId));
    await settled(() => tasks.value()?.[0]?.precautionId !== undefined);

    await expect(service.delete(id)).resolves.toEqual({ ok: true });

    await expect(database.precaution.count()).resolves.toBe(0);
    const again = generateUuidV7();
    await expect(forecasts.addTask(input(again))).resolves.toMatchObject({ taskId: again });
  });

  it('follows the tasks due here across writes and midnight', async () => {
    const spaceId = signal<HortinisUuid | undefined>(undefined);
    const due = TestBed.runInInjectionContext(() => service.dueHere(() => gardenId, spaceId));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(due.status()).toBe('idle');
    spaceId.set(patioId);
    await settled(() => due.value()?.length === 0);

    await service.add(gardenId, generateUuidV7(), {
      title: 'Water the seedlings',
      due: '2026-06-17' as LocalDate,
      target: { kind: 'planting', plantingId: basil.id },
    });
    await service.add(gardenId, generateUuidV7(), {
      title: 'Check for slugs',
      due: '2026-06-16' as LocalDate,
      target: { kind: 'space', spaceId: patioId },
    });
    await settled(() => due.value()?.length === 1);

    today.set('2026-06-17' as LocalDate);
    await settled(() => due.value()?.length === 2);
    expect(due.value()?.map(({ title }) => title)).toEqual([
      'Water the seedlings',
      'Check for slugs',
    ]);
  });

  it('keeps a past due date on change', async () => {
    const id = generateUuidV7();
    await TestBed.inject(TaskPersistence).add(
      gardenId,
      id,
      { title: 'Stake tomatoes', due: '2026-06-10' as LocalDate },
      '2026-06-01' as LocalDate,
    );

    await expect(
      service.change(id, { title: 'Stake', due: '2026-06-10' as LocalDate }),
    ).resolves.toEqual({ ok: true });
    await expect(
      service.change(id, { title: 'Stake', due: '2026-06-11' as LocalDate }),
    ).resolves.toEqual({ ok: false, failure: 'due-date-past' });
  });

  it('tells whether a garden has tasks, open or done', async () => {
    await expect(service.hasTasks(gardenId)).resolves.toBe(false);
    const id = generateUuidV7();
    await service.add(gardenId, id, { title: 'Weed' });
    await service.complete(gardenId, id);

    await expect(service.hasTasks(gardenId)).resolves.toBe(true);
  });
});
