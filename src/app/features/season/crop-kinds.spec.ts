import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { CropKinds } from './crop-kinds';

describe('CropKinds', () => {
  let database: HortinisDatabase;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-crop-kinds-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('has none without a catalog', async () => {
    expect((await TestBed.inject(CropKinds).read()).size).toBe(0);
  });

  it('gives every crop the kind a run gives it, growing types with their broader crop', async () => {
    await TestBed.inject(CatalogPreviewService).import(
      [...previewFixture({ gardenPlanning: true })].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
    const kinds = await TestBed.inject(CropKinds).read();
    const ids = [...kinds.keys()];
    const facts = await TestBed.inject(CatalogEvidenceService).readPlanningFacts(
      ids.map((subjectId) => ({
        crop: { source: 'catalog', subjectId, release: '1.0.0', names: {} },
      })),
    );
    expect([...kinds.values()]).toEqual(
      facts.map((item) => (item.status === 'facts' ? item.kind : undefined)),
    );
    expect(kinds.get('planning_rye')).toBe('green-manure');
    expect(kinds.get('planning_asparagus')).toBe('lasting');
    expect(kinds.get('planning_cherry_tomato')).toBe('crop');
  });
});
