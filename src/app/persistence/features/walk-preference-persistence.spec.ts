import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { GardenPersistence } from './garden-persistence';
import { GardenUnavailable, SpacePersistence, SpaceUnavailable } from './space-persistence';
import { WalkPreferencePersistence } from './walk-preference-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type HortinisUuid } from '../../utils/uuid-v7';

describe('WalkPreferencePersistence', () => {
  let database: HortinisDatabase;
  let gardens: GardenPersistence;
  let spaces: SpacePersistence;
  let service: WalkPreferencePersistence;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-walk-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    gardens = TestBed.inject(GardenPersistence);
    spaces = TestBed.inject(SpacePersistence);
    service = TestBed.inject(WalkPreferencePersistence);
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('reads nothing before a preference is stored', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });

    await expect(service.currentGardenId()).resolves.toBeNull();
    await expect(service.lastSpaceId(garden.id)).resolves.toBeNull();
  });

  it('stores the current garden and replaces it', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });

    await service.setCurrentGarden(kitchen.id);
    await expect(service.currentGardenId()).resolves.toBe(kitchen.id);
    await service.setCurrentGarden(orchard.id);
    await expect(service.currentGardenId()).resolves.toBe(orchard.id);
  });

  it('rejects a missing or disabled current garden and keeps the stored one', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    await service.setCurrentGarden(kitchen.id);
    await gardens.disableGarden(orchard.id);

    await expect(service.setCurrentGarden(orchard.id)).rejects.toBeInstanceOf(GardenUnavailable);
    await expect(service.setCurrentGarden('missing' as HortinisUuid)).rejects.toBeInstanceOf(
      GardenUnavailable,
    );
    await expect(service.currentGardenId()).resolves.toBe(kitchen.id);
  });

  it('remembers the last space of each garden independently', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const bed = await spaces.createSpace(kitchen.id, { name: 'North bed' });
    const patio = await spaces.createSpace(kitchen.id, { name: 'Patio container' });
    const row = await spaces.createSpace(orchard.id, { name: 'Apple row' });

    await service.setLastSpace(kitchen.id, bed.id);
    await service.setLastSpace(orchard.id, row.id);
    await service.setLastSpace(kitchen.id, patio.id);

    await expect(service.lastSpaceId(kitchen.id)).resolves.toBe(patio.id);
    await expect(service.lastSpaceId(orchard.id)).resolves.toBe(row.id);
  });

  it('rejects a space from another garden or a missing space', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const row = await spaces.createSpace(orchard.id, { name: 'Apple row' });

    await expect(service.setLastSpace(kitchen.id, row.id)).rejects.toBeInstanceOf(SpaceUnavailable);
    await expect(
      service.setLastSpace(kitchen.id, 'missing' as HortinisUuid),
    ).rejects.toBeInstanceOf(SpaceUnavailable);
    await expect(service.lastSpaceId(kitchen.id)).resolves.toBeNull();
  });

  it('rejects the last space of a disabled or missing garden', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });
    const bed = await spaces.createSpace(garden.id, { name: 'North bed' });
    await gardens.disableGarden(garden.id);

    await expect(service.setLastSpace(garden.id, bed.id)).rejects.toBeInstanceOf(GardenUnavailable);
    await expect(service.setLastSpace('missing' as HortinisUuid, bed.id)).rejects.toBeInstanceOf(
      GardenUnavailable,
    );
  });

  it("clears a garden's preferences when the garden is disabled", async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const bed = await spaces.createSpace(kitchen.id, { name: 'North bed' });
    const row = await spaces.createSpace(orchard.id, { name: 'Apple row' });
    await service.setCurrentGarden(kitchen.id);
    await service.setLastSpace(kitchen.id, bed.id);
    await service.setLastSpace(orchard.id, row.id);

    await gardens.disableGarden(kitchen.id);

    await expect(service.currentGardenId()).resolves.toBeNull();
    await expect(service.lastSpaceId(kitchen.id)).resolves.toBeNull();
    await expect(service.lastSpaceId(orchard.id)).resolves.toBe(row.id);
  });

  it('keeps the current garden when another garden is disabled', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    await service.setCurrentGarden(kitchen.id);

    await gardens.disableGarden(orchard.id);

    await expect(service.currentGardenId()).resolves.toBe(kitchen.id);
  });
});
