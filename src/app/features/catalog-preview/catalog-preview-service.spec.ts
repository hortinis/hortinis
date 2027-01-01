import { TestBed } from '@angular/core/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CatalogPreviewService } from './catalog-preview-service';
import type { CatalogFile } from './catalog-release';

describe('Catalog preview import', () => {
  let database: HortinisDatabase;
  let service: CatalogPreviewService;

  beforeEach(() => {
    database = new HortinisDatabase(`catalog-preview-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    service = TestBed.inject(CatalogPreviewService);
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  it('keeps independent facts, subject scope and pending rights across reopening', async () => {
    await run(previewFixture());
    database.close();
    await database.open();

    const preview = (await service.browse())!;
    expect(preview.active.catalogVersion).toBe('1.0.0');
    expect(preview.subjects.map(({ kind }) => kind).sort()).toEqual([
      'cultivar',
      'generic',
      'growing-type',
    ]);

    const plant = await service.subject(preview.active.id, 'plant');
    expect(plant?.claims.map(({ id }) => id).sort()).toEqual(['alternative', 'fact']);
    expect(plant?.claims[0]?.provenance[0]).toMatchObject({
      decision: 'pending-review',
      sourceReleaseId: 'release',
      sourceManifestId: 'source_manifest',
    });
    expect(plant?.claims[0]?.geographyType).toBe('unknown');
    expect((await service.subject(preview.active.id, 'growing_type'))?.claims).toEqual([]);
    expect(
      (await service.subject(preview.active.id, 'cultivar'))?.claims.map(({ id }) => id),
    ).toEqual(['rule']);
  });

  it('validates bilingual records and preserves their wording', async () => {
    await run(previewFixture({ bilingual: true }));
    const preview = (await service.browse())!;
    expect(preview.subjects.find(({ id }) => id === 'plant')?.labels).toEqual({
      en: { text: 'Fixture plant', languageTag: 'en' },
      fr: { text: 'French fixture plant', languageTag: 'fr-FR' },
    });
    expect(preview.subjects.find(({ id }) => id === 'growing_type')?.labels.fr).toEqual({
      text: 'English growing type',
      languageTag: 'en',
    });
    const plant = await service.subject(preview.active.id, 'plant');
    expect(plant?.claims.find(({ id }) => id === 'bilingual_fact')?.raw['value']).toEqual({
      basis: 'crop-use',
      groups: [{ en: 'English display text', fr: 'French display text' }, 'Recorded display text'],
    });
  });

  it.each([
    ['invalid records', { invalidRecord: true }, /Schema validation failed.*plant-fact/],
    ['unsupported schemas', { schemaVersion: '1.1.0' }, /supports schema 1.0.0/],
    [
      'unsupported minimum versions',
      { minimumConsumerVersion: '1.0.0' },
      /unsupported consumer version/,
    ],
    ['commercial profiles', { profile: 'reviewed-catalog' }, /dev-validation profile/],
    ['schema drift', { schemaDrift: true }, /differs from the pinned/],
    ['broken references', { brokenReference: true }, /Broken cultivation-context reference/],
    [
      'references to the wrong family',
      { wrongReferenceType: true },
      /Broken cultivation-context reference/,
    ],
    ['duplicate IDs', { duplicateId: true }, /duplicate record ID/],
    ['bad counts', { badCount: true }, /Record count check failed/],
    ['nested paths', { path: 'nested/plant-fact.jsonl.gz' }, /artifact path/],
    ['unsafe paths', { path: '../plant-fact.jsonl.gz' }, /Schema validation failed|artifact path/],
    [
      'paths with a newline',
      { path: 'plant-fact.jsonl.gz\n' },
      /Schema validation failed|artifact path/,
    ],
  ])('rejects %s without changing the active snapshot', async (_label, options, message) => {
    await run(previewFixture());
    const original = await database.catalogState.get('preview');
    await expect(run(previewFixture({ ...options, version: '2.0.0' }))).rejects.toThrow(message);
    expect(await database.catalogState.get('preview')).toEqual(original);
  });

  it('checks all files and hashes before staging', async () => {
    const missing = previewFixture();
    missing.delete('plant-fact.jsonl.gz');
    await expect(run(missing)).rejects.toThrow(
      'Missing required catalog file: plant-fact.jsonl.gz',
    );
    const corrupt = previewFixture();
    const bytes = corrupt.get('plant-fact.jsonl.gz')!;
    bytes[bytes.length - 1]! ^= 1;
    await expect(run(corrupt)).rejects.toThrow('SHA-256 check failed');
    await expect(database.catalogState.count()).resolves.toBe(0);
  });

  it.each([
    [
      'plant-fact.jsonl.gz',
      (bytes: Buffer) => {
        // Adjust the gzip header timestamp without changing the payload or size.
        const replacement = Buffer.from(bytes);
        replacement[4]! ^= 1;
        return replacement;
      },
    ],
    [
      'source-manifests.json',
      (bytes: Buffer) =>
        Buffer.from(bytes.toString().replace('Fixture provider', 'Changed provider')),
    ],
    [
      'yield-and-spacing-review.json',
      (bytes: Buffer) => Buffer.from(bytes.toString().replace('3.0.0', '4.0.0')),
    ],
    [
      'schemas.json',
      (bytes: Buffer) => {
        const { $schema, ...bundle } = JSON.parse(bytes.toString());
        return Buffer.from(JSON.stringify({ ...bundle, $schema }));
      },
    ],
  ])('rejects a changed %s before parsing its second read', async (name, replace) => {
    await run(previewFixture());
    await run(previewFixture({ version: '2.0.0' }));
    const before = await database.catalogState.get('preview');
    const originalCount = await database.catalogRecords.count();
    const fixture = previewFixture({
      version: '3.0.0',
      yieldSpacingReview: { catalogVersion: '3.0.0', publishable: false, reviews: [] },
    });
    const original = fixture.get(name)!;
    const replacement = Uint8Array.from(replace(original));
    expect(replacement.byteLength).toBe(original.byteLength);
    expect(replacement).not.toEqual(Uint8Array.from(original));

    const read = vi
      .fn()
      .mockResolvedValue(replacement.buffer)
      .mockResolvedValueOnce(Uint8Array.from(original).buffer);
    const selected = selectFiles(fixture).map((file) =>
      file.name === name ? { ...file, arrayBuffer: read } : file,
    );

    await expect(service.import(selected, new AbortController().signal)).rejects.toThrow(
      `SHA-256 check failed for ${name}`,
    );
    expect(read).toHaveBeenCalledTimes(2);
    expect(await database.catalogState.get('preview')).toEqual(before);
    await expect(database.catalogRecords.count()).resolves.toBe(originalCount);
  });

  it('stores internal review metadata outside the catalog records and rejects a mismatched release', async () => {
    const yieldSpacingReview = { catalogVersion: '1.0.0', publishable: false, reviews: [] };
    await run(previewFixture({ yieldSpacingReview }));
    const active = (await service.browse())!.active;
    expect(active.yieldSpacingReview).toEqual(yieldSpacingReview);
    expect(active.recordCount).toBe(await database.catalogRecords.count());

    await expect(run(previewFixture({ version: '2.0.0', yieldSpacingReview }))).rejects.toThrow(
      'Yield and spacing metadata does not match',
    );
    expect((await service.browse())?.active).toEqual(active);
  });

  it('rejects review records scoped to a subject missing from the catalog', async () => {
    const yieldSpacingReview = {
      catalogVersion: '1.0.0',
      publishable: false,
      reviews: [
        {
          id: 'pr_1',
          revision: 1,
          latest: true,
          plant: {
            label: 'Missing',
            catalogSubjectId: 'c4-plant-concepts-missing',
            scopeNotes: '',
          },
          packet: { sha256: '0'.repeat(64) },
          scopes: [],
          evidence: [],
          claims: [],
          approval: null,
        },
      ],
    };
    await expect(run(previewFixture({ yieldSpacingReview }))).rejects.toThrow(
      'Yield and spacing metadata does not match',
    );
    await expect(service.browse()).resolves.toBeUndefined();
  });

  it('rejects duplicate keys in the selected manifest', async () => {
    const files = previewFixture();
    const manifest = files.get('manifest.json')!.toString();
    files.set('manifest.json', Buffer.from('{"schemaVersion":"1.1.0",' + manifest.slice(1)));
    await expect(run(files)).rejects.toThrow('Invalid UTF-8 or JSON in manifest.json');
    await expect(database.catalogState.count()).resolves.toBe(0);
  });

  it('preserves the active preview after cancellation with a staged batch', async () => {
    await run(previewFixture());
    const before = (await service.browse())!.active;
    const controller = new AbortController();
    const persistence = TestBed.inject(CatalogPersistence);
    const append = persistence.append.bind(persistence);
    vi.spyOn(persistence, 'append').mockImplementationOnce(async (id, rows) => {
      await append(id, rows);
      controller.abort();
    });
    await expect(
      run(previewFixture({ version: '2.0.0' }), controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect((await service.browse())?.active).toEqual(before);
    await expect(database.catalogRecords.count()).resolves.toBe(before.recordCount);
  });

  it('reclaims an abandoned stage and fences out its former writer', async () => {
    const persistence = TestBed.inject(CatalogPersistence);
    await run(previewFixture());
    const abandoned = await persistence.begin();
    await persistence.append(abandoned, [{ kind: 'source', record: { id: 'abandoned' } }]);
    await run(previewFixture({ version: '2.0.0' }));
    await expect(persistence.append(abandoned, [])).rejects.toThrow('replaced');
    await expect(
      database.catalogRecords.where('snapshotId').equals(abandoned).count(),
    ).resolves.toBe(0);
  });

  it('preserves both snapshots when the activation transaction hits quota', async () => {
    await run(previewFixture());
    await run(previewFixture({ version: '2.0.0' }));
    const before = await database.catalogState.get('preview');
    const put = database.catalogState.put.bind(database.catalogState);
    vi.spyOn(database.catalogState, 'put').mockImplementation((state) => {
      if (state.active?.catalogVersion === '3.0.0') {
        throw new DOMException('Simulated browser quota failure', 'QuotaExceededError');
      }
      return put(state);
    });
    await expect(run(previewFixture({ version: '3.0.0' }))).rejects.toMatchObject({
      name: 'QuotaExceededError',
    });
    expect(await database.catalogState.get('preview')).toEqual(before);
    await expect(
      database.catalogRecords.where('snapshotId').equals(before!.previous!.id).count(),
    ).resolves.toBe(before!.previous!.recordCount);
  });

  it('preserves the active preview when a staged write hits quota', async () => {
    await run(previewFixture());
    const before = await database.catalogState.get('preview');
    vi.spyOn(database.catalogRecords, 'bulkAdd').mockImplementationOnce(() => {
      throw new DOMException('Simulated browser quota failure', 'QuotaExceededError');
    });
    await expect(run(previewFixture({ version: '2.0.0' }))).rejects.toMatchObject({
      name: 'QuotaExceededError',
    });
    expect(await database.catalogState.get('preview')).toEqual(before);
    await expect(database.catalogRecords.count()).resolves.toBe(before!.active!.recordCount);
  });

  it('names the file with a kind of record it does not know', async () => {
    const files = previewFixture();
    const manifest = files.get('manifest.json')!.toString();
    files.set(
      'manifest.json',
      Buffer.from(manifest.replace('schema:v1:cultivar"', 'schema:v1:pest-record"')),
    );
    await expect(run(files)).rejects.toThrow('Unsupported record schema in cultivar.jsonl.gz.');
  });

  it('imports the active version again from files, and keeps it as the previous one', async () => {
    await run(previewFixture());
    const first = (await service.browse())!.active;
    await run(previewFixture());
    const { active, previous } = (await service.browse())!;
    expect(active.catalogVersion).toBe('1.0.0');
    expect(active.id).not.toBe(first.id);
    expect(previous).toEqual(first);
  });

  it('restores the previous validated snapshot after reopening', async () => {
    await run(previewFixture());
    const first = (await service.browse())!.active;
    await run(previewFixture({ version: '2.0.0' }));
    database.close();
    await database.open();
    await service.rollback();
    expect((await service.browse())?.active).toEqual(first);
    expect((await service.browse())?.previous?.catalogVersion).toBe('2.0.0');
  });

  function run(files: Map<string, Buffer>, signal = new AbortController().signal) {
    return service.import(selectFiles(files), signal);
  }

  function selectFiles(files: Map<string, Buffer>): CatalogFile[] {
    return [...files].map(([name, bytes]) => ({
      name,
      size: bytes.length,
      arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
    }));
  }
});
