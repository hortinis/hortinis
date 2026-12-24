import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PlantingService } from './planting-service';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type PlantingInput } from '../planting';

describe('PlantingService', () => {
  let database: HortinisDatabase;
  let service: PlantingService;
  let gardenId: HortinisUuid;
  let bedId: HortinisUuid;
  let patioId: HortinisUuid;

  const lettuce = (spaceId: HortinisUuid): PlantingInput => ({
    spaceId,
    crop: { source: 'own', name: 'Lettuce' },
    start: 'sown',
    date: '2026-06-16' as LocalDate,
  });

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-planting-service-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 23, 30)) },
      ],
    });
    service = TestBed.inject(PlantingService);
    const spaces = TestBed.inject(SpacePersistence);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    bedId = (await spaces.createSpace(gardenId, { name: 'East bed' })).id;
    patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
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

  it('adds a planting with trimmed own names and without a blank variety', async () => {
    const id = generateUuidV7();

    const result = await service.add(gardenId, id, {
      ...lettuce(bedId),
      crop: { source: 'own', name: '  Lettuce ' },
      variety: { source: 'own', name: '   ' },
    });

    expect(result).toEqual({ ok: true, value: { id, gardenId, ...lettuce(bedId) } });
    const variety = await service.add(gardenId, generateUuidV7(), {
      ...lettuce(bedId),
      variety: { source: 'own', name: ' Reine de Mai ' },
    });
    expect(variety.ok && variety.value.variety).toEqual({ source: 'own', name: 'Reine de Mai' });
  });

  it('keeps a catalog choice with its subject, release and names', async () => {
    const crop = {
      source: 'catalog',
      subjectId: 'c4-plant-concepts-tomato',
      release: '2026.12.1',
      names: { fr: 'Tomate' },
    } as const;
    const variety = {
      source: 'catalog',
      subjectId: 'c4-cultivars-sun-gold',
      release: '2026.12.1',
      names: { en: 'Sun Gold', fr: 'Sun Gold' },
    } as const;

    const result = await service.add(gardenId, generateUuidV7(), {
      ...lettuce(patioId),
      crop,
      variety,
    });

    expect(result.ok && [result.value.crop, result.value.variety]).toEqual([crop, variety]);
  });

  it.each([
    ['a blank own crop', { crop: { source: 'own', name: '  ' } }, 'crop-blank'],
    [
      'a catalog crop without a name',
      { crop: { source: 'catalog', subjectId: 'x', release: '1', names: { en: ' ' } } },
      'crop-blank',
    ],
    ['a date after today', { date: '2026-06-17' }, 'date-in-future'],
    ['a missing space', { spaceId: 'missing' }, 'space-unavailable'],
  ])('refuses %s', async (_, change, failure) => {
    const input = { ...lettuce(bedId), ...change } as PlantingInput;

    await expect(service.add(gardenId, generateUuidV7(), input)).resolves.toEqual({
      ok: false,
      failure,
    });
    await expect(database.planting.count()).resolves.toBe(0);
  });

  it('reports an unavailable garden or planting', async () => {
    await TestBed.inject(GardenPersistence).disableGarden(gardenId);

    await expect(service.add(gardenId, generateUuidV7(), lettuce(bedId))).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
    await expect(service.change(generateUuidV7(), lettuce(bedId))).resolves.toEqual({
      ok: false,
      failure: 'planting-unavailable',
    });
    await expect(service.remove(generateUuidV7())).resolves.toEqual({
      ok: false,
      failure: 'planting-unavailable',
    });
  });

  it('validates a change like an add', async () => {
    const id = generateUuidV7();
    await service.add(gardenId, id, lettuce(bedId));

    await expect(
      service.change(id, { ...lettuce(bedId), date: '2026-06-17' as LocalDate }),
    ).resolves.toEqual({ ok: false, failure: 'date-in-future' });
    await expect(
      service.change(id, { ...lettuce(bedId), crop: { source: 'own', name: '' } }),
    ).resolves.toEqual({ ok: false, failure: 'crop-blank' });
  });

  it("follows a space's and a garden's plantings as they are added, moved and removed", async () => {
    const spaceId = signal<HortinisUuid | undefined>(patioId);
    const inPatio = TestBed.runInInjectionContext(() => service.plantings(spaceId));
    const inGarden = TestBed.runInInjectionContext(() => service.gardenPlantings(() => gardenId));
    await settled(() => inPatio.value()?.length === 0 && inGarden.value()?.length === 0);

    const id = generateUuidV7();
    await service.add(gardenId, id, lettuce(patioId));
    await settled(() => inPatio.value()?.length === 1);
    await settled(() => inGarden.value()?.[0]?.spaceName === 'Patio container');

    await service.change(id, lettuce(bedId));
    await settled(() => inPatio.value()?.length === 0);
    await settled(() => inGarden.value()?.[0]?.spaceName === 'East bed');

    spaceId.set(bedId);
    await settled(() => inPatio.value()?.[0]?.id === id);
    await service.remove(id);
    await settled(() => inPatio.value()?.length === 0 && inGarden.value()?.length === 0);
  });

  it('reads what a removal would delete', async () => {
    const id = generateUuidV7();
    await service.add(gardenId, id, lettuce(bedId));

    await expect(service.usage(id)).resolves.toEqual({ historyEntries: 0, openTasks: 0 });
  });

  it('rethrows unexpected errors', async () => {
    const failure = new Error('Storage failed.');
    vi.spyOn(TestBed.inject(PlantingPersistence), 'add').mockRejectedValue(failure);

    await expect(service.add(gardenId, generateUuidV7(), lettuce(bedId))).rejects.toBe(failure);
  });

  it('clears, changes the cleared day and un-clears a planting', async () => {
    const id = generateUuidV7();
    await service.add(gardenId, id, lettuce(bedId));
    const plantings = TestBed.runInInjectionContext(() => service.plantings(() => bedId));
    await settled(() => plantings.value()?.length === 1);

    await expect(service.clear(id, '2026-06-17' as LocalDate)).resolves.toEqual({
      ok: false,
      failure: 'date-in-future',
    });
    await expect(service.clear(id, '2026-06-15' as LocalDate)).resolves.toEqual({
      ok: false,
      failure: 'cleared-before-start',
    });
    await expect(service.clear(id, '2026-06-16' as LocalDate)).resolves.toEqual({
      ok: true,
      value: [],
    });
    await settled(() => plantings.value()?.length === 0);

    await expect(service.unclear(id)).resolves.toEqual({ ok: true });
    await settled(() => plantings.value()?.length === 1);
    await expect(service.unclear(generateUuidV7())).resolves.toEqual({
      ok: false,
      failure: 'planting-unavailable',
    });
  });

  it('passes the Cleared entry to bring back down to storage', async () => {
    const id = generateUuidV7();
    await service.add(gardenId, id, lettuce(bedId));
    const entryId = generateUuidV7();
    const setCleared = vi.spyOn(TestBed.inject(PlantingPersistence), 'setCleared');

    await service.clear(id, '2026-06-16' as LocalDate, entryId);
    expect(setCleared).toHaveBeenCalledWith(id, '2026-06-16', entryId);
    await service.clear(id, '2026-06-16' as LocalDate);
    expect(setCleared).toHaveBeenLastCalledWith(id, '2026-06-16', undefined);
  });

  it('refuses moving a cleared planting’s day after its cleared day', async () => {
    const id = generateUuidV7();
    await service.add(gardenId, id, { ...lettuce(bedId), date: '2026-06-10' as LocalDate });
    await service.clear(id, '2026-06-12' as LocalDate);

    await expect(service.change(id, lettuce(bedId))).resolves.toEqual({
      ok: false,
      failure: 'date-after-cleared',
    });
  });

  it('keeps an optional amount through a change and refuses a bad one', async () => {
    const id = generateUuidV7();
    const added = await service.add(gardenId, id, { ...lettuce(bedId), amount: 40 });
    expect(added.ok && added.value.amount).toBe(40);

    const changed = await service.change(id, { ...lettuce(bedId), amount: 30 });
    expect(changed.ok && changed.value.amount).toBe(30);
    await expect(service.change(id, { ...lettuce(bedId), amount: 1.5 })).resolves.toEqual({
      ok: false,
      failure: 'amount-invalid',
    });

    const emptied = await service.change(id, lettuce(bedId));
    expect(emptied.ok && emptied.value).not.toHaveProperty('amount');
  });
});
