import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { ForecastPersistence } from '../../persistence/features/forecast-persistence';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type ForecastEvaluation, type Forecast } from '../forecast';
import { type Planting, type PlantName } from '../planting';
import { TaskService } from '../task/task-service';
import { ForecastService } from './forecast-service';

const tomorrow = '2026-05-06' as LocalDate;

const catalog = (subjectId: string, en: string): PlantName => ({
  source: 'catalog',
  subjectId,
  release: '1.0.0',
  names: { en },
});

describe('ForecastService', () => {
  let database: HortinisDatabase;
  let service: ForecastService;
  let today: ReturnType<typeof signal<LocalDate>>;
  let clock = fixedClock(new Date(2026, 4, 5, 9));
  let gardenId: HortinisUuid;
  let otherGardenId: HortinisUuid;
  let bedId: HortinisUuid;
  let tomato: Planting;
  let cucumber: Planting;
  let hardy: Planting;
  let thyme: Planting;

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-forecast-service-${crypto.randomUUID()}`);
    clock = fixedClock(new Date(2026, 4, 5, 9));
    today = signal(clock.today());
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        // Commands read the clock the test moves with `passMidnight`.
        { provide: CLOCK, useValue: { now: () => clock.now(), today: () => clock.today() } },
        { provide: Today, useValue: { date: today } },
      ],
    });
    service = TestBed.inject(ForecastService);
    const gardens = TestBed.inject(GardenPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    const plantings = TestBed.inject(PlantingPersistence);
    gardenId = (await gardens.createGarden({ name: 'Home' })).id;
    otherGardenId = (await gardens.createGarden({ name: 'Allotment' })).id;
    bedId = (await spaces.createSpace(gardenId, { name: 'East bed' })).id;
    const patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
    const plant = (spaceId: HortinisUuid, crop: PlantName, variety?: PlantName) =>
      plantings.add(gardenId, generateUuidV7(), {
        spaceId,
        crop,
        ...(variety ? { variety } : {}),
        start: 'planted',
        date: '2026-04-28' as LocalDate,
      });
    cucumber = await plant(bedId, catalog('frost_growing_type', 'Frost growing type'));
    hardy = await plant(
      bedId,
      catalog('frost_crop', 'Frost crop'),
      catalog('hardy_cultivar', 'Hardy cultivar'),
    );
    tomato = await plant(patioId, catalog('tomato_crop', 'Tomato'));
    thyme = await plant(patioId, { source: 'own', name: 'Lemon thyme' });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  function install(files: Map<string, Buffer>): Promise<void> {
    return TestBed.inject(CatalogPreviewService).import(
      [...files].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
  }

  /** Moves the clock and the day `Today` gives, as midnight does. */
  function passMidnight(instant: Date): void {
    clock = fixedClock(instant);
    today.set(clock.today());
  }

  async function settled(read: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 100 && !read(); attempt++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(read()).toBe(true);
  }

  const save = (low: number, high: number, date: LocalDate = tomorrow) =>
    service.saveForecast(gardenId, { date, low, high });

  const stored = async (): Promise<Forecast> => {
    const forecast = await TestBed.inject(ForecastPersistence).get(gardenId);
    if (!forecast) {
      throw new Error('No forecast.');
    }
    return forecast;
  };

  const evaluation = (garden: () => HortinisUuid | undefined = () => gardenId) =>
    TestBed.runInInjectionContext(() => service.evaluation(garden));

  const current = (value: ForecastEvaluation | undefined) =>
    value?.status === 'current' ? value : undefined;

  describe('saveForecast', () => {
    it.each([
      [{ date: '2026-05-13' as LocalDate, low: 1, high: 2 }, 'date-out-of-range'],
      [{ date: '2026-05-04' as LocalDate, low: 1, high: 2 }, 'date-out-of-range'],
      [{ date: tomorrow, high: 2 }, 'low-missing'],
      [{ date: tomorrow, low: 1, high: null }, 'high-missing'],
      [{ date: tomorrow, low: 3, high: 2 }, 'high-below-low'],
    ])('refuses %j with %s', async (input, failure) => {
      await expect(service.saveForecast(gardenId, input)).resolves.toEqual({ ok: false, failure });
      await expect(database.forecast.count()).resolves.toBe(0);
    });

    it('saves today’s forecast entered by the gardener, and replaces it', async () => {
      await expect(save(-2, 13)).resolves.toEqual({ ok: true });
      await expect(save(0.5, 32.5, '2026-05-12' as LocalDate)).resolves.toEqual({ ok: true });

      await expect(stored()).resolves.toEqual({
        gardenId,
        date: '2026-05-12',
        low: 0.5,
        high: 32.5,
        enteredOn: '2026-05-05',
        source: 'gardener',
      });
    });

    it('refuses a disabled garden', async () => {
      await TestBed.inject(GardenPersistence).disableGarden(otherGardenId);

      await expect(
        service.saveForecast(otherGardenId, { date: tomorrow, low: 1, high: 2 }),
      ).resolves.toEqual({ ok: false, failure: 'garden-unavailable' });
    });
  });

  describe('evaluation', () => {
    it('follows forecasts, tasks and plantings without reloading, and scopes them per garden', async () => {
      await install(previewFixture({ gardenForecast: true }));
      const garden = signal<HortinisUuid | undefined>(gardenId);
      const read = evaluation(garden);
      await settled(() => read.value()?.status === 'no-forecast');

      await save(-2, 13);
      await settled(() => read.value()?.status === 'current');
      const frost = current(read.value())?.alerts[0];
      expect(current(read.value())).toMatchObject({ plantings: 4, catalog: { release: '1.0.0' } });
      expect(frost).toMatchObject({ warning: 'frost', threshold: 0, due: '2026-05-05' });
      expect(frost?.rows.map(({ target, frost: match }) => [target.plantingId, match])).toEqual([
        [
          cucumber.id,
          {
            kind: 'sensitive',
            evidence: expect.objectContaining({
              scope: 'broader-crop',
              subjectId: 'frost_crop',
              subjectNames: { en: 'Frost crop', fr: 'Culture gélive' },
              factId: 'frost_crop_frost',
              source: {
                label: 'frost.example',
                url: 'https://www.frost.example/crops',
                locator: 'Frost',
              },
              reviewStatus: 'accepted',
              release: '1.0.0',
            }),
          },
        ],
        [tomato.id, expect.objectContaining({ kind: 'sensitive' })],
        [thyme.id, { kind: 'not-known', reason: 'own-crop' }],
      ]);
      expect(frost?.hardy).toMatchObject([
        {
          target: { plantingId: hardy.id },
          frost: { kind: 'hardy', evidence: { scope: 'variety' } },
        },
      ]);

      const added = await service.addPrecautionTask(
        await stored(),
        tomato.id,
        'frost',
        generateUuidV7(),
        'Protect from frost: Tomato',
      );
      expect(added.ok).toBe(true);
      await settled(() => current(read.value())?.alerts[0]?.rows[1]?.added !== undefined);

      await TestBed.inject(PlantingPersistence).remove(cucumber.id);
      await settled(() => current(read.value())?.alerts[0]?.rows.length === 2);
      expect(current(read.value())?.alerts[0]?.rows[0]?.target.plantingId).toBe(tomato.id);

      garden.set(otherGardenId);
      await settled(() => read.value()?.status === 'no-forecast');
    });

    it('lists every planting as not known with no catalog', async () => {
      await save(0, 20);
      const read = evaluation();
      await settled(() => read.value()?.status === 'current');

      expect(current(read.value())?.catalog).toBeNull();
      expect(current(read.value())?.alerts[0]?.rows.map(({ frost }) => frost)).toEqual([
        { kind: 'not-known', reason: 'no-catalog' },
        { kind: 'not-known', reason: 'no-catalog' },
        { kind: 'not-known', reason: 'no-catalog' },
        { kind: 'not-known', reason: 'own-crop' },
      ]);
    });

    it('reports no match and no plantings', async () => {
      await install(previewFixture({ gardenForecast: true }));
      const plantings = TestBed.inject(PlantingPersistence);
      for (const planting of [cucumber, tomato, thyme]) {
        await plantings.remove(planting.id);
      }
      await save(-1, 10);
      const read = evaluation();
      await settled(() => current(read.value())?.plantings === 1);
      expect(current(read.value())?.alerts[0]).toMatchObject({ rows: [], hardy: [{}] });

      await plantings.remove(hardy.id);
      await settled(() => current(read.value())?.plantings === 0);
      expect(current(read.value())?.alerts[0]).toMatchObject({ rows: [], hardy: [] });
    });

    it('expires a forecast dated yesterday when midnight passes, keeping its tasks', async () => {
      await save(-2, 33, '2026-05-05' as LocalDate);
      const taskId = generateUuidV7();
      await service.addPrecautionTask(await stored(), thyme.id, 'heat', taskId, 'Check soil');
      const read = evaluation();
      await settled(() => current(read.value())?.alerts.length === 2);

      passMidnight(new Date(2026, 4, 6, 0, 1));
      await settled(() => read.value()?.status === 'expired');
      await expect(database.task.get(taskId)).resolves.toBeDefined();
      await expect(
        service.addPrecautionTask(await stored(), tomato.id, 'frost', generateUuidV7(), 'Protect'),
      ).resolves.toEqual({ ok: false, failure: 'forecast-expired' });
    });

    it('reports an open task from an earlier forecast date, and a done one as added', async () => {
      await save(-1, 12);
      const earlier = generateUuidV7();
      await service.addPrecautionTask(await stored(), thyme.id, 'frost', earlier, 'Protect');
      await save(-1, 12, '2026-05-07' as LocalDate);
      const read = evaluation();
      await settled(() => current(read.value())?.forecast.date === '2026-05-07');
      const row = () =>
        current(read.value())?.alerts[0]?.rows.find((r) => r.target.plantingId === thyme.id);
      expect(row()).toMatchObject({ earlierOpen: true });
      expect(row()?.added).toBeUndefined();

      const result = await service.addPrecautionTask(
        await stored(),
        thyme.id,
        'frost',
        generateUuidV7(),
        'Protect',
      );
      expect(result).toMatchObject({ ok: true, value: { due: '2026-05-06' } });
      const tasks = TestBed.inject(TaskService);
      await tasks.complete(gardenId, result.ok ? result.value.taskId : earlier);
      await settled(() => row()?.added?.done === true);
      expect(row()?.earlierOpen).toBe(true);

      await tasks.complete(gardenId, earlier);
      await settled(() => row()?.earlierOpen === false);
    });
  });

  describe('addPrecautionTask', () => {
    beforeEach(() => install(previewFixture({ gardenForecast: true })));

    it('adds once, returns the same task on retry, and frees the key on delete or undo', async () => {
      await save(-2, 13);
      const forecast = await stored();
      const taskId = generateUuidV7();

      const first = await service.addPrecautionTask(
        forecast,
        tomato.id,
        'frost',
        taskId,
        ' Protect from frost: Tomato ',
      );
      expect(first).toEqual({
        ok: true,
        value: {
          taskId,
          precautionId: `${gardenId}:${tomato.id}:frost:2026-05-06`,
          due: '2026-05-05',
        },
      });
      const again = await service.addPrecautionTask(
        forecast,
        tomato.id,
        'frost',
        generateUuidV7(),
        'Again',
      );
      expect(again).toEqual(first);
      await expect(database.task.toArray()).resolves.toMatchObject([
        {
          id: taskId,
          title: 'Protect from frost: Tomato',
          due: '2026-05-05',
          plantingId: tomato.id,
        },
      ]);

      await expect(TestBed.inject(TaskService).delete(taskId)).resolves.toEqual({ ok: true });
      const second = generateUuidV7();
      const readded = await service.addPrecautionTask(
        forecast,
        tomato.id,
        'frost',
        second,
        'Protect',
      );
      expect(readded).toMatchObject({ ok: true, value: { taskId: second } });

      const precautionId = readded.ok ? readded.value.precautionId : '';
      await expect(service.undoAddPrecautionTask(gardenId, precautionId, second)).resolves.toEqual({
        ok: true,
      });
      await expect(service.undoAddPrecautionTask(gardenId, precautionId, second)).resolves.toEqual({
        ok: false,
        failure: 'task-unavailable',
      });
      await expect(database.task.count()).resolves.toBe(0);
    });

    it('returns the task already added to a retry once the forecast expired', async () => {
      await save(-2, 33, '2026-05-05' as LocalDate);
      const taskId = generateUuidV7();
      const first = await service.addPrecautionTask(
        await stored(),
        thyme.id,
        'heat',
        taskId,
        'Check',
      );
      passMidnight(new Date(2026, 4, 6, 0, 1));

      const retry = await service.addPrecautionTask(
        await stored(),
        thyme.id,
        'heat',
        generateUuidV7(),
        'Check',
      );

      expect(retry).toEqual(first);
      expect(retry).toMatchObject({ ok: true, value: { taskId, due: '2026-05-05' } });
    });

    it('returns the task already added to a retry once the planting is hardy', async () => {
      await save(-2, 13);
      const taskId = generateUuidV7();
      await service.addPrecautionTask(await stored(), tomato.id, 'frost', taskId, 'Protect');
      await TestBed.inject(PlantingPersistence).change(tomato.id, {
        spaceId: tomato.spaceId,
        crop: catalog('hardy_crop', 'Hardy crop'),
        start: 'planted',
        date: tomato.date,
      });

      await expect(
        service.addPrecautionTask(await stored(), tomato.id, 'frost', generateUuidV7(), 'Protect'),
      ).resolves.toMatchObject({ ok: true, value: { taskId } });
      const read = evaluation();
      await settled(() => read.value()?.status === 'current');
      expect(
        current(read.value())?.alerts[0]?.rows.find((row) => row.target.plantingId === tomato.id),
      ).toMatchObject({ frost: { kind: 'hardy' }, added: { taskId } });
    });

    it('returns the stored due date of the task already added', async () => {
      await save(-2, 13);
      const taskId = generateUuidV7();
      await service.addPrecautionTask(await stored(), tomato.id, 'frost', taskId, 'Protect');
      await TestBed.inject(TaskService).change(taskId, {
        title: 'Protect',
        due: tomorrow,
        target: { kind: 'planting', plantingId: tomato.id },
      });

      await expect(
        service.addPrecautionTask(await stored(), tomato.id, 'frost', generateUuidV7(), 'Protect'),
      ).resolves.toMatchObject({ ok: true, value: { taskId, due: tomorrow } });
    });

    it('refuses a task ID another task already uses', async () => {
      await save(-2, 13);
      const taskId = generateUuidV7();
      await service.addPrecautionTask(await stored(), tomato.id, 'frost', taskId, 'Protect');

      await expect(
        service.addPrecautionTask(await stored(), thyme.id, 'frost', taskId, 'Protect'),
      ).resolves.toEqual({ ok: false, failure: 'task-unavailable' });
    });

    it('dates a heat task on the forecast date', async () => {
      await save(17, 33, '2026-05-08' as LocalDate);

      const result = await service.addPrecautionTask(
        await stored(),
        hardy.id,
        'heat',
        generateUuidV7(),
        'Check soil',
      );

      expect(result).toMatchObject({ ok: true, value: { due: '2026-05-08' } });
    });

    it('refuses what the forecast does not offer', async () => {
      await save(-2, 13);
      const forecast = await stored();
      const add = (f: Forecast, plantingId: HortinisUuid, warning: 'frost' | 'heat') =>
        service.addPrecautionTask(f, plantingId, warning, generateUuidV7(), 'Task');

      await expect(add(forecast, tomato.id, 'heat')).resolves.toEqual({
        ok: false,
        failure: 'warning-not-active',
      });
      await expect(add(forecast, hardy.id, 'frost')).resolves.toEqual({
        ok: false,
        failure: 'planting-not-listed',
      });
      await expect(add(forecast, generateUuidV7(), 'frost')).resolves.toEqual({
        ok: false,
        failure: 'planting-unavailable',
      });
      await expect(add({ ...forecast, low: -5 }, tomato.id, 'frost')).resolves.toEqual({
        ok: false,
        failure: 'forecast-changed',
      });
      await expect(
        add({ ...forecast, gardenId: otherGardenId }, tomato.id, 'frost'),
      ).resolves.toEqual({
        ok: false,
        failure: 'planting-unavailable',
      });
      await TestBed.inject(GardenPersistence).disableGarden(gardenId);
      await expect(add(forecast, tomato.id, 'frost')).resolves.toEqual({
        ok: false,
        failure: 'garden-unavailable',
      });
      await expect(database.task.count()).resolves.toBe(0);
    });

    it('keeps the saved copy after the forecast is replaced, a new snapshot and a rollback', async () => {
      await save(-2, 13);
      const taskId = generateUuidV7();
      const why = TestBed.runInInjectionContext(() =>
        service.taskPrecaution(
          () => gardenId,
          () => taskId,
        ),
      );
      await service.addPrecautionTask(await stored(), cucumber.id, 'frost', taskId, 'Protect');
      await settled(() => why.value() !== undefined);
      const copy = why.value();
      expect(copy).toEqual({
        warning: 'frost',
        threshold: 0,
        due: '2026-05-05',
        forecast: { date: tomorrow, low: -2, high: 13, enteredOn: '2026-05-05' },
        planting: { crop: catalog('frost_growing_type', 'Frost growing type') },
        frost: {
          kind: 'sensitive',
          evidence: expect.objectContaining({ scope: 'broader-crop', factId: 'frost_crop_frost' }),
        },
        release: '1.0.0',
        savedOn: '2026-05-05',
      });

      await save(5, 33, '2026-05-07' as LocalDate);
      await install(previewFixture({ version: '2.0.0' }));
      await TestBed.inject(CatalogPreviewService).rollback();
      await install(previewFixture({ version: '3.0.0' }));
      passMidnight(new Date(2026, 4, 8, 9));
      const reread = TestBed.runInInjectionContext(() =>
        service.taskPrecaution(
          () => gardenId,
          () => taskId,
        ),
      );
      await settled(() => reread.value() !== undefined);
      expect(reread.value()).toEqual(copy);
    });

    it('saves a heat copy with no catalog evidence', async () => {
      await save(10, 32);
      const taskId = generateUuidV7();
      await service.addPrecautionTask(await stored(), thyme.id, 'heat', taskId, 'Check soil');

      await expect(TestBed.inject(ForecastPersistence).forTask(gardenId, taskId)).resolves.toEqual({
        warning: 'heat',
        threshold: 32,
        due: tomorrow,
        forecast: { date: tomorrow, low: 10, high: 32, enteredOn: '2026-05-05' },
        planting: { crop: { source: 'own', name: 'Lemon thyme' } },
        savedOn: '2026-05-05',
      });
    });
  });

  describe('example', () => {
    it('evaluates the real plantings, saves nothing and refuses to add', async () => {
      await install(previewFixture({ gardenForecast: true }));
      await save(-1, 12);
      await service.addPrecautionTask(
        await stored(),
        tomato.id,
        'frost',
        generateUuidV7(),
        'Protect',
      );
      const read = TestBed.runInInjectionContext(() => service.example(() => gardenId));
      await settled(() => read.value() !== undefined);

      const example = current(read.value());
      expect(example?.forecast).toEqual({
        gardenId,
        date: tomorrow,
        low: -2,
        high: 14,
        enteredOn: '2026-05-05',
        source: 'example',
      });
      expect(example?.alerts.map(({ warning }) => warning)).toEqual(['frost']);
      expect(example?.alerts[0]?.rows.map(({ target }) => target.plantingId)).toEqual([
        cucumber.id,
        tomato.id,
        thyme.id,
      ]);
      expect(example?.alerts[0]?.rows.every((row) => !row.added && !row.earlierOpen)).toBe(true);
      await expect(
        service.addPrecautionTask(
          example!.forecast,
          tomato.id,
          'frost',
          generateUuidV7(),
          'Protect',
        ),
      ).resolves.toEqual({ ok: false, failure: 'example' });
      await expect(stored()).resolves.toMatchObject({ low: -1, high: 12 });
      await expect(database.task.count()).resolves.toBe(1);
    });
  });
});
