import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { ActivityPersistence } from './activity-persistence';
import { GardenPersistence } from './garden-persistence';
import { PlantingPersistence, PlantingUnavailable } from './planting-persistence';
import { GardenUnavailable, SpacePersistence, SpaceUnavailable } from './space-persistence';
import { TaskPersistence } from './task-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type PlantingInput } from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

const today = '2026-06-16' as LocalDate;

describe('PlantingPersistence', () => {
  let database: HortinisDatabase;
  let plantings: PlantingPersistence;
  let tasks: TaskPersistence;
  let activities: ActivityPersistence;
  let gardenId: HortinisUuid;
  let bedId: HortinisUuid;
  let patioId: HortinisUuid;

  const basil = (spaceId: HortinisUuid): PlantingInput => ({
    spaceId,
    crop: { source: 'catalog', subjectId: 'basil', release: '2026.12.1', names: { en: 'Basil' } },
    start: 'sown',
    date: '2026-05-12' as LocalDate,
  });

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-plantings-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    plantings = TestBed.inject(PlantingPersistence);
    tasks = TestBed.inject(TaskPersistence);
    activities = TestBed.inject(ActivityPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    bedId = (await spaces.createSpace(gardenId, { name: 'East bed' })).id;
    patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('adds a planting with its ID and keeps it after reopening', async () => {
    const id = generateUuidV7();
    const input: PlantingInput = {
      ...basil(patioId),
      variety: { source: 'own', name: 'Genovese' },
    };

    const planting = await plantings.add(gardenId, id, input);

    expect(planting).toEqual({ id, gardenId, ...input });
    database.close();
    await database.open();
    await expect(plantings.listBySpace(patioId)).resolves.toEqual([planting]);
  });

  it('writes once when an add is retried with the same ID', async () => {
    const id = generateUuidV7();
    const first = await plantings.add(gardenId, id, basil(patioId));

    const retried = await plantings.add(gardenId, id, {
      ...basil(bedId),
      crop: { source: 'own', name: 'Something else' },
    });

    expect(retried).toEqual(first);
    await expect(database.planting.count()).resolves.toBe(1);
  });

  it('refuses a planting in a disabled garden or in a space of another garden', async () => {
    const gardens = TestBed.inject(GardenPersistence);
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const row = await TestBed.inject(SpacePersistence).createSpace(orchard.id, { name: 'Row' });

    await expect(plantings.add(gardenId, generateUuidV7(), basil(row.id))).rejects.toBeInstanceOf(
      SpaceUnavailable,
    );
    await gardens.disableGarden(gardenId);
    await expect(plantings.add(gardenId, generateUuidV7(), basil(patioId))).rejects.toBeInstanceOf(
      GardenUnavailable,
    );
    await expect(database.planting.count()).resolves.toBe(0);
  });

  it("lists a space's plantings and a garden's plantings with their space names", async () => {
    const patioBasil = await plantings.add(gardenId, generateUuidV7(), basil(patioId));
    const bedBasil = await plantings.add(gardenId, generateUuidV7(), basil(bedId));
    const chives = await plantings.add(gardenId, generateUuidV7(), {
      ...basil(patioId),
      crop: { source: 'own', name: 'Chives' },
    });

    await expect(plantings.listBySpace(patioId)).resolves.toEqual([patioBasil, chives]);
    await expect(plantings.listByGarden(gardenId)).resolves.toEqual([
      { planting: bedBasil, spaceName: 'East bed' },
      { planting: patioBasil, spaceName: 'Patio container' },
      { planting: chives, spaceName: 'Patio container' },
    ]);
  });

  it('changes a planting and moves its history and tasks to the new space', async () => {
    const planting = await plantings.add(gardenId, generateUuidV7(), basil(patioId));
    const target = { kind: 'planting', plantingId: planting.id } as const;
    await tasks.add(gardenId, generateUuidV7(), { title: 'Pinch out', due: today, target }, today);
    await activities.log({
      id: generateUuidV7(),
      gardenId,
      work: { kind: 'weeding' },
      target,
      date: today,
    });

    const changed = await plantings.change(planting.id, {
      ...basil(bedId),
      crop: { source: 'own', name: 'Thai basil' },
      start: 'planted',
      date: '2026-06-01' as LocalDate,
    });

    expect(changed.spaceId).toBe(bedId);
    await expect(plantings.listBySpace(patioId)).resolves.toEqual([]);
    await expect(tasks.listDueHere(gardenId, patioId, today)).resolves.toEqual([]);
    expect((await tasks.listDueHere(gardenId, bedId, today)).map(({ title }) => title)).toEqual([
      'Pinch out',
    ]);
    const history = await activities.history(gardenId);
    expect(history.map(({ target }) => [target?.spaceName, target?.kind])).toEqual([
      ['East bed', 'planting'],
      ['East bed', 'planting'],
    ]);
    expect(history.find(({ type }) => type === 'planting-start')).toMatchObject({
      date: '2026-06-01',
      start: 'planted',
      target: { crop: { source: 'own', name: 'Thai basil' } },
    });
  });

  it('refuses to change a missing planting or to move it to another garden', async () => {
    const orchard = await TestBed.inject(GardenPersistence).createGarden({ name: 'Orchard' });
    const row = await TestBed.inject(SpacePersistence).createSpace(orchard.id, { name: 'Row' });
    const planting = await plantings.add(gardenId, generateUuidV7(), basil(patioId));

    await expect(plantings.change(generateUuidV7(), basil(patioId))).rejects.toBeInstanceOf(
      PlantingUnavailable,
    );
    await expect(plantings.change(planting.id, basil(row.id))).rejects.toBeInstanceOf(
      SpaceUnavailable,
    );
    await expect(plantings.listBySpace(patioId)).resolves.toEqual([planting]);
  });

  it('removes a planting with its history and tasks and leaves other plantings alone', async () => {
    const removed = await plantings.add(gardenId, generateUuidV7(), basil(patioId));
    const kept = await plantings.add(gardenId, generateUuidV7(), basil(bedId));
    for (const planting of [removed, kept]) {
      const target = { kind: 'planting', plantingId: planting.id } as const;
      await tasks.add(gardenId, generateUuidV7(), { title: 'Water', target }, today);
      await activities.log({
        id: generateUuidV7(),
        gardenId,
        work: { kind: 'harvest' },
        target,
        date: today,
      });
    }
    await tasks.add(gardenId, generateUuidV7(), { title: 'Turn the compost' }, today);

    await plantings.remove(removed.id);

    await expect(database.planting.toArray()).resolves.toEqual([
      expect.objectContaining({ id: kept.id }),
    ]);
    expect((await tasks.listOpen(gardenId)).map(({ target }) => target?.kind)).toEqual([
      'planting',
      undefined,
    ]);
    const history = await activities.history(gardenId);
    expect(
      history.every(({ target }) => target?.kind !== 'planting' || target.plantingId === kept.id),
    ).toBe(true);
    expect(history).toHaveLength(2);
    await expect(plantings.remove(removed.id)).rejects.toBeInstanceOf(PlantingUnavailable);
  });

  it('counts the history entries besides its start and the open tasks a removal deletes', async () => {
    const planting = await plantings.add(gardenId, generateUuidV7(), basil(patioId));
    const target = { kind: 'planting', plantingId: planting.id } as const;
    await expect(plantings.usage(planting.id)).resolves.toEqual({
      historyEntries: 0,
      openTasks: 0,
    });

    const done = generateUuidV7();
    await tasks.add(gardenId, done, { title: 'Stake', target }, today);
    await tasks.add(gardenId, generateUuidV7(), { title: 'Feed', target }, today);
    await tasks.complete(gardenId, done, today);

    await expect(plantings.usage(planting.id)).resolves.toEqual({
      historyEntries: 1,
      openTasks: 1,
    });
  });
});
