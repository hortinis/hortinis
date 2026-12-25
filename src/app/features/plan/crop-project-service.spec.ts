import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CropProjectService } from './crop-project-service';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type CropProjectInput } from '../crop-project';

describe('CropProjectService', () => {
  let database: HortinisDatabase;
  let service: CropProjectService;
  let today: ReturnType<typeof signal<LocalDate>>;
  let clock = fixedClock(new Date(2026, 4, 12, 9));
  let gardenId: HortinisUuid;
  let orchardId: HortinisUuid;
  let north: HortinisUuid;
  let west: HortinisUuid;

  const bean = (fields: Partial<CropProjectInput> = {}): CropProjectInput => ({
    spaceId: north,
    crop: { source: 'own', name: 'French bean' },
    start: 'sown',
    window: { start: '2026-05-13' as LocalDate, end: '2026-05-31' as LocalDate },
    wait: false,
    ...fields,
  });

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-crop-project-service-${crypto.randomUUID()}`);
    clock = fixedClock(new Date(2026, 4, 12, 9));
    today = signal(clock.today());
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: { now: () => clock.now(), today: () => clock.today() } },
        { provide: Today, useValue: { date: today } },
      ],
    });
    service = TestBed.inject(CropProjectService);
    const gardens = TestBed.inject(GardenPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    gardenId = (await gardens.createGarden({ name: 'Home' })).id;
    orchardId = (await gardens.createGarden({ name: 'Orchard' })).id;
    north = (await spaces.createSpace(gardenId, { name: 'North bed' })).id;
    west = (await spaces.createSpace(gardenId, { name: 'West bed' })).id;
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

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

  it('trims names and refuses a blank crop and a bad window', async () => {
    const created = await service.create(
      gardenId,
      generateUuidV7(),
      bean({ crop: { source: 'own', name: ' Bean ' }, variety: { source: 'own', name: ' ' } }),
    );
    expect(created.ok && created.value.crop).toEqual({ source: 'own', name: 'Bean' });
    expect(created.ok && created.value).not.toHaveProperty('variety');

    const create = (input: CropProjectInput) => service.create(gardenId, generateUuidV7(), input);
    await expect(create(bean({ crop: { source: 'own', name: '  ' } }))).resolves.toEqual({
      ok: false,
      failure: 'crop-blank',
    });
    await expect(
      create(
        bean({ window: { start: '2026-05-31' as LocalDate, end: '2026-05-13' as LocalDate } }),
      ),
    ).resolves.toEqual({ ok: false, failure: 'window-reversed' });
    await expect(
      create(bean({ spaceId: west, point: { across: 0.5, down: 0.5 } })),
    ).resolves.toEqual({ ok: false, failure: 'point-without-plan' });
    await expect(service.create(orchardId, generateUuidV7(), bean())).resolves.toEqual({
      ok: false,
      failure: 'space-unavailable',
    });
  });

  it('follows writes and midnight without reloading', async () => {
    const gardenSignal = signal<HortinisUuid | undefined>(gardenId);
    const projects = TestBed.runInInjectionContext(() => service.projects(gardenSignal));
    const planned = TestBed.runInInjectionContext(() =>
      service.plannedHere(gardenSignal, () => north),
    );
    await settled(() => projects.value()?.groups.comingUp.length === 0);

    const id = generateUuidV7();
    await service.create(gardenId, id, bean());
    await settled(() => projects.value()?.groups.comingUp.length === 1);
    expect(planned.value()).toEqual([]);

    passMidnight(new Date(2026, 4, 13, 0, 0, 1));
    await settled(() => projects.value()?.groups.today.length === 1);
    expect(projects.value()?.groups.comingUp).toEqual([]);
    expect(planned.value()?.map(({ project }) => project.id)).toEqual([id]);
    expect(projects.value()?.groups.today[0]).toMatchObject({
      spaceName: 'North bed',
      status: { timing: 'open', wait: { kind: 'none' } },
    });

    await service.record(gardenId, id, generateUuidV7(), '2026-05-13' as LocalDate);
    await settled(() => projects.value()?.done.length === 1);
    expect(planned.value()).toEqual([]);

    gardenSignal.set(orchardId);
    await settled(() => projects.value()?.done.length === 0);
    expect(projects.value()?.groups).toEqual({
      overdue: [],
      today: [],
      comingUp: [],
      noDate: [],
    });
  });

  it('shows a project waiting, then ready once its planting is cleared', async () => {
    const plantings = TestBed.inject(PlantingPersistence);
    const spinach = await plantings.add(gardenId, generateUuidV7(), {
      spaceId: north,
      crop: { source: 'own', name: 'Spinach' },
      start: 'sown',
      date: '2026-03-02' as LocalDate,
    });
    const id = generateUuidV7();
    await service.create(gardenId, id, bean({ wait: true }));
    const project = TestBed.runInInjectionContext(() =>
      service.project(
        () => gardenId,
        () => id,
      ),
    );

    await settled(() => project.value()?.status.wait.kind === 'waiting');
    expect(project.value()?.status.wait).toEqual({ kind: 'waiting', plantings: [spinach] });

    await plantings.setCleared(spinach.id, clock.today());
    await settled(() => project.value()?.status.wait.kind === 'ready');

    await service.delete(gardenId, id);
    await settled(() => project.value() === null);
  });

  it('reschedules, records once and refuses to delete a done project', async () => {
    const id = generateUuidV7();
    await service.create(gardenId, id, bean());

    await expect(
      service.reschedule(gardenId, id, {
        start: '2026-05-20' as LocalDate,
        end: '2026-05-10' as LocalDate,
      }),
    ).resolves.toEqual({ ok: false, failure: 'window-reversed' });
    const moved = await service.reschedule(gardenId, id, undefined);
    expect(moved.ok && moved.value.earlierWindows).toEqual([
      { start: '2026-05-13', end: '2026-05-31', movedOn: '2026-05-12' },
    ]);

    await expect(
      service.record(gardenId, id, generateUuidV7(), '2026-05-13' as LocalDate),
    ).resolves.toEqual({ ok: false, failure: 'date-in-future' });
    const first = await service.record(gardenId, id, generateUuidV7(), clock.today());
    const second = await service.record(gardenId, id, generateUuidV7(), clock.today());
    expect(second).toEqual(first);
    await expect(service.delete(gardenId, id)).resolves.toEqual({
      ok: false,
      failure: 'project-done',
    });
  });

  describe('amounts', () => {
    const project = (id: HortinisUuid) =>
      TestBed.runInInjectionContext(() =>
        service.project(
          () => gardenId,
          () => id,
        ),
      );

    it('refuses a bad amount', async () => {
      const id = generateUuidV7();
      const refused = { ok: false, failure: 'amount-invalid' };
      await expect(service.create(gardenId, id, bean({ amount: 0 }))).resolves.toEqual(refused);
      await service.create(gardenId, id, bean({ amount: 60 }));
      await expect(service.change(gardenId, id, bean({ amount: 1.5 }))).resolves.toEqual(refused);
      await expect(
        service.record(gardenId, id, generateUuidV7(), clock.today(), 100_001),
      ).resolves.toEqual(refused);
    });

    it('offers the remainder until it is planned, and again once that is deleted', async () => {
      const id = generateUuidV7();
      await service.create(gardenId, id, bean({ amount: 60 }));
      const recorded = await service.record(gardenId, id, generateUuidV7(), clock.today(), 40);
      expect(recorded.ok && recorded.value.amount).toBe(40);
      const view = project(id);
      await settled(() => view.value()?.remaining === 20);
      expect(view.value()).toMatchObject({ project: { amount: 60 }, recordedAmount: 40 });

      const rest = generateUuidV7();
      const input = bean({ amount: 20, remainderOf: id });
      await expect(service.create(gardenId, rest, input)).resolves.toMatchObject({ ok: true });
      await settled(() => view.hasValue() && view.value()?.remaining === undefined);
      await expect(service.create(gardenId, generateUuidV7(), input)).resolves.toEqual({
        ok: false,
        failure: 'remainder-planned',
      });
      await expect(service.remainderProject(gardenId, id)).resolves.toMatchObject({ id: rest });
      const plantingId = view.value()!.project.recorded!.plantingId;
      await expect(service.remainderOfPlanting(gardenId, plantingId)).resolves.toMatchObject({
        id: rest,
      });
      await expect(
        service.remainderOfPlanting(gardenId, generateUuidV7()),
      ).resolves.toBeUndefined();

      await service.delete(gardenId, rest);
      await settled(() => view.value()?.remaining === 20);
      await expect(service.remainderProject(gardenId, id)).resolves.toBeUndefined();
    });

    it('leaves out the recorded amount once the planting counts something else', async () => {
      const id = generateUuidV7();
      const plantingId = generateUuidV7();
      await service.create(gardenId, id, bean({ amount: 60 }));
      await service.record(gardenId, id, plantingId, clock.today(), 40);
      const planting = (await TestBed.inject(PlantingPersistence).listByGarden(gardenId)).find(
        (item) => item.planting.id === plantingId,
      )!.planting;
      await TestBed.inject(PlantingPersistence).change(plantingId, {
        spaceId: planting.spaceId,
        crop: planting.crop,
        start: planting.start === 'sown' ? 'planted' : 'sown',
        date: planting.date,
        amount: 40,
      });

      const view = project(id);
      await settled(() => !!view.value()?.project.recorded);
      expect(view.value()).not.toHaveProperty('recordedAmount');
      expect(view.value()).not.toHaveProperty('remaining');
    });

    it('refuses the remainder of a project that is not recorded in the garden', async () => {
      const reopened = generateUuidV7();
      const plantingId = generateUuidV7();
      await service.create(gardenId, reopened, bean({ amount: 60 }));
      await service.record(gardenId, reopened, plantingId, clock.today(), 40);
      await TestBed.inject(PlantingPersistence).remove(plantingId);
      const elsewhere = generateUuidV7();
      const patch = await TestBed.inject(SpacePersistence).createSpace(orchardId, { name: 'Row' });
      await service.create(orchardId, elsewhere, bean({ spaceId: patch.id, amount: 60 }));
      await service.record(orchardId, elsewhere, generateUuidV7(), clock.today(), 40);
      const before = await database.cropProject.toArray();

      for (const remainderOf of [reopened, elsewhere, generateUuidV7()]) {
        await expect(
          service.create(gardenId, generateUuidV7(), bean({ amount: 20, remainderOf })),
        ).resolves.toEqual({ ok: false, failure: 'remainder-unavailable' });
      }

      await expect(database.cropProject.toArray()).resolves.toEqual(before);
    });

    it('returns the stored remainder on a retry, even once the recording is undone', async () => {
      const id = generateUuidV7();
      const plantingId = generateUuidV7();
      await service.create(gardenId, id, bean({ amount: 60 }));
      await service.record(gardenId, id, plantingId, clock.today(), 40);
      const rest = generateUuidV7();
      const input = bean({ amount: 20, remainderOf: id });
      const first = await service.create(gardenId, rest, input);
      await TestBed.inject(PlantingPersistence).remove(plantingId);

      expect(first.ok).toBe(true);
      await expect(service.create(gardenId, rest, input)).resolves.toEqual(first);
    });

    it('restores the plan and keeps the second project when the recording is undone', async () => {
      const id = generateUuidV7();
      const plantingId = generateUuidV7();
      const rest = generateUuidV7();
      await service.create(gardenId, id, bean({ amount: 60 }));
      await service.record(gardenId, id, plantingId, clock.today(), 40);
      await service.create(gardenId, rest, bean({ amount: 20, remainderOf: id }));

      await TestBed.inject(PlantingPersistence).remove(plantingId);

      const view = project(id);
      await settled(() => view.value()?.status.timing === 'coming-up');
      expect(view.value()?.project.amount).toBe(60);
      expect(view.value()).not.toHaveProperty('recordedAmount');
      await expect(service.remainderProject(gardenId, id)).resolves.toMatchObject({ id: rest });
    });
  });
});
