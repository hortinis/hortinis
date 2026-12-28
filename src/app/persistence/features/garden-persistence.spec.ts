import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import {
  GardenPersistence,
  LastFrostInvalid,
  RecordNotFound,
  SizeInvalid,
  SpacesOutside,
} from './garden-persistence';
import { GardenUnavailable, SpacePersistence } from './space-persistence';
import { HortinisDatabase } from '../hortinis-database';

describe('GardenPersistence', () => {
  let database: HortinisDatabase;
  let service: GardenPersistence;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-gardens-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    service = TestBed.inject(GardenPersistence);
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('keeps storage records out of the returned gardens', async () => {
    const garden = await service.createGarden({ name: 'Kitchen garden' });
    expect(Object.keys(garden).sort()).toEqual(['enabled', 'id', 'name']);
  });

  it('trims the garden name', async () => {
    const garden = await service.createGarden({ name: '  Kitchen garden ' });
    expect(garden.name).toBe('Kitchen garden');
    await expect(database.garden.get(garden.id)).resolves.toMatchObject({ name: 'Kitchen garden' });
  });

  it('creates gardens locally and retains them after reopening', async () => {
    const first = await service.createGarden({ name: 'Kitchen garden' });
    const second = await service.createGarden({ name: 'Orchard' });
    expect(first.id).not.toBe(second.id);
    expect(first.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    database.close();
    await database.open();
    await expect(service.listEnabledGardens()).resolves.toEqual([first, second]);
  });

  it('hides a deleted garden while retaining independent gardens', async () => {
    const first = await service.createGarden({ name: 'Kitchen garden' });
    const second = await service.createGarden({ name: 'Orchard' });
    await service.disableGarden(first.id);
    await expect(service.listEnabledGardens()).resolves.toEqual([second]);
    await expect(database.garden.get(first.id)).resolves.toEqual({ ...first, enabled: false });
  });

  it('rejects deletion of a missing garden', async () => {
    const garden = await service.createGarden({ name: 'Kitchen garden' });
    await database.garden.delete(garden.id);
    await expect(service.disableGarden(garden.id)).rejects.toBeInstanceOf(RecordNotFound);
  });

  describe('size', () => {
    it('sets a size rounded to the centimetre and keeps it after reopening', async () => {
      const garden = await service.createGarden({ name: 'Home' });

      await expect(service.setSize(garden.id, { width: 12.504, length: 8 })).resolves.toEqual({
        ...garden,
        size: { width: 12.5, length: 8 },
      });
      database.close();
      await database.open();
      await expect(service.listEnabledGardens()).resolves.toEqual([
        { ...garden, size: { width: 12.5, length: 8 } },
      ]);
    });

    it('refuses an invalid size, a missing garden and a size below a drawn space', async () => {
      const garden = await service.createGarden({ name: 'Home' });
      await service.setSize(garden.id, { width: 12, length: 8 });
      const spaces = TestBed.inject(SpacePersistence);
      const bed = await spaces.createSpace(garden.id, { name: 'East bed' });
      await spaces.place(garden.id, bed.id, { x: 9.5, y: 0.5, width: 2, length: 7 });

      await expect(service.setSize(garden.id, { width: 0, length: 8 })).rejects.toBeInstanceOf(
        SizeInvalid,
      );
      await expect(service.setSize(garden.id, { width: 11.49, length: 8 })).rejects.toBeInstanceOf(
        SpacesOutside,
      );
      await expect(service.setSize(garden.id, { width: 11.5, length: 7.5 })).resolves.toMatchObject(
        {
          size: { width: 11.5, length: 7.5 },
        },
      );
      await service.disableGarden(garden.id);
      await expect(service.setSize(garden.id, { width: 12, length: 8 })).rejects.toBeInstanceOf(
        GardenUnavailable,
      );
    });
  });

  describe('last spring frost', () => {
    it('sets, corrects and clears the answer, and keeps it with the rest', async () => {
      const garden = await service.createGarden({ name: 'Home' });
      const date = { kind: 'date', month: 3, day: 6, origin: 'open-meteo' } as const;
      await service.setLastFrost(garden.id, date);
      await service.setSize(garden.id, { width: 12, length: 8 });
      const size = { width: 12, length: 8 };
      await expect(service.listEnabledGardens()).resolves.toEqual([
        { ...garden, size, lastFrost: date },
      ]);

      const none = { kind: 'none', origin: 'gardener' } as const;
      await service.setLastFrost(garden.id, none);
      await expect(service.listEnabledGardens()).resolves.toEqual([
        { ...garden, size, lastFrost: none },
      ]);

      await service.setLastFrost(garden.id, undefined);
      await expect(service.listEnabledGardens()).resolves.toEqual([{ ...garden, size }]);
    });

    it.each([
      [2, 28, true],
      [2, 29, false],
      [4, 31, false],
      [12, 31, true],
      [13, 1, false],
      [0, 1, false],
      [3, 0, false],
      [3, 1.5, false],
    ])('takes month %d day %d: %s', async (month, day, valid) => {
      const { id } = await service.createGarden({ name: 'Home' });
      const command = service.setLastFrost(id, { kind: 'date', month, day, origin: 'gardener' });
      await (valid
        ? expect(command).resolves.toBeUndefined()
        : expect(command).rejects.toBeInstanceOf(LastFrostInvalid));
    });

    it('refuses a removed garden', async () => {
      const { id } = await service.createGarden({ name: 'Home' });
      await service.disableGarden(id);
      await expect(
        service.setLastFrost(id, { kind: 'none', origin: 'gardener' }),
      ).rejects.toBeInstanceOf(GardenUnavailable);
    });
  });
});
