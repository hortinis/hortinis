import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { GardenPersistence } from './garden-persistence';
import {
  GardenUnavailable,
  SpaceNameBlank,
  SpaceNameTaken,
  SpacePersistence,
} from './space-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type HortinisUuid } from '../../utils/uuid-v7';

describe('SpacePersistence', () => {
  let database: HortinisDatabase;
  let gardens: GardenPersistence;
  let service: SpacePersistence;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-spaces-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    gardens = TestBed.inject(GardenPersistence);
    service = TestBed.inject(SpacePersistence);
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('creates a space with a UUIDv7 ID and retains it after reopening', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });

    const space = await service.createSpace(garden.id, { name: '  North bed ' });

    expect(space).toEqual({ id: space.id, gardenId: garden.id, name: 'North bed' });
    expect(Object.keys(space).sort()).toEqual(['gardenId', 'id', 'name']);
    expect(space.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    database.close();
    await database.open();
    await expect(service.listSpaces(garden.id)).resolves.toEqual([space]);
  });

  it("lists only the garden's spaces, in creation order", async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    const first = await service.createSpace(kitchen.id, { name: 'Zucchini bed' });
    const other = await service.createSpace(orchard.id, { name: 'Apple row' });
    const second = await service.createSpace(kitchen.id, { name: 'Allotment' });

    await expect(service.listSpaces(kitchen.id)).resolves.toEqual([first, second]);
    await expect(service.listSpaces(orchard.id)).resolves.toEqual([other]);
  });

  it('orders spaces by ID whatever the insertion order', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });
    const later = { id: '0190-b' as HortinisUuid, gardenId: garden.id, name: 'Later' };
    const earlier = { id: '0190-a' as HortinisUuid, gardenId: garden.id, name: 'Earlier' };
    await database.space.bulkAdd([later, earlier]);

    await expect(service.listSpaces(garden.id)).resolves.toEqual([earlier, later]);
  });

  it('rejects a space in a disabled garden', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });
    await gardens.disableGarden(garden.id);

    await expect(service.createSpace(garden.id, { name: 'Bed' })).rejects.toBeInstanceOf(
      GardenUnavailable,
    );
    await expect(database.space.count()).resolves.toBe(0);
  });

  it('rejects a space in a missing garden', async () => {
    await expect(
      service.createSpace('missing' as HortinisUuid, { name: 'Bed' }),
    ).rejects.toBeInstanceOf(GardenUnavailable);
    await expect(database.space.count()).resolves.toBe(0);
  });

  it('rejects a blank space name', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });

    await expect(service.createSpace(garden.id, { name: '   ' })).rejects.toBeInstanceOf(
      SpaceNameBlank,
    );
    await expect(database.space.count()).resolves.toBe(0);
  });

  it('rejects a name already used in the garden, ignoring case and spacing', async () => {
    const kitchen = await gardens.createGarden({ name: 'Kitchen garden' });
    const orchard = await gardens.createGarden({ name: 'Orchard' });
    await service.createSpace(kitchen.id, { name: 'North Bed' });

    await expect(service.createSpace(kitchen.id, { name: ' north bed ' })).rejects.toBeInstanceOf(
      SpaceNameTaken,
    );
    await expect(service.createSpace(orchard.id, { name: 'north bed' })).resolves.toMatchObject({
      name: 'north bed',
    });
    await expect(service.listSpaces(kitchen.id)).resolves.toHaveLength(1);
  });

  it('lets only one of two concurrent submissions of the same name succeed', async () => {
    const garden = await gardens.createGarden({ name: 'Kitchen garden' });

    const results = await Promise.allSettled([
      service.createSpace(garden.id, { name: 'North bed' }),
      service.createSpace(garden.id, { name: 'NORTH BED' }),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: expect.any(SpaceNameTaken),
    });
    await expect(database.space.count()).resolves.toBe(1);
  });
});
