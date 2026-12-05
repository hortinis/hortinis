import 'fake-indexeddb/auto';
import {
  ApplicationRef,
  createEnvironmentInjector,
  EnvironmentInjector,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HortinisDatabase } from './hortinis-database';
import { liveResource } from './live-resource';
import { type HortinisUuid } from '../utils/uuid-v7';

const first = 'g1' as HortinisUuid;
const second = 'g2' as HortinisUuid;

describe('liveResource', () => {
  let database: HortinisDatabase;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-live-${crypto.randomUUID()}`);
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

  it('follows writes committed after the first read', async () => {
    const names = TestBed.runInInjectionContext(() =>
      liveResource({
        query: async () => (await database.garden.toArray()).map(({ name }) => name),
      }),
    );
    await settled(() => names.hasValue());
    expect(names.value()).toEqual([]);

    await database.garden.add({ id: first, name: 'Kitchen garden', enabled: true });
    await settled(() => names.value()?.length === 1);
    expect(names.value()).toEqual(['Kitchen garden']);
  });

  it('runs again when its parameters change and stays idle without them', async () => {
    await database.garden.bulkAdd([
      { id: first, name: 'Kitchen garden', enabled: true },
      { id: second, name: 'Orchard', enabled: true },
    ]);
    const id = signal<HortinisUuid | undefined>(undefined);
    const garden = TestBed.runInInjectionContext(() =>
      liveResource({ params: id, query: (key) => database.garden.get(key) }),
    );
    await TestBed.inject(ApplicationRef).whenStable();
    expect(garden.status()).toBe('idle');

    id.set(first);
    await settled(() => garden.value()?.name === 'Kitchen garden');
    id.set(second);
    await settled(() => garden.value()?.name === 'Orchard');
  });

  it('reports query failures as resource errors', async () => {
    const failing = TestBed.runInInjectionContext(() =>
      liveResource({
        query: () => Promise.reject(new Error('Query failed.')),
      }),
    );
    await settled(() => failing.status() === 'error');
    expect(failing.error()?.message).toBe('Query failed.');
  });

  it('stops querying when its injector is destroyed', async () => {
    const injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    let runs = 0;
    const count = liveResource({
      injector,
      query: () => {
        runs++;
        return database.garden.count();
      },
    });
    await settled(() => count.hasValue());
    const runsBeforeDestroy = runs;

    injector.destroy();
    await database.garden.add({ id: first, name: 'Kitchen garden', enabled: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(runs).toBe(runsBeforeDestroy);
  });
});
