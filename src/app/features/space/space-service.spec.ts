import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SpaceService } from './space-service';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { type HortinisUuid } from '../../utils/uuid-v7';

describe('SpaceService', () => {
  let database: HortinisDatabase;
  let gardens: GardenPersistence;
  let service: SpaceService;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-space-service-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    gardens = TestBed.inject(GardenPersistence);
    service = TestBed.inject(SpaceService);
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

  it('returns the created space', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });

    const result = await service.createSpace(garden.id, { name: 'North bed' });

    expect(result).toEqual({
      ok: true,
      value: { id: expect.any(String), gardenId: garden.id, name: 'North bed' },
    });
  });

  it('reports an unavailable garden when creating a space', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });
    await gardens.disableGarden(garden.id);

    await expect(service.createSpace(garden.id, { name: 'North bed' })).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
    await expect(service.setCurrentGarden('missing' as HortinisUuid)).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
    await expect(service.setLastSpace(garden.id, 'missing' as HortinisUuid)).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
  });

  it('reports a blank or duplicate space name', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });
    await service.createSpace(garden.id, { name: 'North Bed' });

    await expect(service.createSpace(garden.id, { name: '  ' })).resolves.toEqual({
      ok: false,
      failure: 'space-name-blank',
    });
    await expect(service.createSpace(garden.id, { name: 'north bed' })).resolves.toEqual({
      ok: false,
      failure: 'space-name-taken',
    });
  });

  it("reports a space that is not in the walk's garden", async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const result = await service.createSpace(orchard.id, { name: 'Apple row' });
    if (!result.ok) throw new Error('Space not created.');

    await expect(service.setLastSpace(kitchen.id, result.value.id)).resolves.toEqual({
      ok: false,
      failure: 'space-unavailable',
    });
  });

  it('rethrows unexpected errors', async () => {
    const failure = new Error('Storage failed.');
    vi.spyOn(TestBed.inject(SpacePersistence), 'createSpace').mockRejectedValue(failure);

    await expect(service.createSpace('garden' as HortinisUuid, { name: 'North bed' })).rejects.toBe(
      failure,
    );
  });

  it("follows a garden's spaces as they are created and as the garden changes", async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const gardenId = signal<HortinisUuid | undefined>(undefined);
    const spaces = TestBed.runInInjectionContext(() => service.spaces(gardenId));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(spaces.status()).toBe('idle');

    gardenId.set(kitchen.id);
    await settled(() => spaces.value()?.length === 0);
    await service.createSpace(kitchen.id, { name: 'North bed' });
    await settled(() => spaces.value()?.length === 1);
    expect(spaces.value()?.map(({ name }) => name)).toEqual(['North bed']);

    await service.createSpace(orchard.id, { name: 'Apple row' });
    gardenId.set(orchard.id);
    await settled(() => spaces.value()?.[0]?.name === 'Apple row');
  });

  it('follows the current garden as it is stored and stores the last space', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });
    const created = await service.createSpace(garden.id, { name: 'North bed' });
    if (!created.ok) throw new Error('Space not created.');
    const currentGardenId = TestBed.runInInjectionContext(() => service.currentGardenId());
    await settled(() => currentGardenId.value() === null);

    await expect(service.setCurrentGarden(garden.id)).resolves.toEqual({ ok: true });
    await expect(service.setLastSpace(garden.id, created.value.id)).resolves.toEqual({
      ok: true,
    });

    await settled(() => currentGardenId.value() === garden.id);
  });

  it('tells whether a garden has spaces', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });
    await expect(service.hasSpaces(garden.id)).resolves.toBe(false);

    await service.createSpace(garden.id, { name: 'North bed' });

    await expect(service.hasSpaces(garden.id)).resolves.toBe(true);
  });

  it('places a space on the plan and maps each refusal', async () => {
    const garden = await gardens.createGarden({ name: 'Home' });
    const north = await service.createSpace(garden.id, { name: 'North bed' });
    const west = await service.createSpace(garden.id, { name: 'West bed' });
    if (!north.ok || !west.ok) {
      throw new Error('Spaces not created.');
    }
    const place = (x: number, width = 2) =>
      service.placeSpace(garden.id, west.value.id, { x, y: 0, width, length: 1 });

    await expect(place(0)).resolves.toEqual({ ok: false, failure: 'garden-without-size' });
    await gardens.setSize(garden.id, { width: 12, length: 8 });
    await service.placeSpace(garden.id, north.value.id, { x: 0, y: 0, width: 2, length: 1 });

    await expect(place(0, 0)).resolves.toEqual({ ok: false, failure: 'rectangle-invalid' });
    await expect(place(10.01)).resolves.toEqual({ ok: false, failure: 'outside-garden' });
    await expect(place(1.99)).resolves.toEqual({ ok: false, failure: 'overlap' });
    await expect(place(2)).resolves.toEqual({
      ok: true,
      value: { ...west.value, rectangle: { x: 2, y: 0, width: 2, length: 1 } },
    });
    await expect(service.removeFromPlan(garden.id, west.value.id)).resolves.toEqual({ ok: true });
    await expect(service.removeFromPlan(garden.id, 'missing' as HortinisUuid)).resolves.toEqual({
      ok: false,
      failure: 'space-unavailable',
    });
  });

  it('sets the sun of a space and maps each refusal', async () => {
    const garden = await gardens.createGarden({ name: 'Home' });
    const north = await service.createSpace(garden.id, { name: 'North bed' });
    if (!north.ok) {
      throw new Error('Space not created.');
    }
    await expect(service.setSun(garden.id, north.value.id, 'full-sun')).resolves.toEqual({
      ok: true,
    });
    await expect(service.setSun(garden.id, 'missing' as HortinisUuid, 'shade')).resolves.toEqual({
      ok: false,
      failure: 'space-unavailable',
    });
    await gardens.disableGarden(garden.id);
    await expect(service.setSun(garden.id, north.value.id, undefined)).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
  });
});
