import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type PlantName } from '../planting';
import { CatalogEvidenceService, type EvidencePlanting } from './catalog-evidence';

const catalog = (subjectId: string): PlantName => ({
  source: 'catalog',
  subjectId,
  release: '1.0.0',
  names: {},
});

describe('CatalogEvidenceService', () => {
  let database: HortinisDatabase;
  let service: CatalogEvidenceService;

  beforeEach(() => {
    database = new HortinisDatabase(`hortinis-catalog-evidence-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    service = TestBed.inject(CatalogEvidenceService);
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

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

  async function settled(read: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 100 && !read(); attempt++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(read()).toBe(true);
  }

  it('reports no catalog before one is installed', async () => {
    await expect(service.read({ crop: catalog('check_crop') })).resolves.toEqual({
      status: 'no-catalog',
    });
  });

  describe('with the garden checks fixture', () => {
    beforeEach(async () => {
      await install(previewFixture({ gardenChecks: true }));
    });

    it('keeps variety guidance apart from the broader crop above its growing type', async () => {
      await expect(
        service.read({ crop: catalog('check_growing_type'), variety: catalog('check_cultivar') }),
      ).resolves.toEqual({
        status: 'evidence',
        release: '1.0.0',
        items: [
          {
            scope: 'variety',
            subjectId: 'check_cultivar',
            subjectNames: { en: 'Check cultivar', fr: 'Check cultivar' },
            factId: 'check_cultivar_watering',
            steps: [
              {
                role: 'irrigation',
                guidance: 'Keep the seedbed moist until emergence.',
                stage: 'sowing to emergence',
                allOfConditions: [],
                anyOfConditions: [],
                amounts: [],
              },
            ],
            context: { growingSystem: 'outdoor' },
            qualifications: [],
            source: {
              label: 'Fixture plant database',
              url: 'https://plants.example/',
              locator: 'Sowing',
            },
            reviewStatus: 'accepted',
            release: '1.0.0',
          },
          {
            scope: 'broader-crop',
            subjectId: 'check_crop',
            subjectNames: { en: 'Check crop', fr: 'Culture de contrôle' },
            factId: 'check_crop_watering',
            steps: [
              {
                role: 'irrigation',
                guidance: { en: 'Keep moisture steady.', fr: 'Gardez une humidité régulière.' },
                stage: { en: 'Summer growth', fr: 'Croissance estivale' },
                allOfConditions: [{ en: 'Dry weather', fr: 'Temps sec' }],
                anyOfConditions: [],
                amounts: [],
              },
            ],
            setting: { en: 'Outdoor soil culture', fr: 'Culture en pleine terre' },
            context: { growingSystem: 'outdoor', soilOrContainer: 'in_ground' },
            qualifications: [{ en: 'No local dose', fr: 'Aucune dose locale' }],
            source: {
              label: 'seeds.example',
              url: 'https://www.seeds.example/carrot',
              locator: 'Watering',
            },
            reviewStatus: 'accepted',
            release: '1.0.0',
          },
        ],
      });
    });

    it('falls back to crop guidance when the planting names no variety', async () => {
      const evidence = await service.read({ crop: catalog('check_crop') });

      expect(evidence.status === 'evidence' && evidence.items.map(({ scope }) => scope)).toEqual([
        'crop',
      ]);
    });

    it.each<[string, EvidencePlanting, unknown]>([
      ['no guidance for a crop without any', { crop: catalog('bare_crop') }, 'no-guidance'],
      ['no guidance for a crop missing from the catalog', { crop: catalog('gone') }, 'no-guidance'],
      [
        'a crop named by the gardener',
        { crop: { source: 'own', name: 'Basil' }, variety: catalog('check_cultivar') },
        'own-crop',
      ],
    ])('reports %s', async (_, planting, status) => {
      await expect(service.read(planting)).resolves.toMatchObject({ status });
    });

    it('follows the active snapshot when it is replaced and rolled back', async () => {
      const planting = signal<EvidencePlanting | undefined>({ crop: catalog('check_crop') });
      const evidence = TestBed.runInInjectionContext(() => service.evidence(planting));
      await settled(() => evidence.value()?.status === 'evidence');

      await install(previewFixture({ version: '2.0.0' }));
      await settled(() => evidence.value()?.status === 'no-guidance');
      expect(evidence.value()).toEqual({ status: 'no-guidance', release: '2.0.0' });

      await TestBed.inject(CatalogPreviewService).rollback();
      await settled(() => evidence.value()?.status === 'evidence');

      planting.set({ crop: { source: 'own', name: 'Basil' } });
      await settled(() => evidence.value()?.status === 'own-crop');
    });

    it('keeps the evidence shown when the same planting is emitted again', async () => {
      const planting = signal<EvidencePlanting | undefined>({ crop: catalog('check_crop') });
      const evidence = TestBed.runInInjectionContext(() => service.evidence(planting));
      await settled(() => evidence.value()?.status === 'evidence');
      const shown = evidence.value();

      // A live read emits a new object for the same crop after an unrelated write.
      planting.set({ crop: catalog('check_crop') });
      await TestBed.inject(ApplicationRef).whenStable();
      expect(evidence.status()).toBe('resolved');
      expect(evidence.value()).toBe(shown);
    });
  });
});
