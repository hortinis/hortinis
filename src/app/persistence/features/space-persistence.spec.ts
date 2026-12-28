import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { GardenPersistence } from './garden-persistence';
import {
  GardenUnavailable,
  GardenWithoutSize,
  OutsideGarden,
  RectangleInvalid,
  SpaceNameBlank,
  SpaceNameTaken,
  SpaceOverlap,
  SpacePersistence,
  SpaceUnavailable,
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

  describe('on the plan', () => {
    let gardenId: HortinisUuid;
    let north: HortinisUuid;
    let west: HortinisUuid;

    beforeEach(async () => {
      gardenId = (await gardens.createGarden({ name: 'Home' })).id;
      north = (await service.createSpace(gardenId, { name: 'North bed' })).id;
      west = (await service.createSpace(gardenId, { name: 'West bed' })).id;
    });

    it('refuses a garden without a size', async () => {
      await expect(
        service.place(gardenId, north, { x: 0, y: 0, width: 1, length: 1 }),
      ).rejects.toBeInstanceOf(GardenWithoutSize);
    });

    it('places, moves and resizes a space, rounded, keeping the walk order', async () => {
      await gardens.setSize(gardenId, { width: 12, length: 8 });

      await service.place(gardenId, west, { x: 0.5, y: 2.5, width: 4, length: 1.8 });
      const moved = await service.place(gardenId, west, {
        x: 0.504,
        y: 2.6,
        width: 4.001,
        length: 2,
      });

      expect(moved.rectangle).toEqual({ x: 0.5, y: 2.6, width: 4, length: 2 });
      await expect(service.listSpaces(gardenId)).resolves.toEqual([
        { id: north, gardenId, name: 'North bed' },
        {
          id: west,
          gardenId,
          name: 'West bed',
          rectangle: { x: 0.5, y: 2.6, width: 4, length: 2 },
        },
      ]);
    });

    it('refuses a rectangle that is invalid, outside or overlapping, touching is fine', async () => {
      await gardens.setSize(gardenId, { width: 12, length: 8 });
      await service.place(gardenId, north, { x: 0.5, y: 0.5, width: 6, length: 1.2 });

      await expect(
        service.place(gardenId, west, { x: 0, y: 0, width: 0, length: 1 }),
      ).rejects.toBeInstanceOf(RectangleInvalid);
      await expect(
        service.place(gardenId, west, { x: 8.01, y: 0, width: 4, length: 1 }),
      ).rejects.toBeInstanceOf(OutsideGarden);
      await expect(
        service.place(gardenId, west, { x: 0.5, y: 1.69, width: 4, length: 1 }),
      ).rejects.toBeInstanceOf(SpaceOverlap);
      await expect(
        service.place(gardenId, west, { x: 0.5, y: 1.7, width: 4, length: 1 }),
      ).resolves.toMatchObject({ rectangle: { x: 0.5, y: 1.7, width: 4, length: 1 } });
      // A space never overlaps itself when it moves.
      await expect(
        service.place(gardenId, north, { x: 0.5, y: 0.6, width: 6, length: 1.1 }),
      ).resolves.toMatchObject({ rectangle: { y: 0.6 } });
    });

    it('takes a space off the plan and keeps it', async () => {
      await gardens.setSize(gardenId, { width: 12, length: 8 });
      await service.place(gardenId, north, { x: 0, y: 0, width: 1, length: 1 });

      await service.removeFromPlan(gardenId, north);

      await expect(service.listSpaces(gardenId)).resolves.toEqual([
        { id: north, gardenId, name: 'North bed' },
        { id: west, gardenId, name: 'West bed' },
      ]);
    });

    it('refuses a space of another garden', async () => {
      const orchard = await gardens.createGarden({ name: 'Orchard' });
      await gardens.setSize(orchard.id, { width: 12, length: 8 });

      await expect(
        service.place(orchard.id, north, { x: 0, y: 0, width: 1, length: 1 }),
      ).rejects.toBeInstanceOf(SpaceUnavailable);
      await expect(service.removeFromPlan(orchard.id, north)).rejects.toBeInstanceOf(
        SpaceUnavailable,
      );
    });
  });

  it('sets and clears the sun of a space, which moving it keeps', async () => {
    const garden = await gardens.createGarden({ name: 'Home' });
    await gardens.setSize(garden.id, { width: 12, length: 8 });
    const space = await service.createSpace(garden.id, { name: 'East bed' });
    const rectangle = { x: 0, y: 0, width: 2, length: 1 };

    await service.setSun(garden.id, space.id, 'partial-shade');
    await service.place(garden.id, space.id, rectangle);
    await expect(service.listSpaces(garden.id)).resolves.toEqual([
      { ...space, rectangle, sun: 'partial-shade' },
    ]);

    await service.setSun(garden.id, space.id, undefined);
    await expect(service.listSpaces(garden.id)).resolves.toEqual([{ ...space, rectangle }]);
  });

  it('refuses the sun of another garden’s space and of a removed garden', async () => {
    const garden = await gardens.createGarden({ name: 'Home' });
    const other = await gardens.createGarden({ name: 'Other' });
    const space = await service.createSpace(garden.id, { name: 'East bed' });

    await expect(service.setSun(other.id, space.id, 'shade')).rejects.toBeInstanceOf(
      SpaceUnavailable,
    );
    await gardens.disableGarden(garden.id);
    await expect(service.setSun(garden.id, space.id, 'shade')).rejects.toBeInstanceOf(
      GardenUnavailable,
    );
  });
});
