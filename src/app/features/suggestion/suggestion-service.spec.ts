import 'fake-indexeddb/auto';
import { ApplicationRef, effect, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { SuggestionPersistence } from '../../persistence/features/suggestion-persistence';
import { TaskPersistence } from '../../persistence/features/task-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { ActivityService } from '../activity/activity-service';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type Planting } from '../planting';
import { type Suggestion } from '../suggestion';
import { CatalogEvidenceService } from './catalog-evidence';
import { SuggestionService } from './suggestion-service';

const today = '2026-06-16' as LocalDate;
const tomorrow = '2026-06-17' as LocalDate;
const yesterday = '2026-06-15' as LocalDate;

describe('SuggestionService', () => {
  let database: HortinisDatabase;
  let service: SuggestionService;
  let gardenId: HortinisUuid;
  let bedId: HortinisUuid;
  let patioId: HortinisUuid;
  let carrot: Planting;
  let lettuce: Planting;

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-suggestion-service-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 9)) },
      ],
    });
    service = TestBed.inject(SuggestionService);
    const spaces = TestBed.inject(SpacePersistence);
    const plantings = TestBed.inject(PlantingPersistence);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    bedId = (await spaces.createSpace(gardenId, { name: 'East bed' })).id;
    patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
    carrot = await plantings.add(gardenId, generateUuidV7(), {
      spaceId: bedId,
      crop: {
        source: 'catalog',
        subjectId: 'check_growing_type',
        release: '1.0.0',
        names: { en: 'Check growing type' },
      },
      variety: {
        source: 'catalog',
        subjectId: 'check_cultivar',
        release: '1.0.0',
        names: { en: 'Check cultivar', fr: 'Check cultivar' },
      },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    });
    lettuce = await plantings.add(gardenId, generateUuidV7(), {
      spaceId: patioId,
      crop: { source: 'own', name: 'Lettuce' },
      start: 'planted',
      date: '2026-05-20' as LocalDate,
    });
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

  async function dry(planting = carrot, date = today): Promise<string> {
    const result = await service.recordCheck(gardenId, generateUuidV7(), {
      plantingId: planting.id,
      observation: 'dry',
      date,
    });
    if (!result.ok || !result.value) {
      throw new Error('No suggestion opened.');
    }
    return result.value;
  }

  describe('recordCheck', () => {
    it('returns the suggestion a Dry check opens, and none for Moist', async () => {
      await expect(
        service.recordCheck(gardenId, generateUuidV7(), {
          plantingId: carrot.id,
          observation: 'moist',
          date: yesterday,
        }),
      ).resolves.toEqual({ ok: true, value: undefined });
      await expect(dry()).resolves.toBe(`${gardenId}:${carrot.id}:watering:1`);
    });

    it('saves work of the same save on the check date with the note', async () => {
      const workId = generateUuidV7();
      const result = await service.recordCheck(
        gardenId,
        generateUuidV7(),
        { plantingId: carrot.id, observation: 'dry', date: yesterday, note: '  Hot day ' },
        {
          id: workId,
          work: { kind: 'other', name: ' Mulching ' },
          target: { kind: 'planting', plantingId: carrot.id },
        },
      );

      expect(result.ok).toBe(true);
      await expect(database.activity.get(workId)).resolves.toMatchObject({
        kind: 'other',
        name: 'Mulching',
        note: 'Hot day',
        date: yesterday,
      });
    });

    it.each<[string, Parameters<SuggestionService['recordCheck']>, string]>([
      [
        'a date in the future',
        [
          'garden' as HortinisUuid,
          generateUuidV7(),
          { plantingId: 'p' as HortinisUuid, observation: 'dry', date: tomorrow },
        ],
        'date-in-future',
      ],
      [
        'a blank other work name',
        [
          'garden' as HortinisUuid,
          generateUuidV7(),
          { plantingId: 'p' as HortinisUuid, observation: 'dry', date: today },
          {
            id: generateUuidV7(),
            work: { kind: 'other', name: ' ' },
            target: { kind: 'space', spaceId: 's' as HortinisUuid },
          },
        ],
        'other-name-blank',
      ],
      [
        'invalid litres',
        [
          'garden' as HortinisUuid,
          generateUuidV7(),
          { plantingId: 'p' as HortinisUuid, observation: 'dry', date: today },
          {
            id: generateUuidV7(),
            work: { kind: 'watering', litres: -1 },
            target: { kind: 'space', spaceId: 's' as HortinisUuid },
          },
        ],
        'litres-invalid',
      ],
      [
        'a garden that does not exist',
        [
          'garden' as HortinisUuid,
          generateUuidV7(),
          { plantingId: 'p' as HortinisUuid, observation: 'dry', date: today },
        ],
        'garden-unavailable',
      ],
    ])('refuses %s', async (_, args, failure) => {
      await expect(service.recordCheck(...args)).resolves.toEqual({ ok: false, failure });
    });

    it('refuses a planting of another garden', async () => {
      const other = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Plot' })).id;

      await expect(
        service.recordCheck(other, generateUuidV7(), {
          plantingId: carrot.id,
          observation: 'dry',
          date: today,
        }),
      ).resolves.toEqual({ ok: false, failure: 'planting-unavailable' });
    });
  });

  describe('responses', () => {
    it('records watering from the latest Dry day to today, with valid litres', async () => {
      const id = await dry(carrot, yesterday);
      const record = (date: LocalDate, litres?: number) =>
        service.recordWatering(gardenId, id, generateUuidV7(), { date, litres });

      await expect(record(today, 0)).resolves.toEqual({ ok: false, failure: 'litres-invalid' });
      await expect(record(tomorrow)).resolves.toEqual({ ok: false, failure: 'date-in-future' });
      await expect(record('2026-06-14' as LocalDate)).resolves.toEqual({
        ok: false,
        failure: 'date-before-observation',
      });
      await expect(record(yesterday, 2.5)).resolves.toEqual({ ok: true });
      await expect(record(today)).resolves.toEqual({ ok: false, failure: 'suggestion-answered' });
      await expect(
        service.recordWatering(gardenId, 'missing', generateUuidV7(), { date: today }),
      ).resolves.toEqual({ ok: false, failure: 'suggestion-unavailable' });
    });

    it('accepts with a copy of the evidence that outlives catalog changes', async () => {
      await install(previewFixture({ gardenChecks: true }));
      const id = await dry();
      const taskId = generateUuidV7();
      const why = TestBed.runInInjectionContext(() =>
        service.taskSuggestion(
          () => gardenId,
          () => taskId,
        ),
      );

      await expect(
        service.accept(gardenId, id, taskId, 'Water Check growing type'),
      ).resolves.toEqual({ ok: true });
      await expect(service.accept(gardenId, id, generateUuidV7(), 'Again')).resolves.toEqual({
        ok: false,
        failure: 'suggestion-answered',
      });
      await settled(() => why.value()?.evidence !== undefined);
      const copy = why.value()?.evidence;
      expect(copy).toMatchObject({
        observation: { check: 'watering', observation: 'dry', date: today },
        planting: {
          crop: { source: 'catalog', subjectId: 'check_growing_type' },
          variety: { source: 'catalog', subjectId: 'check_cultivar' },
        },
        savedOn: today,
        catalog: {
          status: 'evidence',
          release: '1.0.0',
          items: [
            { scope: 'variety', factId: 'check_cultivar_watering' },
            { scope: 'broader-crop', factId: 'check_crop_watering' },
          ],
        },
      });

      await install(previewFixture({ version: '2.0.0' }));
      await TestBed.inject(CatalogPreviewService).rollback();
      await install(previewFixture({ version: '3.0.0' }));
      await expect(service.accept(gardenId, id, taskId, 'Water')).resolves.toEqual({ ok: true });
      expect((await TestBed.inject(TaskPersistence).listOpen(gardenId))[0]?.suggestionId).toBe(id);
      const reread = TestBed.runInInjectionContext(() =>
        service.taskSuggestion(
          () => gardenId,
          () => taskId,
        ),
      );
      await settled(() => reread.value() !== undefined);
      expect(reread.value()?.evidence).toEqual(copy);
    });

    it('saves the evidence of a crop named by the gardener and with no catalog', async () => {
      const id = await dry(lettuce);
      await service.dismiss(gardenId, id);
      const lists = TestBed.runInInjectionContext(() => service.gardenSuggestions(() => gardenId));

      await settled(() => lists.value()?.dismissed.length === 1);
      expect(lists.value()?.dismissed[0]?.evidence.catalog).toEqual({ status: 'own-crop' });

      const carrotId = await dry();
      await service.accept(gardenId, carrotId, generateUuidV7(), 'Water');
      await expect(
        TestBed.inject(SuggestionPersistence).get(gardenId, carrotId),
      ).resolves.toMatchObject({
        evidence: { catalog: { status: 'no-catalog' } },
      });
    });

    it('reminds only after today, and Undo responses reopen', async () => {
      const id = await dry();
      const taskId = generateUuidV7();

      await expect(service.remind(gardenId, id, today)).resolves.toEqual({
        ok: false,
        failure: 'reminder-not-future',
      });
      await expect(service.remind(gardenId, id, tomorrow)).resolves.toEqual({ ok: true });
      await expect(service.showNow(gardenId, id)).resolves.toEqual({ ok: true });
      await expect(service.accept(gardenId, id, taskId, 'Water')).resolves.toEqual({ ok: true });
      await expect(service.undoAccept(gardenId, id, taskId)).resolves.toEqual({ ok: true });
      await expect(service.dismiss(gardenId, id)).resolves.toEqual({ ok: true });
      await expect(service.undoDismiss(gardenId, id)).resolves.toEqual({ ok: true });
      await expect(service.dismiss(gardenId, id)).resolves.toEqual({ ok: true });
      await expect(service.restore(gardenId, carrot.id, 'watering')).resolves.toEqual({ ok: true });
    });
  });

  describe('sowing checks', () => {
    // The carrot: sown 12 May, crop Check growing type (none), broader Check crop (germination
    // 3 to 4 days, harvest 4 weeks after germination), variety Check cultivar (harvest 120 to
    // 150 days after sowing).
    let emergenceId: string;
    let harvestId: string;
    const sowing = (items: readonly Suggestion[] | undefined) =>
      items?.filter(({ check }) => check !== 'watering').map(({ id }) => id);

    beforeEach(async () => {
      await install(previewFixture({ gardenChecks: true }));
      emergenceId = `${gardenId}:${carrot.id}:emergence:1`;
      harvestId = `${gardenId}:${carrot.id}:harvest:1`;
    });

    it('asks emergence from the broader crop and dates harvest from the variety', async () => {
      const lists = TestBed.runInInjectionContext(() => service.gardenSuggestions(() => gardenId));
      const walk = TestBed.runInInjectionContext(() =>
        service.spaceSuggestions(
          () => gardenId,
          () => bedId,
        ),
      );
      await settled(() => sowing(lists.value()?.open)?.length === 1);

      expect(lists.value()?.open[0]).toMatchObject({
        id: emergenceId,
        check: 'emergence',
        dueOn: '2026-05-16',
        record: { start: 'sown', date: '2026-05-12' },
        timing: { factId: 'check_crop_germination', scope: 'broader-crop', amount: 4 },
      });
      await settled(() => sowing(walk.value())?.join() === emergenceId);
      await expect(service.get(gardenId, harvestId)).resolves.toMatchObject({
        dueOn: '2026-09-09',
        timing: { factId: 'check_cultivar_harvest', scope: 'variety', from: 'sown' },
      });
    });

    it('records Came up from the sowing day to today, with the evidence copy', async () => {
      const lists = TestBed.runInInjectionContext(() => service.gardenSuggestions(() => gardenId));
      await settled(() => sowing(lists.value()?.open)?.length === 1);
      const entryId = generateUuidV7();

      await expect(
        service.answerEmergence(
          gardenId,
          emergenceId,
          entryId,
          'came-up',
          '2026-05-11' as LocalDate,
        ),
      ).resolves.toEqual({ ok: false, failure: 'date-before-sowing' });
      await expect(
        service.answerEmergence(gardenId, emergenceId, entryId, 'came-up', tomorrow),
      ).resolves.toEqual({ ok: false, failure: 'date-in-future' });
      await expect(
        service.answerEmergence(
          gardenId,
          emergenceId,
          entryId,
          'came-up',
          '2026-05-18' as LocalDate,
        ),
      ).resolves.toEqual({ ok: true });

      await settled(() => sowing(lists.value()?.open)?.length === 0);
      await expect(service.get(gardenId, emergenceId)).resolves.toMatchObject({
        state: { kind: 'settled', activityId: entryId },
        evidence: {
          observation: { check: 'emergence', observation: 'came-up', date: '2026-05-18' },
          catalog: { status: 'evidence', items: [{ factId: 'check_crop_germination' }] },
        },
      });

      await expect(service.undoEmergence(gardenId, emergenceId, entryId)).resolves.toEqual({
        ok: true,
      });
      await settled(() => sowing(lists.value()?.open)?.join() === emergenceId);
    });

    it('asks again after Not yet on a day after today, and Undo asks at once', async () => {
      const lists = TestBed.runInInjectionContext(() => service.gardenSuggestions(() => gardenId));

      await expect(service.askAgain(gardenId, emergenceId, today)).resolves.toEqual({
        ok: false,
        failure: 'reminder-not-future',
      });
      await expect(
        service.askAgain(gardenId, emergenceId, '2026-06-19' as LocalDate),
      ).resolves.toEqual({ ok: true });
      await settled(() => sowing(lists.value()?.reminders)?.join() === emergenceId);
      expect(sowing(lists.value()?.open)).toEqual([]);

      await expect(service.undoAskAgain(gardenId, emergenceId)).resolves.toEqual({ ok: true });
      await settled(() => sowing(lists.value()?.open)?.join() === emergenceId);
    });

    it.each(['came-up', 'nothing'] as const)(
      'refuses %s in Log work dated before sowing',
      async (answer) => {
        await expect(
          service.recordCheck(gardenId, generateUuidV7(), {
            plantingId: carrot.id,
            emergence: { answer, entryId: generateUuidV7() },
            date: '2026-05-01' as LocalDate,
          }),
        ).resolves.toEqual({ ok: false, failure: 'date-before-sowing' });
      },
    );

    it('asks again after Not yet in Log work counted from today, whatever its date', async () => {
      // Dated before sowing is fine for Not yet: it writes no dated entry.
      await expect(
        service.recordCheck(gardenId, generateUuidV7(), {
          plantingId: carrot.id,
          emergence: { answer: 'not-yet', entryId: generateUuidV7() },
          date: '2026-05-01' as LocalDate,
        }),
      ).resolves.toEqual({ ok: true, value: undefined });

      await expect(service.get(gardenId, emergenceId)).resolves.toMatchObject({
        state: { kind: 'reminded', on: '2026-06-19' },
        evidence: { observation: { observation: 'not-yet' } },
      });
    });

    it('re-dates the checks when the planting changes, keeping the answers', async () => {
      const lists = TestBed.runInInjectionContext(() => service.gardenSuggestions(() => gardenId));
      await settled(() => sowing(lists.value()?.open)?.length === 1);

      // Sown on 13 June, the emergence check is due on the 17th: not asked on the 16th.
      await TestBed.inject(PlantingPersistence).change(carrot.id, {
        spaceId: bedId,
        crop: carrot.crop,
        ...(carrot.variety ? { variety: carrot.variety } : {}),
        start: 'sown',
        date: '2026-06-13' as LocalDate,
      });
      await settled(() => sowing(lists.value()?.open)?.length === 0);
      await expect(service.get(gardenId, emergenceId)).resolves.toMatchObject({
        dueOn: '2026-06-17',
      });

      await TestBed.inject(PlantingPersistence).change(carrot.id, {
        spaceId: bedId,
        crop: carrot.crop,
        start: 'planted',
        date: '2026-06-13' as LocalDate,
      });
      await expect(service.get(gardenId, emergenceId)).resolves.toBeUndefined();
    });

    it('reads the timings once per snapshot ID, not on every catalog state write', async () => {
      const read = vi.spyOn(TestBed.inject(CatalogEvidenceService), 'sowingTimings');
      const lists = TestBed.runInInjectionContext(() => service.gardenSuggestions(() => gardenId));
      const statuses: string[] = [];
      TestBed.runInInjectionContext(() => effect(() => statuses.push(lists.status())));
      await settled(() => sowing(lists.value()?.open)?.length === 1);
      const reads = read.mock.calls.length;
      statuses.length = 0;

      // The same active snapshot written again, as an import or a restore can do.
      const state = await database.catalogState.toArray();
      await database.catalogState.bulkPut(state);
      for (let wait = 0; wait < 10; wait++) {
        await TestBed.inject(ApplicationRef).whenStable();
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      expect(statuses.every((status) => status === 'resolved')).toBe(true);
      expect(read.mock.calls.length).toBe(reads);
      expect(sowing(lists.value()?.open)).toEqual([emergenceId]);

      // Another snapshot is read again; it has no sowing facts, so the checks go.
      await install(previewFixture({ version: '2.0.0' }));
      await settled(() => sowing(lists.value()?.open)?.length === 0);
      expect(read.mock.calls.length).toBe(reads + 1);
      expect(read.mock.calls.at(-1)?.[0]).toMatchObject({ release: '2.0.0' });
    });

    it('names no sowing check for a crop named by the gardener', async () => {
      await expect(
        service.get(gardenId, `${gardenId}:${lettuce.id}:emergence:1`),
      ).resolves.toBeUndefined();
    });
  });

  it('keeps live lists in step with checks, responses and plain watering', async () => {
    const space = signal<HortinisUuid | undefined>(bedId);
    const lists = TestBed.runInInjectionContext(() => service.gardenSuggestions(() => gardenId));
    const walk = TestBed.runInInjectionContext(() =>
      service.spaceSuggestions(() => gardenId, space),
    );
    const ids = (items: Suggestion[] | undefined) => items?.map(({ id }) => id);
    await settled(() => lists.value()?.open.length === 0);

    const carrotId = await dry();
    const lettuceId = await dry(lettuce, yesterday);
    await settled(() => lists.value()?.open.length === 2);
    expect(ids(lists.value()?.open)).toEqual([carrotId, lettuceId]);
    await settled(() => ids(walk.value())?.join() === carrotId);

    await service.remind(gardenId, lettuceId, tomorrow);
    await settled(() => lists.value()?.reminders.length === 1);
    expect(ids(lists.value()?.open)).toEqual([carrotId]);

    space.set(patioId);
    await settled(() => walk.value()?.length === 0);

    await TestBed.inject(ActivityService).logWork(gardenId, generateUuidV7(), {
      work: { kind: 'watering' },
      target: { kind: 'space', spaceId: bedId },
      date: today,
    });
    await settled(() => lists.value()?.open.length === 0);

    const one = TestBed.runInInjectionContext(() =>
      service.suggestion(
        () => gardenId,
        () => carrotId,
      ),
    );
    await settled(() => one.value()?.state.kind === 'settled');
  });
});
