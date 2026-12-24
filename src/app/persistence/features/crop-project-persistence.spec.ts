import 'fake-indexeddb/auto';
import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivityPersistence } from './activity-persistence';
import {
  CropProjectPersistence,
  PointOutside,
  PointWithoutPlan,
  ProjectDone,
  ProjectUnavailable,
} from './crop-project-persistence';
import { GardenPersistence } from './garden-persistence';
import { PlantingPersistence } from './planting-persistence';
import { GardenUnavailable, SpacePersistence, SpaceUnavailable } from './space-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type CropProjectInput } from '../../features/crop-project';
import { type PlantingInput } from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

const today = '2026-05-12' as LocalDate;
const window = { start: '2026-05-10' as LocalDate, end: '2026-05-31' as LocalDate };

describe('CropProjectPersistence', () => {
  let database: HortinisDatabase;
  let projects: CropProjectPersistence;
  let plantings: PlantingPersistence;
  let gardenId: HortinisUuid;
  let north: HortinisUuid;
  let west: HortinisUuid;

  const bean = (fields: Partial<CropProjectInput> = {}): CropProjectInput => ({
    spaceId: north,
    crop: { source: 'own', name: 'French bean' },
    variety: { source: 'own', name: 'Contender' },
    start: 'sown',
    window,
    wait: false,
    ...fields,
  });

  const sown = (spaceId: HortinisUuid, name: string): PlantingInput => ({
    spaceId,
    crop: { source: 'own', name },
    start: 'sown',
    date: '2026-03-02' as LocalDate,
  });

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-crop-projects-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    projects = TestBed.inject(CropProjectPersistence);
    plantings = TestBed.inject(PlantingPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    const gardens = TestBed.inject(GardenPersistence);
    gardenId = (await gardens.createGarden({ name: 'Home' })).id;
    await gardens.setSize(gardenId, { width: 12, length: 8 });
    north = (await spaces.createSpace(gardenId, { name: 'North bed' })).id;
    west = (await spaces.createSpace(gardenId, { name: 'West bed' })).id;
    await spaces.place(gardenId, north, { x: 0.5, y: 0.5, width: 6, length: 1.2 });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('creates a project once and lists it with the garden’s spaces and plantings', async () => {
    const id = generateUuidV7();
    const input = bean({ point: { across: 0.5, down: 0.25 } });

    const created = await projects.create(gardenId, id, input);
    await expect(projects.create(gardenId, id, bean({ spaceId: west }))).resolves.toEqual(created);

    expect(created).toEqual({
      id,
      gardenId,
      spaceId: north,
      crop: input.crop,
      variety: input.variety,
      start: 'sown',
      window,
      earlierWindows: [],
      point: { across: 0.5, down: 0.25 },
    });
    const read = await projects.listGarden(gardenId);
    expect(read.projects).toEqual([created]);
    expect(read.spaces.map(({ name }) => name)).toEqual(['North bed', 'West bed']);
  });

  it('refuses a point on a space not on the plan or outside it', async () => {
    await expect(
      projects.create(
        gardenId,
        generateUuidV7(),
        bean({ spaceId: west, point: { across: 0, down: 0 } }),
      ),
    ).rejects.toBeInstanceOf(PointWithoutPlan);
    await expect(
      projects.create(gardenId, generateUuidV7(), bean({ point: { across: 1.5, down: 0 } })),
    ).rejects.toBeInstanceOf(PointOutside);
  });

  it('keeps the point when the space is taken off the plan', async () => {
    const id = generateUuidV7();
    await projects.create(gardenId, id, bean({ point: { across: 0.5, down: 0.5 } }));

    await TestBed.inject(SpacePersistence).removeFromPlan(gardenId, north);

    await expect(projects.listGarden(gardenId)).resolves.toMatchObject({
      projects: [{ id, point: { across: 0.5, down: 0.5 } }],
    });
  });

  it('keeps a point while its space is off the plan, and refuses a new one', async () => {
    const id = generateUuidV7();
    const point = { across: 0.5, down: 0.5 };
    await projects.create(gardenId, id, bean({ point }));
    await TestBed.inject(SpacePersistence).removeFromPlan(gardenId, north);

    const sent = await projects.change(gardenId, id, bean({ point }), today);
    const left = await projects.change(gardenId, id, bean({ start: 'planted' }), today);

    expect(sent.point).toEqual(point);
    expect(left.point).toEqual(point);
    await expect(
      projects.change(gardenId, id, bean({ point: { across: 0.25, down: 0.5 } }), today),
    ).rejects.toBeInstanceOf(PointWithoutPlan);
    const moved = await projects.change(gardenId, id, bean({ spaceId: west }), today);
    expect(moved).not.toHaveProperty('point');
  });

  it('refuses a space or garden it does not own', async () => {
    const orchard = await TestBed.inject(GardenPersistence).createGarden({ name: 'Orchard' });
    await expect(projects.create(orchard.id, generateUuidV7(), bean())).rejects.toBeInstanceOf(
      SpaceUnavailable,
    );
    const id = generateUuidV7();
    await projects.create(gardenId, id, bean());
    await expect(projects.reschedule(orchard.id, id, undefined, today)).rejects.toBeInstanceOf(
      ProjectUnavailable,
    );
    await expect(projects.delete(orchard.id, id)).rejects.toBeInstanceOf(ProjectUnavailable);
    await expect(projects.record(orchard.id, id, generateUuidV7(), today)).rejects.toBeInstanceOf(
      ProjectUnavailable,
    );
    await TestBed.inject(GardenPersistence).disableGarden(gardenId);
    await expect(projects.create(gardenId, generateUuidV7(), bean())).rejects.toBeInstanceOf(
      GardenUnavailable,
    );
  });

  it('keeps a removed garden’s projects with its other records', async () => {
    await projects.create(gardenId, generateUuidV7(), bean());

    await TestBed.inject(GardenPersistence).disableGarden(gardenId);

    await expect(database.cropProject.count()).resolves.toBe(1);
  });

  describe('waiting', () => {
    it('freezes the space’s plantings not cleared when the wait is turned on', async () => {
      const spinach = await plantings.add(gardenId, generateUuidV7(), sown(north, 'Spinach'));
      const radish = await plantings.add(gardenId, generateUuidV7(), sown(north, 'Radish'));
      const leek = await plantings.add(gardenId, generateUuidV7(), sown(north, 'Leek'));
      await plantings.setCleared(leek.id, today);
      const id = generateUuidV7();

      const created = await projects.create(gardenId, id, bean({ wait: true }));
      await plantings.add(gardenId, generateUuidV7(), sown(north, 'Later'));
      const changed = await projects.change(gardenId, id, bean({ wait: true }), today);

      expect(created.waitFor).toEqual([spinach.id, radish.id]);
      expect(changed.waitFor).toEqual([spinach.id, radish.id]);
    });

    it('waits for nothing on an empty space and freezes again in another space', async () => {
      const id = generateUuidV7();
      const created = await projects.create(gardenId, id, bean({ spaceId: west, wait: true }));
      const spinach = await plantings.add(gardenId, generateUuidV7(), sown(north, 'Spinach'));

      const moved = await projects.change(gardenId, id, bean({ wait: true }), today);
      const off = await projects.change(gardenId, id, bean({ wait: false }), today);

      expect(created.waitFor).toEqual([]);
      expect(moved.waitFor).toEqual([spinach.id]);
      expect(off).not.toHaveProperty('waitFor');
    });

    it('keeps an empty wait on later changes, ready and not counting later plantings', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean({ wait: true }));
      await plantings.add(gardenId, generateUuidV7(), sown(north, 'Later'));

      const changed = await projects.change(gardenId, id, bean({ wait: true }), today);

      expect(changed.waitFor).toEqual([]);
      const read = await projects.listGarden(gardenId);
      expect(read.projects[0]?.waitFor).toEqual([]);
    });

    it('returns the projects a clear makes ready', async () => {
      const spinach = await plantings.add(gardenId, generateUuidV7(), sown(north, 'Spinach'));
      const radish = await plantings.add(gardenId, generateUuidV7(), sown(north, 'Radish'));
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean({ wait: true }));

      await expect(plantings.setCleared(spinach.id, today)).resolves.toEqual([]);
      const ready = await plantings.setCleared(radish.id, today);
      await expect(plantings.setCleared(radish.id, '2026-05-11' as LocalDate)).resolves.toEqual([]);

      expect(ready.map((project) => project.id)).toEqual([id]);
    });
  });

  describe('rescheduling', () => {
    it('keeps every earlier window in order and adds nothing for the same window', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean());
      const later = { start: '2026-05-20' as LocalDate, end: '2026-06-05' as LocalDate };

      await projects.reschedule(gardenId, id, later, today);
      await projects.reschedule(gardenId, id, later, today);
      await projects.change(gardenId, id, bean({ window: undefined }), '2026-05-13' as LocalDate);
      const read = await projects.listGarden(gardenId);

      expect(read.projects[0]).not.toHaveProperty('window');
      expect(read.projects[0]?.earlierWindows).toEqual([
        { ...window, movedOn: today },
        { ...later, movedOn: '2026-05-13' },
      ]);
    });
  });

  describe('recording', () => {
    it('adds the planting and marks the project done in one write', async () => {
      const id = generateUuidV7();
      const plantingId = generateUuidV7();
      await projects.create(gardenId, id, bean());

      const result = await projects.record(gardenId, id, plantingId, today);

      expect(result.planting).toEqual({
        id: plantingId,
        gardenId,
        spaceId: north,
        crop: { source: 'own', name: 'French bean' },
        variety: { source: 'own', name: 'Contender' },
        start: 'sown',
        date: today,
      });
      expect(result.project.recorded).toEqual({ on: today, plantingId });
      await expect(plantings.listBySpace(north)).resolves.toEqual([result.planting]);
    });

    it('records once when asked twice', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean());

      const first = await projects.record(gardenId, id, generateUuidV7(), today);
      const second = await projects.record(
        gardenId,
        id,
        generateUuidV7(),
        '2026-05-01' as LocalDate,
      );

      expect(second).toEqual(first);
      await expect(database.planting.count()).resolves.toBe(1);
    });

    it('records once from two database connections', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean());
      const otherTab = new HortinisDatabase(database.name);
      const injector = Injector.create({
        providers: [{ provide: HortinisDatabase, useValue: otherTab }],
      });
      const otherProjects = runInInjectionContext(injector, () => new CropProjectPersistence());

      const results = await Promise.all([
        projects.record(gardenId, id, generateUuidV7(), today),
        otherProjects.record(gardenId, id, generateUuidV7(), today),
      ]);
      otherTab.close();

      expect(results[0]).toEqual(results[1]);
      await expect(database.planting.count()).resolves.toBe(1);
    });

    it('leaves neither the planting nor the done state when the write fails', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean());
      vi.spyOn(database.cropProject, 'put').mockRejectedValueOnce(new Error('Disk full'));

      await expect(projects.record(gardenId, id, generateUuidV7(), today)).rejects.toThrow(
        'Disk full',
      );

      await expect(database.planting.count()).resolves.toBe(0);
      await expect(database.cropProject.get(id)).resolves.not.toHaveProperty('plantingId');
    });

    it('records while waiting without clearing the old plantings', async () => {
      const spinach = await plantings.add(gardenId, generateUuidV7(), sown(north, 'Spinach'));
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean({ wait: true }));

      await projects.record(gardenId, id, generateUuidV7(), today);

      await expect(plantings.listBySpace(north)).resolves.toEqual([
        spinach,
        expect.objectContaining({ crop: { source: 'own', name: 'French bean' } }),
      ]);
    });

    it('refuses to change, reschedule or delete a done project', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean());
      await projects.record(gardenId, id, generateUuidV7(), today);

      await expect(projects.change(gardenId, id, bean(), today)).rejects.toBeInstanceOf(
        ProjectDone,
      );
      await expect(projects.reschedule(gardenId, id, undefined, today)).rejects.toBeInstanceOf(
        ProjectDone,
      );
      await expect(projects.delete(gardenId, id)).rejects.toBeInstanceOf(ProjectDone);
    });

    it('opens the project again when its planting is removed', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean());
      const { planting } = await projects.record(gardenId, id, generateUuidV7(), today);

      await plantings.remove(planting.id);

      const read = await projects.listGarden(gardenId);
      expect(read.projects[0]).not.toHaveProperty('recorded');
      await projects.delete(gardenId, id);
      await expect(database.cropProject.count()).resolves.toBe(0);
    });

    it('follows its planting when it moves to another day or space', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean({ point: { across: 0.5, down: 0.5 } }));
      const { planting } = await projects.record(gardenId, id, generateUuidV7(), today);

      await plantings.change(planting.id, { ...planting, date: '2026-05-11' as LocalDate });
      let read = await projects.listGarden(gardenId);
      expect(read.projects[0]).toMatchObject({
        spaceId: north,
        point: { across: 0.5, down: 0.5 },
        recorded: { on: '2026-05-11', plantingId: planting.id },
      });

      await plantings.change(planting.id, { ...planting, spaceId: west });
      read = await projects.listGarden(gardenId);
      expect(read.projects[0]).toMatchObject({
        spaceId: west,
        recorded: { on: today, plantingId: planting.id },
      });
      expect(read.projects[0]).not.toHaveProperty('point');
    });

    it('names the project on the planting’s Sown entry', async () => {
      const id = generateUuidV7();
      await projects.create(gardenId, id, bean());
      const { planting } = await projects.record(gardenId, id, generateUuidV7(), today);

      await expect(TestBed.inject(ActivityPersistence).history(gardenId)).resolves.toEqual([
        expect.objectContaining({ type: 'planting-start', id: planting.id, projectId: id }),
      ]);
    });
  });

  it('deletes a project not done, and deleting it again succeeds', async () => {
    const id = generateUuidV7();
    await projects.create(gardenId, id, bean());

    await projects.delete(gardenId, id);
    await projects.delete(gardenId, id);

    await expect(database.cropProject.count()).resolves.toBe(0);
  });

  describe('goals', () => {
    const goal = { kind: 'harvest' as const, kilograms: 10 };
    const evidence = { yield: { kind: 'missing' as const, reason: 'own-crop' as const } };
    let id: HortinisUuid;

    beforeEach(async () => {
      id = generateUuidV7();
      await projects.create(gardenId, id, bean());
      await database.cropProject.update(id, { goal, evidence, repeat: { index: 2, count: 4 } });
    });

    it('keeps the goal, its evidence and the repeat through a reschedule and a change', async () => {
      await projects.reschedule(gardenId, id, undefined, today);
      const changed = await projects.change(gardenId, id, bean({ spaceId: west }), today);

      expect(changed).toMatchObject({ goal, evidence, repeat: { index: 2, count: 4 } });
    });

    it.each<[string, Partial<CropProjectInput>]>([
      ['crop', { crop: { source: 'own', name: 'Pea' } }],
      ['variety', { variety: { source: 'own', name: 'Kelvedon' } }],
      ['method', { start: 'planted' }],
    ])('drops the evidence but not the goal with another %s', async (_, fields) => {
      const changed = await projects.change(gardenId, id, bean(fields), today);

      expect(changed.goal).toEqual(goal);
      expect(changed).not.toHaveProperty('evidence');
    });

    it('replaces the goal with an amount', async () => {
      const changed = await projects.change(gardenId, id, bean({ amount: 60 }), today);

      expect(changed).toMatchObject({ amount: 60, repeat: { index: 2, count: 4 } });
      expect(changed).not.toHaveProperty('goal');
      expect(changed).not.toHaveProperty('evidence');
    });
  });
});
