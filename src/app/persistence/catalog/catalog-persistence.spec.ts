import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { HortinisDatabase } from '../hortinis-database';
import { CatalogPersistence } from './catalog-persistence';

describe('CatalogPersistence.withSnapshot', () => {
  let database: HortinisDatabase;
  let persistence: CatalogPersistence;

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-catalog-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    persistence = TestBed.inject(CatalogPersistence);
    const entry = (snapshotId: string, id: string, kind: 'review' | 'plant-fact') => ({
      snapshotId,
      id,
      kind,
      record: { id, from: snapshotId },
      ...(kind === 'plant-fact' ? { subjectId: 'bean' } : {}),
    });
    await database.catalogRecords.bulkAdd([
      entry('new', 'a', 'review'),
      entry('new', 'b', 'review'),
      entry('new', 'fact', 'plant-fact'),
      entry('old', 'a', 'review'),
      entry('old', 'gone', 'review'),
    ]);
    await database.catalogState.put({
      id: 'preview',
      active: {
        id: 'new',
        catalogVersion: '2.0.0',
        generatedAt: '2026-12-01T00:00:00Z',
        profile: 'dev-validation',
        schemaVersion: '1.0.0',
        recordCount: 3,
      },
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('gives the records of one snapshot, by kind and by subject', async () => {
    const ids = await persistence.withSnapshot('new', async ({ byKind, bySubject }) =>
      [await byKind('review'), await bySubject('bean')].map((entries) =>
        entries.map(({ record }) => record.id),
      ),
    );
    expect(ids).toEqual([['a', 'b'], ['fact']]);
  });

  it('requests each ID once and leaves out those not in the snapshot', async () => {
    const request = vi.spyOn(database.catalogRecords, 'bulkGet');
    const found = await persistence.withSnapshot('new', ({ getMany }) =>
      getMany(['b', 'a', 'gone', 'b']),
    );
    expect([...found!]).toEqual([
      ['b', { id: 'b', from: 'new' }],
      ['a', { id: 'a', from: 'new' }],
    ]);
    expect(request.mock.calls).toEqual([
      [
        [
          ['new', 'b'],
          ['new', 'a'],
          ['new', 'gone'],
        ],
      ],
    ]);
  });

  it('reads nothing from a snapshot that is not active', async () => {
    const project = vi.fn();
    await expect(persistence.withSnapshot('old', project)).resolves.toBeUndefined();
    expect(project).not.toHaveBeenCalled();
  });
});
