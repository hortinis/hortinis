import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { GardenService } from './garden-service';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';

describe('GardenService', () => {
  let database: HortinisDatabase;
  let service: GardenService;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-garden-service-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    service = TestBed.inject(GardenService);
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('sets the garden size and maps each refusal', async () => {
    const garden = await service.createGarden({ name: 'Home' });

    await expect(service.setSize(garden.id, { width: 12.5, length: 8 })).resolves.toEqual({
      ok: true,
      value: { ...garden, size: { width: 12.5, length: 8 } },
    });
    await expect(service.setSize(garden.id, { width: Number.NaN, length: 8 })).resolves.toEqual({
      ok: false,
      failure: 'size-invalid',
    });
    const spaces = TestBed.inject(SpacePersistence);
    const bed = await spaces.createSpace(garden.id, { name: 'East bed' });
    await spaces.place(garden.id, bed.id, { x: 10, y: 0, width: 2, length: 1 });
    await expect(service.setSize(garden.id, { width: 11.99, length: 8 })).resolves.toEqual({
      ok: false,
      failure: 'spaces-outside',
    });
    await service.deleteGarden(garden.id);
    await expect(service.setSize(garden.id, { width: 12, length: 8 })).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
  });

  it('sets the last spring frost and maps each refusal', async () => {
    const { id } = await service.createGarden({ name: 'Home' });
    const frost = { kind: 'date', month: 3, day: 6, origin: 'gardener' } as const;

    await expect(service.setLastFrost(id, frost)).resolves.toEqual({ ok: true });
    await expect(service.setLastFrost(id, { ...frost, month: 2, day: 29 })).resolves.toEqual({
      ok: false,
      failure: 'frost-invalid',
    });
    await service.deleteGarden(id);
    await expect(service.setLastFrost(id, undefined)).resolves.toEqual({
      ok: false,
      failure: 'garden-unavailable',
    });
  });
});
