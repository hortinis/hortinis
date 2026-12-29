import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SeasonService } from './season-service';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { CropProjectPersistence } from '../../persistence/features/crop-project-persistence';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SeasonDraftPersistence } from '../../persistence/features/season-draft-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type CropProject } from '../crop-project';
import { type PlantName } from '../planting';
import { type SeasonRow, type SeasonRun } from '../season-draft';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';

const day = (value: string) => value as LocalDate;
const dates = { start: day('2027-03-15'), end: day('2027-03-28') };

describe('SeasonService', () => {
  let name: string;
  let database: HortinisDatabase;
  let service: SeasonService;
  let projects: CropProjectPersistence;
  let gardenId: HortinisUuid;
  let bed: HortinisUuid;

  const catalog = (subjectId: string): PlantName => ({
    source: 'catalog',
    subjectId,
    release: '1.0.0',
    names: { en: subjectId },
  });

  const row = (fields: Partial<SeasonRow> = {}): SeasonRow => ({
    id: generateUuidV7(),
    crop: { source: 'own', name: 'Radish' },
    start: 'sown',
    spaceId: bed,
    dates,
    ...fields,
  });

  beforeEach(async () => {
    name = `hortinis-season-${crypto.randomUUID()}`;
    database = new HortinisDatabase(name);
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2027, 0, 19, 9)) },
      ],
    });
    service = TestBed.inject(SeasonService);
    projects = TestBed.inject(CropProjectPersistence);
    const gardens = TestBed.inject(GardenPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    gardenId = (await gardens.createGarden({ name: 'Home' })).id;
    await gardens.setSize(gardenId, { width: 12, length: 8 });
    bed = (await spaces.createSpace(gardenId, { name: 'Bed' })).id;
    await spaces.place(gardenId, bed, { x: 0, y: 0, width: 6, length: 1.2 });
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  const draft = () => TestBed.inject(SeasonDraftPersistence).get(gardenId);
  const rowIds = async () => (await draft())?.rows.map(({ id }) => id) ?? [];
  const planned = async (): Promise<CropProject[]> =>
    (await projects.listGarden(gardenId)).projects;

  async function add(...rows: SeasonRow[]): Promise<void> {
    for (const item of rows) {
      await expect(service.addRow(gardenId, item)).resolves.toEqual({ ok: true });
    }
  }

  async function settled(read: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 100 && !read(); attempt++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(read()).toBe(true);
  }

  /** The same service on its own connection, as a second tab has. */
  function secondTab(): { service: SeasonService; close: () => void } {
    const other = new HortinisDatabase(name);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: other },
        { provide: CLOCK, useValue: fixedClock(new Date(2027, 0, 19, 9)) },
      ],
    });
    return { service: TestBed.inject(SeasonService), close: () => other.close() };
  }

  function install(files: Map<string, Buffer>): Promise<void> {
    return TestBed.inject(CatalogPreviewService).import(
      [...files].map(([fileName, bytes]) => ({
        name: fileName,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
  }

  describe('the draft', () => {
    it('starts with its first row, follows writes and goes with its last', async () => {
      const live = TestBed.runInInjectionContext(() => service.draft(() => gardenId));
      await settled(() => live.value() === null);

      const radish = row({ crop: { source: 'own', name: ' Radish ' } });
      await add(radish);
      await settled(() => live.value()?.rows.length === 1);
      expect(live.value()).toEqual({
        gardenId,
        rows: [{ ...radish, crop: { source: 'own', name: 'Radish' } }],
        changedOn: '2027-01-19',
      });

      await service.removeRow(gardenId, radish.id);
      await settled(() => live.value() === null);
      await expect(database.seasonDraft.count()).resolves.toBe(0);
    });

    it('puts a removed row back in its place', async () => {
      const [first, second, third] = [row(), row(), row()];
      await add(first, second, third);
      await service.removeRow(gardenId, second.id);

      await add(second, second);

      await expect(rowIds()).resolves.toEqual([first.id, second.id, third.id]);
    });

    it('refuses bad values, another garden’s space and a removed garden', async () => {
      const gardens = TestBed.inject(GardenPersistence);
      const other = await gardens.createGarden({ name: 'Other' });
      const failure = async (item: SeasonRow, garden = gardenId) => {
        const result = await service.addRow(garden, item);
        return result.ok ? undefined : result.failure;
      };

      await expect(failure(row({ crop: { source: 'own', name: ' ' } }))).resolves.toBe(
        'crop-blank',
      );
      await expect(failure(row({ entry: { kind: 'count', amount: 0 } }))).resolves.toBe(
        'amount-invalid',
      );
      await expect(failure(row(), other.id)).resolves.toBe('space-unavailable');
      await add(row());
      await gardens.disableGarden(gardenId);
      await expect(failure(row())).resolves.toBe('garden-unavailable');
      await expect(database.seasonDraft.count()).resolves.toBe(1);
    });

    it('adds several rows at once, or none when one is wrong', async () => {
      const [first, second] = [row(), row()];
      await expect(
        service.addRows(gardenId, [first, row({ crop: { source: 'own', name: ' ' } })]),
      ).resolves.toEqual({ ok: false, failure: 'crop-blank' });
      await expect(draft()).resolves.toBeNull();

      await expect(service.addRows(gardenId, [first, second])).resolves.toEqual({ ok: true });
      await expect(rowIds()).resolves.toEqual([first.id, second.id]);
    });

    it('keeps the rows of two tabs and does not bring back a row that has left', async () => {
      const [first, second] = [row(), row()];
      await add(first, second);
      const tab = secondTab();

      await Promise.all([
        service.changeRow(gardenId, { ...first, start: 'planted' }),
        tab.service.changeRow(gardenId, { ...second, start: 'planted' }),
        tab.service.addRow(gardenId, row()),
      ]);
      const stored = (await database.seasonDraft.get(gardenId))?.rows;
      expect(stored?.map(({ start }) => start)).toEqual(['planted', 'planted', 'sown']);

      await service.removeRow(gardenId, first.id);
      await expect(tab.service.changeRow(gardenId, first)).resolves.toEqual({
        ok: false,
        failure: 'row-unavailable',
      });
      tab.close();
    });

    it('discards every row', async () => {
      await add(row(), row());
      await service.discard(gardenId);
      await expect(draft()).resolves.toBeNull();
    });
  });

  describe('create', () => {
    it('creates one project per sowing and keeps unfinished rows', async () => {
      const radish = row({
        repeat: { count: 2, weeksApart: 3 },
        entry: { kind: 'count', amount: 60 },
        variety: { source: 'own', name: 'Flamboyant' },
      });
      const unfinished = row();
      delete unfinished.spaceId;
      await add(radish, unfinished);
      const creation = service.prepare([radish]);

      await expect(service.create(gardenId, creation)).resolves.toEqual({ ok: true });

      const ids = creation.rows[0]?.projectIds ?? [];
      const common = {
        gardenId,
        spaceId: bed,
        crop: radish.crop,
        variety: radish.variety,
        start: 'sown',
        amount: 60,
        earlierWindows: [],
      };
      await expect(planned()).resolves.toEqual([
        { ...common, id: ids[0], window: dates, repeat: { index: 1, count: 2 } },
        {
          ...common,
          id: ids[1],
          window: { start: '2027-04-05', end: '2027-04-18' },
          repeat: { index: 2, count: 2 },
        },
      ]);
      await expect(rowIds()).resolves.toEqual([unfinished.id]);
    });

    it('creates once on a double call, a retry and from a second tab', async () => {
      const radish = row();
      await add(radish);
      const creation = service.prepare([radish]);

      const results = await Promise.all([
        service.create(gardenId, creation),
        service.create(gardenId, creation),
      ]);
      expect(results).toEqual([{ ok: true }, { ok: true }]);
      await expect(service.create(gardenId, creation)).resolves.toEqual({ ok: true });
      const tab = secondTab();
      await expect(tab.service.create(gardenId, tab.service.prepare([radish]))).resolves.toEqual({
        ok: false,
        failure: 'draft-changed',
      });
      tab.close();

      await expect(planned()).resolves.toHaveLength(1);
      await expect(database.seasonDraft.count()).resolves.toBe(0);
    });

    it('creates once when two tabs create at the same time', async () => {
      const radish = row();
      await add(radish);
      const tab = secondTab();

      const results = await Promise.all([
        service.create(gardenId, service.prepare([radish])),
        tab.service.create(gardenId, tab.service.prepare([radish])),
      ]);

      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      await expect(planned()).resolves.toHaveLength(1);
      tab.close();
    });

    it('writes nothing when a row changed, is not ready or a write fails', async () => {
      const [radish, leek] = [row(), row()];
      const undated = row();
      delete undated.dates;
      await add(radish, leek, undated);
      const reviewed = service.prepare([radish, leek]);
      await service.changeRow(gardenId, { ...leek, start: 'planted' });

      await expect(service.create(gardenId, reviewed)).resolves.toEqual({
        ok: false,
        failure: 'draft-changed',
      });
      await expect(service.create(gardenId, service.prepare([radish, undated]))).resolves.toEqual({
        ok: false,
        failure: 'row-not-ready',
      });
      const put = vi.spyOn(database.seasonDraft, 'put').mockRejectedValue(new Error('Quota'));
      await expect(service.create(gardenId, service.prepare([radish]))).rejects.toThrow('Quota');
      put.mockRestore();

      await expect(planned()).resolves.toEqual([]);
      await expect(rowIds()).resolves.toEqual([radish.id, leek.id, undated.id]);
    });

    it('refuses a row without Sow or Plant', async () => {
      const undecided = row();
      delete undecided.start;
      await add(undecided);
      await expect(service.create(gardenId, service.prepare([undecided]))).resolves.toEqual({
        ok: false,
        failure: 'row-not-ready',
      });
      await expect(rowIds()).resolves.toEqual([undecided.id]);
    });

    it('turns the whole space into its area, once it is on the plan', async () => {
      const whole = row({ entry: { kind: 'whole-space' } });
      await add(whole);
      const spaces = TestBed.inject(SpacePersistence);
      await spaces.removeFromPlan(gardenId, bed);
      const creation = service.prepare([whole]);
      await expect(service.create(gardenId, creation)).resolves.toMatchObject({
        failure: 'row-not-ready',
      });

      await spaces.place(gardenId, bed, { x: 0, y: 0, width: 6, length: 1.2 });
      await service.create(gardenId, creation);

      await expect(planned()).resolves.toMatchObject([
        {
          goal: { kind: 'area', squareMetres: 7.2 },
          evidence: { yield: { kind: 'missing', reason: 'own-crop' } },
        },
      ]);
    });

    it('saves what a goal was estimated with, readable after a catalog change', async () => {
      await install(previewFixture({ gardenSeason: true }));
      const wanted = row({
        crop: catalog('season_crop'),
        entry: { kind: 'harvest', kilograms: 10 },
        spacing: { source: 'catalog', id: 'season_crop_rows/0/0' },
      });
      const counted = row({ crop: catalog('season_crop'), entry: { kind: 'count', amount: 6 } });
      await add(wanted, counted);
      await service.create(gardenId, service.prepare([wanted, counted]));
      const [goal, number] = await planned();
      expect(goal).toMatchObject({
        goal: { kind: 'harvest', kilograms: 10 },
        evidence: {
          release: '1.0.0',
          spacing: { source: 'catalog', spacing: { id: 'season_crop_rows/0/0' } },
          yield: {
            kind: 'used',
            yield: { factId: 'season_crop_yield', harvestedPart: { en: 'root', fr: 'racine' } },
          },
        },
      });
      expect(goal).not.toHaveProperty('amount');
      expect(number).not.toHaveProperty('evidence');

      await install(previewFixture({ version: '2.0.0' }));

      expect((await planned())[0]).toEqual(goal);
    });

    it.each([
      ['sown', 'season_crop_default', 'crop', 5, 30],
      ['planted', 'season_family_default', 'broader-crop', 25, 25],
    ] as const)(
      'saves a copy of the default spacing of a %s row, never as the gardener’s choice',
      async (start, factId, scope, withinRow, betweenRows) => {
        await install(previewFixture({ gardenSeason: true }));
        const wanted = row({
          crop: catalog('season_crop'),
          variety: catalog('season_cultivar'),
          start,
          entry: { kind: 'area', squareMetres: 2 },
        });
        await add(wanted);
        expect((await draft())?.rows[0]).not.toHaveProperty('spacing');
        await service.create(gardenId, service.prepare([wanted]));
        const [project] = await planned();
        expect(project?.evidence).toMatchObject({
          spacing: {
            source: 'default',
            spacing: {
              factId,
              scope,
              method: start,
              withinRow: { minimum: withinRow, maximum: withinRow },
              betweenRows: { minimum: betweenRows, maximum: betweenRows },
              reviewStatus: 'accepted',
              release: '1.0.0',
            },
          },
          yield: { kind: 'used', yield: { massBasis: 'not-stated' } },
        });

        await install(previewFixture({ version: '2.0.0' }));

        expect((await planned())[0]).toEqual(project);
      },
    );

    it('uses none of several yields at one level', async () => {
      await install(previewFixture({ gardenSeason: true }));
      const twin = row({ crop: catalog('twin_crop'), entry: { kind: 'harvest', kilograms: 3 } });
      await add(twin);
      await service.create(gardenId, service.prepare([twin]));

      expect((await planned())[0]?.evidence).toEqual({
        release: '1.0.0',
        yield: { kind: 'missing', reason: 'several-yields' },
      });
    });
  });

  describe('fill', () => {
    const empty = (crop: string, fields: Partial<SeasonRow> = {}): SeasonRow => ({
      id: generateUuidV7(),
      crop: catalog(crop),
      ...fields,
    });
    const rows = async () => (await draft())?.rows ?? [];
    async function fill(): Promise<SeasonRun> {
      const result = await service.fill(gardenId);
      expect(result.ok).toBe(true);
      return (result as { value: SeasonRun }).value;
    }

    beforeEach(async () => {
      await install(previewFixture({ gardenPlanning: true }));
      const gardens = TestBed.inject(GardenPersistence);
      await gardens.setLastFrost(gardenId, {
        kind: 'date',
        month: 3,
        day: 6,
        origin: 'gardener',
      });
    });

    it('fills in the draft from the catalog, the garden and its crops', async () => {
      const tomato = empty('planning_tomato', { entry: { kind: 'count', amount: 4 } });
      const bean = empty('planning_bean');
      await add(tomato, bean);
      await projects.create(gardenId, generateUuidV7(), {
        spaceId: bed,
        crop: catalog('planning_courgette'),
        start: 'planted',
        amount: 2,
        window: { start: day('2027-05-01'), end: day('2027-05-10') },
        wait: false,
      });

      const run = await fill();

      const filled = await rows();
      expect(run).toMatchObject({ before: [tomato, bean], after: filled });
      expect(filled[0]).toMatchObject({
        ...tomato,
        spaceId: bed,
        start: 'planted',
        dates: { start: '2027-05-15', end: '2027-05-29' },
      });
      // 7.2 m², less 2 for the courgettes and 2 for the tomatoes.
      expect(filled[1]).toMatchObject({
        spaceId: bed,
        start: 'sown',
        dates: { start: '2027-04-15', end: '2027-05-29' },
        entry: { kind: 'area', squareMetres: 3.2 },
      });
    });

    it('writes nothing when nothing changes, so the run before can be undone', async () => {
      const bean = empty('planning_bean');
      await add(bean);
      const first = await fill();
      const second = await fill();
      expect(second.after).toEqual(second.before);

      await expect(service.undoFill(gardenId, first)).resolves.toEqual({ ok: true });
      await expect(rows()).resolves.toEqual([bean]);
    });

    it('undoes a run but for what was edited since, and only the last one', async () => {
      const bean = empty('planning_bean');
      await add(bean);
      const first = await fill();
      const [filled] = await rows();
      const reasons = { ...filled!.filled };
      delete reasons.entry;
      const entry = { kind: 'area', squareMetres: 1 } as const;
      await service.changeRow(gardenId, { ...filled!, entry, filled: reasons });
      await expect(service.undoFill(gardenId, first)).resolves.toEqual({ ok: true });
      await expect(rows()).resolves.toEqual([{ ...bean, entry }]);

      const second = await fill();
      const tab = secondTab();
      const cleared = await tab.service.clearFilled(gardenId);
      expect(cleared).toMatchObject({ ok: true, value: { after: [{ ...bean, entry }] } });
      await expect(service.undoFill(gardenId, second)).resolves.toEqual({
        ok: false,
        failure: 'run-outdated',
      });
      tab.close();
    });

    it('fills nothing in a draft another tab changed meanwhile', async () => {
      await add(empty('planning_bean'));
      const added = empty('planning_carrot');
      const evidence = TestBed.inject(CatalogEvidenceService);
      const read = evidence.readPlanningFacts.bind(evidence);
      vi.spyOn(evidence, 'readPlanningFacts').mockImplementation(async (plantings) => {
        await add(added);
        return read(plantings);
      });

      await expect(service.fill(gardenId)).resolves.toEqual({
        ok: false,
        failure: 'draft-changed',
      });
      const stored = await rows();
      expect(stored).toHaveLength(2);
      expect(stored.every(({ filled }) => !filled)).toBe(true);
    });

    it('changes nothing when the write fails', async () => {
      const bean = empty('planning_bean');
      await add(bean);
      const put = vi.spyOn(database.seasonDraft, 'put').mockImplementation(() => {
        throw new Error('Storage failed.');
      });
      await expect(service.fill(gardenId)).rejects.toThrow('Storage failed.');
      put.mockRestore();
      await expect(rows()).resolves.toEqual([bean]);
    });

    it('needs a garden', async () => {
      await TestBed.inject(GardenPersistence).disableGarden(gardenId);
      const failure = { ok: false, failure: 'garden-unavailable' };
      await expect(service.fill(gardenId)).resolves.toEqual(failure);
      await expect(service.clearFilled(gardenId)).resolves.toEqual(failure);
    });

    it('gives the screens what a run plans with, live', async () => {
      const bean = empty('planning_bean');
      await add(bean);
      const live = TestBed.runInInjectionContext(() => service.planning(() => gardenId));
      const input = () => (live.hasValue() ? live.value() : undefined);
      await settled(() => input()?.rows.length === 1);
      expect(input()?.facts.get(bean.id)).toMatchObject({ status: 'facts', kind: 'crop' });
      expect(input()).toMatchObject({ today: '2027-01-19', lastFrost: { month: 3, day: 6 } });

      // Edits that change no crop read nothing from the catalog.
      const reads = vi.spyOn(TestBed.inject(CatalogPersistence), 'withSnapshot');
      const { facts } = input()!;
      const edited: SeasonRow = {
        ...bean,
        start: 'sown',
        spaceId: bed,
        dates,
        entry: { kind: 'count', amount: 6 },
      };
      await expect(service.changeRow(gardenId, edited)).resolves.toEqual({ ok: true });
      await settled(() => input()?.rows[0]?.entry !== undefined);
      expect(input()?.rows).toEqual([edited]);
      expect(input()?.facts).toBe(facts);
      expect(reads).not.toHaveBeenCalled();

      const carrot = empty('planning_carrot');
      await add(carrot);
      await settled(() => input()?.rows.length === 2);
      expect(input()?.facts.get(carrot.id)).toMatchObject({ status: 'facts' });
      expect(reads).toHaveBeenCalledTimes(1);

      const onion = { ...carrot, crop: catalog('planning_onion') };
      await expect(service.changeRow(gardenId, onion)).resolves.toEqual({ ok: true });
      await settled(
        () => input()?.rows[1]?.crop.source === 'catalog' && reads.mock.calls.length === 2,
      );

      const planting = generateUuidV7();
      await TestBed.inject(PlantingPersistence).add(gardenId, planting, {
        spaceId: bed,
        crop: catalog('planning_tomato'),
        start: 'planted',
        date: day('2026-05-10'),
      });
      await settled(() => input()?.facts.get(planting)?.status === 'facts');
      expect(reads).toHaveBeenCalledTimes(3);

      await install(previewFixture({ gardenPlanning: true, version: '2.0.0' }));
      await settled(() => {
        const read = input()?.facts.get(bean.id);
        return read?.status === 'facts' && read.release === '2.0.0';
      });
      expect(input()?.facts.size).toBe(3);
    });

    it('reads the facts again at the next change after a failed read, and only then', async () => {
      const bean = empty('planning_bean');
      await add(bean);
      const reads = vi
        .spyOn(TestBed.inject(CatalogPersistence), 'withSnapshot')
        .mockRejectedValueOnce(new Error('Read failed'));
      const live = TestBed.runInInjectionContext(() => service.planning(() => gardenId));
      const input = () => (live.hasValue() ? live.value() : undefined);
      await settled(() => live.error()?.message === 'Read failed');
      // Nothing changed, so nothing is read again.
      await new Promise((resolve) => setTimeout(resolve, 20));
      await TestBed.inject(ApplicationRef).whenStable();
      expect(reads).toHaveBeenCalledTimes(1);

      const edit = async (amount: number) => {
        const edited: SeasonRow = { ...bean, start: 'sown', entry: { kind: 'count', amount } };
        await expect(service.changeRow(gardenId, edited)).resolves.toEqual({ ok: true });
        await settled(() => JSON.stringify(input()?.rows) === JSON.stringify([edited]));
      };
      await edit(6);
      expect(input()?.facts.get(bean.id)).toMatchObject({ status: 'facts' });
      expect(live.error()).toBeUndefined();
      await edit(7);
      expect(reads).toHaveBeenCalledTimes(2);
    });
  });

  it('fills nothing in without a catalog', async () => {
    await add({ id: generateUuidV7(), crop: catalog('planning_bean') });
    await expect(service.fill(gardenId)).resolves.toEqual({ ok: false, failure: 'no-catalog' });
  });

  it('prepares the seedlings task of the rows that have one', () => {
    const [own, bought] = [row(), row()];
    const task = { title: 'Sow Tomato indoors', due: day('2027-03-01'), until: day('2027-04-15') };
    const { rows } = service.prepare([own, bought], new Map([[own.id, task]]));
    expect(rows[0]?.task).toEqual({ id: expect.any(String) as string, ...task });
    expect(rows[1]).not.toHaveProperty('task');
  });

  describe('undoCreate', () => {
    it('brings the rows back into the current draft, or a new one', async () => {
      const [radish, leek, bean] = [row(), row(), row()];
      await add(radish, leek, bean);
      const first = service.prepare([leek]);
      await service.create(gardenId, first);
      await expect(service.undoCreate(gardenId, first)).resolves.toEqual({
        ok: true,
        value: { removed: 0, kept: 0 },
      });
      await expect(rowIds()).resolves.toEqual([radish.id, leek.id, bean.id]);

      const all = service.prepare([radish, leek, bean]);
      await service.create(gardenId, all);
      await expect(draft()).resolves.toBeNull();
      await service.undoCreate(gardenId, all);

      await expect(rowIds()).resolves.toEqual([radish.id, leek.id, bean.id]);
      await expect(planned()).resolves.toEqual([]);
    });

    it.each(['recorded', 'deleted'])('changes nothing once a project is %s', async (change) => {
      const radish = row({ repeat: { count: 2, weeksApart: 1 } });
      await add(radish);
      const creation = service.prepare([radish]);
      await service.create(gardenId, creation);
      const id = creation.rows[0]!.projectIds[1]!;
      await (change === 'recorded'
        ? projects.record(gardenId, id, generateUuidV7(), day('2027-01-19'))
        : projects.delete(gardenId, id));
      const before = await planned();

      await expect(service.undoCreate(gardenId, creation)).resolves.toEqual({
        ok: false,
        failure: 'projects-changed',
      });

      await expect(planned()).resolves.toEqual(before);
      await expect(draft()).resolves.toBeNull();
    });
  });
});
