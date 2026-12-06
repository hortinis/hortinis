import 'fake-indexeddb/auto';
import { ApplicationRef, ResourceDependencyError } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type CatalogRecordKind } from '../catalog-preview/catalog-record';
import { CropCatalog, type CropCatalogState } from './crop-catalog';

describe('CropCatalog', () => {
  let database: HortinisDatabase;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-crop-catalog-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  const release = (state: CropCatalogState | undefined) =>
    state?.status === 'installed' ? state.release : undefined;

  const bySubject = (a: { subjectId: string }, b: { subjectId: string }) =>
    a.subjectId.localeCompare(b.subjectId);
  /** Catalog records come in storage order; the crop search rule sorts them for display. */
  const sorted = (state: CropCatalogState | undefined) =>
    state?.status === 'installed' ? { ...state, crops: [...state.crops].sort(bySubject) } : state;

  async function settled(read: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 100 && !read(); attempt++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(read()).toBe(true);
  }

  function install(files: Map<string, Buffer>): Promise<void> {
    return TestBed.inject(CatalogPreviewService).import(
      [...files].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
  }

  it('offers own names only when no catalog is installed', async () => {
    const crops = TestBed.runInInjectionContext(() => TestBed.inject(CropCatalog).crops());

    await settled(() => crops.value()?.status === 'none');
  });

  it('reports an error when the active catalog cannot be read', async () => {
    const failure = new Error('Storage failed.');
    vi.spyOn(TestBed.inject(CatalogPersistence), 'activeSnapshot').mockRejectedValue(failure);
    const crops = TestBed.runInInjectionContext(() => TestBed.inject(CropCatalog).crops());

    await settled(() => crops.status() === 'error');
    expect(crops.error()).toBeInstanceOf(ResourceDependencyError);
  });

  it('lists the crops of the synthetic catalog with their cultivars as varieties', async () => {
    await install(previewFixture({ bilingual: true }));
    const crops = TestBed.runInInjectionContext(() => TestBed.inject(CropCatalog).crops());

    await settled(() => crops.value()?.status === 'installed');
    expect(sorted(crops.value())).toEqual({
      status: 'installed',
      release: '1.0.0',
      crops: [
        {
          subjectId: 'plant',
          names: { en: 'Fixture plant', fr: 'French fixture plant' },
          varieties: [
            {
              subjectId: 'cultivar',
              names: { en: 'Fixture cultivar', fr: 'Fixture cultivar' },
            },
          ],
        },
        { subjectId: 'growing_type', names: { en: 'English growing type' }, varieties: [] },
      ].sort(bySubject),
    });
  });

  it('follows the active snapshot when another release is installed or rolled back', async () => {
    await install(previewFixture());
    const crops = TestBed.runInInjectionContext(() => TestBed.inject(CropCatalog).crops());
    await settled(() => crops.value()?.status === 'installed');
    // The growing type has no common name in this fixture, so it is not offered.
    expect(crops.value()).toMatchObject({
      release: '1.0.0',
      crops: [{ subjectId: 'plant', names: { en: 'Fixture plant' } }],
    });

    await install(previewFixture({ bilingual: true, version: '2.0.0' }));
    await settled(() => release(crops.value()) === '2.0.0');
    expect(sorted(crops.value())).toMatchObject({
      crops: [{ subjectId: 'growing_type' }, { subjectId: 'plant' }],
    });

    await TestBed.inject(CatalogPreviewService).rollback();
    await settled(() => release(crops.value()) === '1.0.0');
  });

  it('offers generic and growing-type concepts only and prefers preferred common names', async () => {
    const snapshotId = 'snapshot';
    const entries: [CatalogRecordKind, Record<string, unknown>, string?][] = [
      ['plant-concept', { id: 'generic', kind: 'generic', status: 'active' }],
      ['plant-concept', { id: 'unkinded', status: 'active' }],
      ['plant-concept', { id: 'type', kind: 'growing-type', status: 'active' }],
      ['plant-concept', { id: 'group', kind: 'crop-use-group', status: 'active' }],
      ['plant-concept', { id: 'scope', kind: 'production-scope', status: 'active' }],
      ['plant-concept', { id: 'accession', kind: 'supplier-accession', status: 'active' }],
      ['plant-concept', { id: 'retired', kind: 'generic', status: 'retired' }],
      ['plant-concept', { id: 'nameless', kind: 'generic', status: 'active' }],
      [
        'cultivar',
        { id: 'kept', plantConceptId: 'type', denomination: 'Contender', status: 'active' },
      ],
      ['cultivar', { id: 'gone', plantConceptId: 'type', denomination: 'Old', status: 'retired' }],
      ['cultivar', { id: 'orphan', plantConceptId: 'group', denomination: 'X', status: 'active' }],
    ];
    const names: [string, string, string, 'common' | 'alias', boolean][] = [
      ['generic', 'en', 'English generic', 'common', true],
      ['generic', 'fr-FR', 'Autre nom', 'common', false],
      ['generic', 'fr-FR', 'Nom générique', 'common', true],
      ['unkinded', 'en', 'English unkinded', 'common', true],
      ['unkinded', 'de', 'Deutsch', 'common', true],
      ['type', 'en', 'English type', 'common', true],
      ['type', 'fr', 'Alias', 'alias', true],
      ['type', 'fr', 'Haricot nain', 'common', false],
      ['group', 'en', 'Winter squash for storage', 'common', true],
      ['scope', 'en', 'PDO production', 'common', true],
      ['accession', 'en', 'Supplier accession', 'common', true],
      ['retired', 'en', 'Retired', 'common', true],
    ];
    names.forEach(([subject, languageTag, value, kind, preferred], index) =>
      entries.push([
        'localized-name',
        { id: `name-${index}`, languageTag, value, kind, preferred },
        subject,
      ]),
    );
    await database.catalogRecords.bulkAdd(
      entries.map(([kind, record, subjectId]) => ({
        snapshotId,
        id: String(record['id']),
        kind,
        record: record as { id: string },
        ...(subjectId ? { subjectId } : {}),
      })),
    );
    await database.catalogState.put({
      id: 'preview',
      active: {
        id: snapshotId,
        catalogVersion: '2026.12.1',
        generatedAt: '2026-12-01T00:00:00Z',
        profile: 'dev-validation',
        schemaVersion: '1.0.0',
        recordCount: entries.length,
      },
    });
    const crops = TestBed.runInInjectionContext(() => TestBed.inject(CropCatalog).crops());

    await settled(() => crops.value()?.status === 'installed');
    expect(sorted(crops.value())).toEqual({
      status: 'installed',
      release: '2026.12.1',
      crops: [
        {
          subjectId: 'generic',
          names: { en: 'English generic', fr: 'Nom générique' },
          varieties: [],
        },
        {
          subjectId: 'type',
          names: { en: 'English type', fr: 'Haricot nain' },
          varieties: [{ subjectId: 'kept', names: { en: 'Contender', fr: 'Contender' } }],
        },
        { subjectId: 'unkinded', names: { en: 'English unkinded' }, varieties: [] },
      ],
    });
  });
});
