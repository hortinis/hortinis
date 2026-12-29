import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type Guide } from '../guide';
import { type PlantName } from '../planting';
import { type SeasonRow } from '../season-draft';
import { type HortinisUuid } from '../../utils/uuid-v7';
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

  /** The subjects read from now on, one entry per read. */
  function subjectsRead(): string[] {
    const persistence = TestBed.inject(CatalogPersistence);
    const withSnapshot = persistence.withSnapshot.bind(persistence);
    const subjects: string[] = [];
    vi.spyOn(persistence, 'withSnapshot').mockImplementation((id, project) =>
      withSnapshot(id, (read) =>
        project({
          ...read,
          bySubject: (subjectId) => {
            subjects.push(subjectId);
            return read.bySubject(subjectId);
          },
        }),
      ),
    );
    return subjects;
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

  describe('with the garden forecast fixture', () => {
    beforeEach(async () => {
      await install(previewFixture({ gardenForecast: true }));
    });

    it('reads every frost sensitivity fact of the snapshot once', async () => {
      const snapshot = await service.snapshot();
      const facts = snapshot && (await service.frostFacts(snapshot));

      expect(facts?.release).toBe('1.0.0');
      expect(facts?.broader.get('frost_growing_type')).toBe('frost_crop');
      expect(
        [...(facts?.items ?? [])].map(([subject, items]) => [
          subject,
          items.map(({ frostSensitivity }) => frostSensitivity),
        ]),
      ).toEqual(
        expect.arrayContaining([
          ['frost_crop', ['sensitive']],
          ['hardy_cultivar', ['hardy']],
          ['hardy_crop', ['hardy']],
          ['tolerant_crop', ['tolerant']],
          ['tomato_crop', ['sensitive']],
          ['basil_crop', ['sensitive']],
        ]),
      );
      expect(facts?.items.has('silent_crop')).toBe(false);
      expect(facts?.items.get('hardy_cultivar')?.[0]).toMatchObject({
        subjectNames: { en: 'Hardy cultivar', fr: 'Hardy cultivar' },
        predicate: 'frost_sensitivity',
        source: { label: 'frost.example', url: 'https://www.frost.example/crops' },
        reviewStatus: 'accepted',
      });
    });

    it('reads no frost facts from a snapshot that is no longer active', async () => {
      const snapshot = await service.snapshot();
      await install(previewFixture({ version: '2.0.0' }));

      await expect(service.frostFacts(snapshot!)).resolves.toBeUndefined();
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
            predicate: 'watering_guidance',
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
            predicate: 'watering_guidance',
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

    it('reads every germination and time-to-harvest fact of the snapshot once', async () => {
      const snapshot = await service.snapshot();
      const timings = snapshot && (await service.sowingTimings(snapshot));

      expect(timings?.release).toBe('1.0.0');
      expect(timings?.broader.get('check_growing_type')).toBe('check_crop');
      expect(
        [...(timings?.items ?? [])].map(([subject, items]) => [
          subject,
          items.map(({ factId }) => factId),
        ]),
      ).toEqual(
        expect.arrayContaining([
          ['check_crop', ['check_crop_germination', 'check_crop_harvest']],
          ['check_cultivar', ['check_cultivar_harvest']],
          ['transplant_crop', ['transplant_crop_first_harvest']],
        ]),
      );
      const crop = timings?.items.get('check_crop') ?? [];
      expect(crop[0]).toMatchObject({
        predicate: 'germination_profile',
        subjectNames: { en: 'Check crop', fr: 'Culture de contrôle' },
        germination: { minimum: 3, maximum: 4, temperature: { optimum: 26 } },
        source: { label: 'Fixture plant database' },
        reviewStatus: 'accepted',
      });
      expect(crop[1]?.harvestTimes).toEqual([
        { start: 'germination', unit: 'wk', minimum: 4 },
        { start: 'sowing', unit: 'wk', minimum: 3, condition: 'Early sowings' },
        { start: 'planting-sets', unit: 'wk', minimum: 10 },
        { start: 'sowing', unit: 'mo', minimum: 2, maximum: 3 },
        { start: 'flowering', unit: 'wk', minimum: 2 },
      ]);
      expect(timings?.items.get('transplant_crop')?.[0]?.harvestTimes).toEqual([
        { start: 'after_transplant', unit: 'd', minimum: 65, maximum: 90 },
      ]);
    });

    it('reads no timings from a snapshot that is no longer active', async () => {
      const snapshot = await service.snapshot();
      await install(previewFixture({ version: '2.0.0' }));

      await expect(service.sowingTimings(snapshot!)).resolves.toBeUndefined();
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

  describe('with the garden plan fixture', () => {
    beforeEach(async () => {
      await install(previewFixture({ gardenPlan: true }));
    });

    it('lists the windows of the variety, crop and broader crop as written', async () => {
      const windows = await service.readWindows({
        crop: catalog('plan_crop'),
        variety: catalog('plan_cultivar'),
      });

      expect(windows.status).toBe('windows');
      const items = windows.status === 'windows' ? windows.items : [];
      expect(items.map(({ ruleId, scope }) => [ruleId, scope])).toEqual([
        ['plan_rule_cultivar', 'variety'],
        ['plan_rule_under_cover', 'crop'],
        ['plan_rule_new', 'crop'],
        ['plan_rule_outdoors', 'crop'],
        ['plan_rule_season', 'crop'],
        ['plan_rule_family', 'broader-crop'],
      ]);
      expect(items[1]).toEqual({
        ruleId: 'plan_rule_under_cover',
        action: 'sow_indoors_or_undercover',
        timing: { kind: 'dates', start: { month: 3, day: 15 }, end: { month: 4, day: 16 } },
        regions: [{ en: 'France (Bordeaux)', fr: 'France (Bordeaux)' }],
        growingSystem: 'indoor_or_undercover',
        qualifications: [],
        scope: 'crop',
        subjectId: 'plan_crop',
        subjectNames: { en: 'Plan crop', fr: 'Culture prévue' },
        source: {
          label: 'GROW Edible Plant Database',
          url: 'https://grow.example/',
          locator: 'PlantingCalendar.xlsx!LUS!F68:G68',
        },
        reviewStatus: 'accepted',
        release: '1.0.0',
      });
      expect(items[3]?.qualifications).toEqual([
        { en: '2017 is a carrier year.', fr: '2017 est une année de référence.' },
      ]);
      expect(items[4]).toMatchObject({
        action: 'transplant',
        regions: [{ en: 'Saint-Étienne, Loire, France', fr: 'Saint-Étienne, Loire, France' }],
        timing: {
          kind: 'conditions',
          season: 'early-summer',
          limitations: { en: 'No latest date.', fr: 'Aucune date limite.' },
          conditions: [
            {
              kind: 'observation',
              guidance: {
                en: 'Wait until frost risk has passed.',
                fr: 'Attendez la fin des gelées.',
              },
              transplantOnly: false,
            },
            {
              kind: 'observation',
              guidance: { en: 'Harden off plants.', fr: 'Endurcissez les plants.' },
              transplantOnly: true,
            },
            { kind: 'air-temperature', reliablyAbove: 12 },
            { kind: 'soil-temperature', atLeast: 10 },
          ],
        },
      });
      expect(items[5]?.timing).toEqual({
        kind: 'dates',
        start: { month: 10, day: 15 },
        end: { month: 3, day: 30 },
      });
    });

    it('labels a crop without windows, an own crop and a missing subject', async () => {
      await expect(service.readWindows({ crop: catalog('plant') })).resolves.toEqual({
        status: 'no-windows',
        release: '1.0.0',
      });
      await expect(service.readWindows({ crop: catalog('missing') })).resolves.toEqual({
        status: 'no-windows',
        release: '1.0.0',
      });
      await expect(service.readWindows({ crop: { source: 'own', name: 'Bean' } })).resolves.toEqual(
        { status: 'own-crop' },
      );
    });

    it('reads the windows live and follows a catalog change', async () => {
      const crop = signal<EvidencePlanting | undefined>({ crop: catalog('plan_crop') });
      const windows = TestBed.runInInjectionContext(() => service.windows(crop));
      await settled(() => windows.value()?.status === 'windows');

      await install(previewFixture({ version: '2.0.0' }));
      await settled(() => windows.value()?.status === 'no-windows');
      expect(windows.value()).toEqual({ status: 'no-windows', release: '2.0.0' });
    });
  });

  it('reports no catalog windows before a catalog is installed', async () => {
    await expect(service.readWindows({ crop: catalog('plan_crop') })).resolves.toEqual({
      status: 'no-catalog',
    });
  });

  describe('growing guide', () => {
    const outline = (guide: Guide) =>
      guide.status === 'guide'
        ? guide.sections.map(({ id, scopes }) => [
            id,
            scopes.map(({ scope, items }) => [scope, items.map(({ factId }) => factId)]),
          ])
        : guide.status;

    it('says that no catalog is installed', async () => {
      await expect(service.readGuide({ crop: catalog('check_crop') })).resolves.toEqual({
        status: 'no-catalog',
      });
    });

    describe('with the guide fixture', () => {
      beforeEach(() => install(previewFixture({ gardenChecks: true, gardenGuide: true })));

      it('keeps the variety, the crop and the broader crop apart', async () => {
        const guide = await service.readGuide({
          crop: catalog('check_growing_type'),
          variety: catalog('check_cultivar'),
        });

        expect(outline(guide)).toEqual([
          [
            'care',
            [
              ['crop', ['check_growing_type_care']],
              ['broader-crop', ['check_crop_care']],
            ],
          ],
          [
            'watering',
            [
              ['variety', ['check_cultivar_watering']],
              ['broader-crop', ['check_crop_watering']],
            ],
          ],
          ['feeding', [['broader-crop', ['check_crop_feeding']]]],
          [
            'harvest',
            [
              ['variety', ['check_cultivar_harvest']],
              ['broader-crop', ['check_crop_harvest']],
            ],
          ],
          ['spacing', [['broader-crop', ['check_crop_default_spacing']]]],
          ['site', [['broader-crop', ['check_crop_site']]]],
          [
            'traits',
            [
              ['variety', ['check_cultivar_traits']],
              ['crop', ['check_growing_type_traits']],
            ],
          ],
        ]);
        expect(guide).toMatchObject({
          release: '1.0.0',
          empty: [],
          description: {
            scope: 'variety',
            text: { en: 'A compact, early variety.' },
            source: { label: 'seeds.example' },
            reviewStatus: 'accepted',
          },
        });
        expect(guide).not.toHaveProperty('note');
      });

      it('gives a growing type no description of its broader crop', async () => {
        const guide = await service.readGuide({ crop: catalog('check_growing_type') });

        expect(guide.status).toBe('guide');
        expect(guide).not.toHaveProperty('description');
      });

      it('names the source and review status in every section', async () => {
        const guide = await service.readGuide({ crop: catalog('check_crop') });

        const sections = guide.status === 'guide' ? guide.sections : [];
        expect(sections).toHaveLength(6);
        for (const section of sections) {
          expect(section.scopes[0]?.items[0]).toMatchObject({
            source: { label: 'seeds.example' },
            reviewStatus: 'accepted',
          });
        }
      });

      it.each<[string, EvidencePlanting, object]>([
        [
          'the crop with a note for a variety the gardener named',
          { crop: catalog('check_crop'), variety: { source: 'own', name: 'Gold' } },
          { status: 'guide', note: 'own-variety', description: { scope: 'crop' } },
        ],
        [
          'the crop with a note for a variety gone from the catalog',
          { crop: catalog('check_crop'), variety: catalog('gone') },
          { status: 'guide', note: 'missing-variety' },
        ],
        [
          'only the sections with guidance',
          { crop: catalog('bare_crop') },
          {
            status: 'guide',
            sections: [{ id: 'care' }],
            empty: ['watering', 'feeding', 'harvest', 'spacing', 'site'],
          },
        ],
        [
          'a crop without guidance',
          { crop: catalog('transplant_crop') },
          { status: 'no-guidance', release: '1.0.0' },
        ],
        [
          'a crop missing from the catalog',
          { crop: catalog('gone') },
          { status: 'not-in-catalog', release: '1.0.0' },
        ],
        [
          'the variety with a note for a crop gone from the catalog',
          { crop: catalog('gone'), variety: catalog('check_cultivar') },
          { status: 'guide', note: 'missing-crop' },
        ],
        [
          'a crop the gardener named',
          { crop: { source: 'own', name: 'Lemon thyme' } },
          { status: 'own-crop', release: '1.0.0' },
        ],
      ])('shows %s', async (_, planting, expected) => {
        await expect(service.readGuide(planting)).resolves.toMatchObject(expected);
      });

      it('keeps an open guide when a write keeps the same active snapshot', async () => {
        const guide = TestBed.runInInjectionContext(() =>
          service.guide(() => ({ crop: catalog('check_crop') })),
        );
        await settled(() => guide.value()?.status === 'guide');
        const shown = guide.value();
        const read = vi.spyOn(TestBed.inject(CatalogPersistence), 'withSnapshot');
        const active = vi.spyOn(TestBed.inject(CatalogPersistence), 'activeSnapshot');

        // Starts staging another release, which writes the catalog state only.
        await TestBed.inject(CatalogPersistence).begin();
        await settled(() => active.mock.calls.length > 0);
        await TestBed.inject(ApplicationRef).whenStable();

        expect(read).not.toHaveBeenCalled();
        expect(guide.value()).toBe(shown);
      });

      it('reports a failed snapshot read and reads it again', async () => {
        const active = vi
          .spyOn(TestBed.inject(CatalogPersistence), 'activeSnapshot')
          .mockRejectedValueOnce(new Error('read failed'));
        const guide = TestBed.runInInjectionContext(() =>
          service.guide(() => ({ crop: catalog('check_crop') })),
        );
        await settled(() => guide.status() === 'error');
        expect(guide.error()?.message).toBe('read failed');

        active.mockRestore();
        guide.reload();
        await settled(() => guide.value()?.status === 'guide');
        expect(guide.error()).toBeUndefined();
      });

      it('follows the active snapshot when it is replaced and rolled back', async () => {
        const guide = TestBed.runInInjectionContext(() =>
          service.guide(() => ({ crop: catalog('check_crop') })),
        );
        await settled(() => guide.value()?.status === 'guide');

        await install(previewFixture({ version: '2.0.0' }));
        await settled(() => guide.value()?.status === 'not-in-catalog');

        await TestBed.inject(CatalogPreviewService).rollback();
        await settled(() => guide.value()?.status === 'guide');
      });
    });
  });

  describe('planning facts', () => {
    const read = async (...crops: [crop: string, variety?: string][]) => {
      const facts = await service.readPlanningFacts(
        crops.map(([crop, variety]) => ({
          crop: catalog(crop),
          ...(variety ? { variety: catalog(variety) } : {}),
        })),
      );
      return facts.map((item) => (item.status === 'facts' ? item : undefined));
    };

    it('says when there is no catalog or the crop is the gardener’s own', async () => {
      await expect(
        service.readPlanningFacts([
          { crop: catalog('planning_tomato') },
          { crop: { source: 'own', name: 'Purple bean' } },
        ]),
      ).resolves.toEqual([{ status: 'no-catalog' }, { status: 'own-crop' }]);
    });

    describe('with the garden planning fixture', () => {
      beforeEach(async () => {
        await install(previewFixture({ gardenPlanning: true }));
      });

      it('reads many crops in order, each once, with the season facts', async () => {
        const reads = subjectsRead();
        const { withSnapshot: transactions } = TestBed.inject(CatalogPersistence);
        const [tomato, carrot, again, gone] = await read(
          ['planning_tomato'],
          ['planning_carrot'],
          ['planning_tomato'],
          ['gone_crop'],
        );

        expect(reads).toEqual(['planning_tomato', 'planning_carrot']);
        expect(transactions).toHaveBeenCalledTimes(1);
        expect(again).toEqual(tomato);
        expect(gone).toMatchObject({ kind: 'missing', harvest: {} });
        expect(carrot).toMatchObject({ kind: 'crop', family: { family: 'carrot' } });
        expect(tomato).toMatchObject({
          release: '1.0.0',
          kind: 'crop',
          defaults: [{ method: 'planted' }],
          yields: [{ minimum: 2, maximum: 5 }],
          sun: { accepts: ['full-sun'], source: { label: 'planning.example' } },
          step: { step: 'fruits' },
          harvest: { sown: { longestDays: 120 }, picking: { longestDays: 77 } },
        });
        expect(tomato?.harvest).not.toHaveProperty('planted');
        expect(tomato?.windows.planted).toMatchObject({
          frost: [{ timing: { startOffsetDays: 7, endOffsetDays: 84 } }],
          calendar: [{ regions: [{ en: 'Bordeaux, France', fr: 'Bordeaux, France' }] }],
        });
      });

      it('reads a variety, then its crop, then the broader crop', async () => {
        const [facts] = await read(['planning_cherry_tomato', 'planning_cultivar']);
        expect(facts?.harvest.sown).toMatchObject({
          scope: 'variety',
          unit: 'mo',
          longestDays: 124,
        });
        expect(facts?.family).toMatchObject({ scope: 'broader-crop', family: 'nightshade' });
        expect(facts?.windows.indoors.calendar).toHaveLength(1);
      });

      it('reads the cases planning has to tell apart', async () => {
        const [onion, lettuce, courgette, carrot, asparagus, rye, clover] = await read(
          ['planning_onion'],
          ['planning_lettuce'],
          ['planning_courgette'],
          ['planning_carrot'],
          ['planning_asparagus'],
          ['planning_rye'],
          ['planning_clover'],
        );
        expect(onion?.defaults.map(({ method }) => method).sort()).toEqual(['planted', 'sown']);
        expect(onion?.harvest).toMatchObject({
          sown: { longestDays: 200 },
          planted: { longestDays: 150 },
        });
        expect(onion?.windows.sown.calendar).toEqual(onion?.windows.planted.calendar);
        expect(lettuce?.windows.planted).toMatchObject({ frost: [{}], calendar: [] });
        expect(courgette?.windows.planted.frost).toMatchObject([
          { timing: { startOffsetDays: 14, endOffsetDays: 14 } },
        ]);
        expect(carrot?.windows.sown.calendar).toHaveLength(2);
        expect(carrot?.windows.sown.frost).toHaveLength(1);
        expect(asparagus?.kind).toBe('lasting');
        expect(rye).toMatchObject({
          kind: 'green-manure',
          family: { family: 'grass' },
          greenManure: { stays: [{ longestDays: 210, months: [3, 4] }], wait: { longestDays: 28 } },
        });
        expect(rye).not.toHaveProperty('step');
        expect(clover?.greenManure?.stays.map(({ season }) => season).sort()).toEqual([
          'autumn',
          'spring',
        ]);
        expect(clover?.windows.sown.calendar.map(({ season }) => season).sort()).toEqual([
          'autumn',
          'spring',
        ]);
      });

      it.each([
        ['one crop', ['planning_tomato']],
        ['many crops', ['planning_tomato', 'planning_carrot']],
      ])('reads %s again when the catalog changes during the read', async (_, crops) => {
        const persistence = TestBed.inject(CatalogPersistence);
        const withSnapshot = persistence.withSnapshot.bind(persistence);
        const results: unknown[] = [];
        let change: (() => Promise<void>) | undefined;
        vi.spyOn(persistence, 'withSnapshot').mockImplementation(async (id, project) => {
          const now = change;
          change = undefined;
          await now?.();
          const result = await withSnapshot(id, project);
          results.push(result);
          return result;
        });
        const releases = async () =>
          (await read(...crops.map((crop): [string] => [crop]))).map((item) => item?.release);

        change = () => install(previewFixture({ gardenPlanning: true, version: '2.0.0' }));
        await expect(releases()).resolves.toEqual(crops.map(() => '2.0.0'));
        change = () => persistence.rollback();
        await expect(releases()).resolves.toEqual(crops.map(() => '1.0.0'));
        expect(results.map((result) => result !== undefined)).toEqual([false, true, false, true]);
      });
    });
  });

  describe('season facts', () => {
    const facts = async (crop: string, variety?: string) => {
      const read = await service.readSeasonFacts({
        crop: catalog(crop),
        ...(variety ? { variety: catalog(variety) } : {}),
      });
      return read.status === 'facts' ? read : undefined;
    };

    it('says when there is no catalog or the crop is the gardener’s own', async () => {
      await expect(service.readSeasonFacts({ crop: catalog('season_crop') })).resolves.toEqual({
        status: 'no-catalog',
      });
      await expect(
        service.readSeasonFacts({ crop: { source: 'own', name: 'Purple bean' } }),
      ).resolves.toEqual({ status: 'own-crop' });
    });

    describe('with the garden season fixture', () => {
      beforeEach(async () => {
        await install(previewFixture({ gardenSeason: true }));
      });

      it('reads spacings from every level, with their source, review and release', async () => {
        const read = await facts('season_crop', 'season_cultivar');

        expect(read?.spacings.map(({ id, scope }) => [id, scope])).toEqual([
          ['season_crop_rows/0/0', 'crop'],
          ['season_crop_types/0/0', 'crop'],
          ['season_crop_types/1/0', 'crop'],
          ['season_family_block/0/0', 'broader-crop'],
        ]);
        expect(read?.spacings[2]).toEqual({
          id: 'season_crop_types/1/0',
          factId: 'season_crop_types',
          scope: 'crop',
          subjectId: 'season_crop',
          subjectNames: { en: 'Season crop', fr: 'Culture de saison' },
          context: {},
          withinRow: { minimum: 100, maximum: 150 },
          betweenRows: { minimum: 300, maximum: 300, approximate: true },
          action: 'establish',
          material: 'seedling',
          layout: 'rows',
          setting: 'outdoor',
          applicability: [{ en: 'Winter type', fr: 'Type d’hiver' }],
          conditions: [],
          sourceSetting: { en: 'Home garden', fr: 'Jardin familial' },
          qualifications: [],
          source: {
            label: 'season.example',
            url: 'https://www.season.example/trials',
            locator: 'Table 3',
          },
          reviewStatus: 'accepted',
          release: '1.0.0',
        });
      });

      it('reads the default spacings of every level by method', async () => {
        const read = await facts('season_crop', 'season_cultivar');

        expect(read?.defaults).toMatchObject([
          {
            factId: 'season_crop_default',
            scope: 'crop',
            method: 'sown',
            context: { growingSystem: 'outdoor' },
            source: { label: 'season.example' },
            reviewStatus: 'accepted',
          },
          { factId: 'season_family_default', scope: 'broader-crop', method: 'planted' },
        ]);
      });

      it('reads yields with where and how they were grown', async () => {
        const read = await facts('season_crop', 'season_cultivar');

        expect(read?.yields.map(({ factId, scope }) => [factId, scope])).toEqual([
          ['season_cultivar_yield', 'variety'],
          ['season_crop_yield', 'crop'],
        ]);
        expect(read?.yields[1]).toMatchObject({
          minimum: 5,
          maximum: 8,
          harvestedPart: { en: 'root', fr: 'racine' },
          timeBasis: 'crop-cycle',
          places: [{ en: 'Bordeaux, France', fr: 'Bordeaux, France' }],
          notes: [
            {
              en: 'Growing system: In-ground market garden',
              fr: 'Système de culture : maraîchage en pleine terre',
            },
          ],
          usable: true,
          source: { label: 'season.example' },
          reviewStatus: 'accepted',
          release: '1.0.0',
        });
        expect((await facts('chamber_crop'))?.yields).toMatchObject([{ usable: false }]);
        expect((await facts('twin_crop'))?.yields).toHaveLength(2);
      });

      it('keeps a yield whose review, source or place is not in the snapshot', async () => {
        const crop = (await facts('season_crop'))?.yields[0];
        expect(crop).toHaveProperty('source');
        const yields = async () => (await facts('season_crop'))?.yields[0];
        const remove = (kind: string) =>
          database.catalogRecords.filter((entry) => entry.kind === kind).delete();

        await remove('geographic-context');
        const unplaced = { ...crop, places: [] };
        await expect(yields()).resolves.toEqual(unplaced);
        await remove('source');
        const unsourced = { ...unplaced, source: undefined };
        await expect(yields()).resolves.toEqual(unsourced);
        await remove('review');
        await expect(yields()).resolves.toEqual({ ...unsourced, reviewStatus: undefined });
      });

      it('finds nothing for a silent or missing crop', async () => {
        const nothing = {
          status: 'facts',
          release: '1.0.0',
          spacings: [],
          defaults: [],
          yields: [],
        };
        await expect(facts('silent_season_crop')).resolves.toEqual(nothing);
        await expect(facts('gone_crop')).resolves.toEqual(nothing);
      });

      describe('live', () => {
        const row = (id: string, crop: string): SeasonRow => ({
          id: id as HortinisUuid,
          crop: catalog(crop),
          start: 'sown',
        });

        function live(...shown: SeasonRow[]) {
          const rows = signal(shown);
          const facts = TestBed.runInInjectionContext(() => service.seasonFacts(rows));
          const read = (id: string) => {
            const found = facts.value()?.get(id as HortinisUuid);
            return found?.status === 'facts' ? found : undefined;
          };
          return { rows, facts, read };
        }

        it('keeps the facts of other rows while one is added or changes crop', async () => {
          const { rows, facts, read } = live(row('a', 'season_crop'));
          await settled(() => facts.status() === 'resolved');
          const first = read('a');
          expect(first?.yields).toHaveLength(1);
          const reads = subjectsRead();

          rows.set([row('a', 'season_crop'), row('b', 'twin_crop')]);
          expect(read('a')).toBe(first);
          expect(read('b')).toBeUndefined();
          await settled(() => read('b')?.yields.length === 2);
          expect(read('a')).toBe(first);

          rows.set([row('a', 'season_crop'), row('b', 'chamber_crop')]);
          expect(read('a')).toBe(first);
          expect(read('b')).toBeUndefined();
          await settled(() => read('b')?.yields.length === 1);
          expect(read('a')).toBe(first);

          rows.set([row('b', 'chamber_crop')]);
          expect(read('b')?.yields).toHaveLength(1);
          expect(facts.value()?.size).toBe(1);
          expect(reads).toEqual(['twin_crop', 'chamber_crop']);
        });

        it('reads nothing again when another field or the same snapshot is written', async () => {
          const { rows, facts, read } = live(row('a', 'season_crop'));
          await settled(() => facts.status() === 'resolved');
          const before = facts.value();
          const catalogRecords = TestBed.inject(CatalogPersistence);
          const reads = vi.spyOn(catalogRecords, 'withSnapshot');
          const pointer = vi.spyOn(catalogRecords, 'activeSnapshot');

          rows.set([{ ...row('a', 'season_crop'), entry: { kind: 'count', amount: 6 } }]);
          const [state] = await database.catalogState.toArray();
          await database.catalogState.put(state!);
          await settled(() => pointer.mock.calls.length > 0);
          await new Promise((resolve) => setTimeout(resolve, 20));
          await TestBed.inject(ApplicationRef).whenStable();

          expect(read('a')).toBeDefined();
          expect(facts.value()).toBe(before);
          expect(reads).not.toHaveBeenCalled();
        });

        it('never shows the facts of an earlier release as current', async () => {
          const { facts, read } = live(row('a', 'season_crop'));
          await settled(() => read('a')?.release === '1.0.0');
          const persistence = TestBed.inject(CatalogPersistence);
          const withSnapshot = persistence.withSnapshot.bind(persistence);
          const gate = new EventTarget();
          const held = new Promise((resolve) => gate.addEventListener('open', resolve));
          vi.spyOn(persistence, 'withSnapshot').mockImplementation(async (...args) => {
            await held;
            return withSnapshot(...args);
          });

          await install(previewFixture({ version: '2.0.0' }));
          for (let attempt = 0; attempt < 100 && facts.value(); attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 5));
          }
          expect(facts.value()).toBeUndefined();
          expect(facts.status()).toBe('loading');

          gate.dispatchEvent(new Event('open'));
          await settled(() => read('a')?.release === '2.0.0');
          expect(read('a')?.yields).toEqual([]);
        });

        it('reports a failed snapshot read and reads it again', async () => {
          const pointer = vi
            .spyOn(TestBed.inject(CatalogPersistence), 'activeSnapshot')
            .mockRejectedValue(new Error('Read failed'));
          const { facts, read } = live(row('a', 'season_crop'));
          await settled(() => facts.status() === 'error');
          expect(facts.error()?.message).toBe('Read failed');

          pointer.mockRestore();
          facts.reload();
          await settled(() => read('a')?.yields.length === 1);
          expect(facts.status()).toBe('resolved');
        });
      });
    });
  });
});
