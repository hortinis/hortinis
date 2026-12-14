import 'fake-indexeddb/auto';
import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivityPersistence } from './activity-persistence';
import { GardenPersistence } from './garden-persistence';
import { PlantingPersistence, PlantingUnavailable } from './planting-persistence';
import { GardenUnavailable, SpacePersistence } from './space-persistence';
import {
  SuggestionAnswered,
  SuggestionPersistence,
  SuggestionUnavailable,
  WateringBeforeObservation,
} from './suggestion-persistence';
import { TaskPersistence } from './task-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type Activity, type SoilObservation, type WorkTarget } from '../../features/activity';
import { type Planting } from '../../features/planting';
import { type EvidenceCopy } from '../../features/suggestion';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

const today = '2026-06-16' as LocalDate;
const yesterday = '2026-06-15' as LocalDate;
const twoDaysAgo = '2026-06-14' as LocalDate;

describe('SuggestionPersistence', () => {
  let database: HortinisDatabase;
  let suggestions: SuggestionPersistence;
  let activities: ActivityPersistence;
  let tasks: TaskPersistence;
  let gardenId: HortinisUuid;
  let bedId: HortinisUuid;
  let carrot: Planting;
  let lettuce: Planting;
  let otherGardenId: HortinisUuid;
  let otherPlanting: Planting;

  const evidence: EvidenceCopy = {
    observation: { check: 'watering', observation: 'dry', date: today },
    planting: { crop: { source: 'own', name: 'Carrot' } },
    catalog: { status: 'own-crop' },
    savedOn: today,
  };

  const check = (observation: SoilObservation, date = today, planting = carrot) =>
    suggestions.recordCheck(gardenId, generateUuidV7(), {
      plantingId: planting.id,
      observation,
      date,
    });

  const watering = (target: WorkTarget, date = today): Activity => ({
    id: generateUuidV7(),
    gardenId,
    work: { kind: 'watering' },
    target,
    date,
  });

  const water = (target: WorkTarget, date = today) => activities.log(watering(target, date));

  const state = async (id: string | undefined) =>
    (await suggestions.get(gardenId, id ?? ''))?.state;

  const allTasks = () => database.task.toArray();

  async function addPlanting(garden: HortinisUuid, spaceId: HortinisUuid, name: string) {
    return TestBed.inject(PlantingPersistence).add(garden, generateUuidV7(), {
      spaceId,
      crop: { source: 'own', name },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    });
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-suggestions-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    suggestions = TestBed.inject(SuggestionPersistence);
    activities = TestBed.inject(ActivityPersistence);
    tasks = TestBed.inject(TaskPersistence);
    const gardens = TestBed.inject(GardenPersistence);
    const spaces = TestBed.inject(SpacePersistence);
    gardenId = (await gardens.createGarden({ name: 'Home' })).id;
    bedId = (await spaces.createSpace(gardenId, { name: 'East bed' })).id;
    const patioId = (await spaces.createSpace(gardenId, { name: 'Patio container' })).id;
    carrot = await addPlanting(gardenId, bedId, 'Carrot');
    lettuce = await addPlanting(gardenId, patioId, 'Lettuce');
    otherGardenId = (await gardens.createGarden({ name: 'Allotment' })).id;
    const otherSpace = await spaces.createSpace(otherGardenId, { name: 'Plot' });
    otherPlanting = await addPlanting(otherGardenId, otherSpace.id, 'Carrot');
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  describe('checks', () => {
    it('opens a suggestion on Dry with the planting named, and none on Moist', async () => {
      await expect(check('moist', yesterday)).resolves.toBeUndefined();
      const id = await check('dry');

      expect(id).toBe(`${gardenId}:${carrot.id}:watering:1`);
      await expect(suggestions.listGarden(gardenId)).resolves.toMatchObject({
        suggestions: [
          {
            id,
            gardenId,
            plantingId: carrot.id,
            check: 'watering',
            episode: 1,
            observedOn: today,
            firstObservedOn: today,
            dryChecks: 1,
            state: { kind: 'open' },
            target: {
              kind: 'planting',
              plantingId: carrot.id,
              spaceId: bedId,
              spaceName: 'East bed',
              crop: { source: 'own', name: 'Carrot' },
            },
          },
        ],
        dismissals: [],
      });
      expect(
        (await database.activity.toArray()).map(({ kind, observation }) => [kind, observation]),
      ).toEqual([
        ['check', 'moist'],
        ['check', 'dry'],
      ]);
    });

    it('records a retried check once', async () => {
      const checkId = generateUuidV7();
      const input = { plantingId: carrot.id, observation: 'dry', date: today } as const;
      const first = await suggestions.recordCheck(gardenId, checkId, input);

      await expect(suggestions.recordCheck(gardenId, checkId, input)).resolves.toBe(first);
      await expect(database.activity.count()).resolves.toBe(1);
      await expect(database.suggestion.count()).resolves.toBe(1);
    });

    it('counts a second Dry check in the open suggestion with its later date', async () => {
      const id = await check('dry', twoDaysAgo);

      await expect(check('dry', today)).resolves.toBe(id);
      await expect(suggestions.get(gardenId, id ?? '')).resolves.toMatchObject({
        observedOn: today,
        firstObservedOn: twoDaysAgo,
        dryChecks: 2,
      });
      await expect(database.suggestion.count()).resolves.toBe(1);
    });

    it('closes an unanswered suggestion on Moist dated on or after the latest Dry', async () => {
      const id = await check('dry', yesterday);
      await check('moist', twoDaysAgo);
      expect(await state(id)).toEqual({ kind: 'open' });

      await expect(check('moist', today)).resolves.toBe(id);
      expect(await state(id)).toEqual({ kind: 'closed' });
      await expect(suggestions.listGarden(gardenId)).resolves.toMatchObject({ suggestions: [] });
    });

    it('leaves an accepted task in place on Moist and on a later Dry', async () => {
      const id = (await check('dry')) ?? '';
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);

      // Moist closes nothing here, so it names no suggestion.
      await expect(check('moist')).resolves.toBeUndefined();
      expect(await state(id)).toEqual({ kind: 'accepted', taskId });
      await expect(check('dry')).resolves.toBe(id);
      await expect(database.suggestion.count()).resolves.toBe(1);
    });

    it('opens no suggestion when the same save waters the planting', async () => {
      const work = watering({ kind: 'planting', plantingId: carrot.id });
      const input = { plantingId: carrot.id, observation: 'dry', date: today } as const;

      await expect(
        suggestions.recordCheck(gardenId, generateUuidV7(), { ...input, note: 'Hot' }, work),
      ).resolves.toBeUndefined();
      await expect(database.activity.get(work.id)).resolves.toMatchObject({ kind: 'watering' });
      await expect(database.suggestion.count()).resolves.toBe(0);
    });

    it('puts the note on the check when there is no work', async () => {
      const checkId = generateUuidV7();
      await suggestions.recordCheck(gardenId, checkId, {
        plantingId: carrot.id,
        observation: 'moist',
        date: today,
        note: 'After rain',
      });

      await expect(database.activity.get(checkId)).resolves.toMatchObject({ note: 'After rain' });
    });

    it('opens no suggestion after watering recorded on or after the Dry day', async () => {
      await water({ kind: 'space', spaceId: bedId }, today);

      await expect(check('dry', yesterday)).resolves.toBeUndefined();
      await expect(check('dry', today)).resolves.toBeUndefined();
    });

    it('opens a new episode for a Dry check after settlement', async () => {
      const first = await check('dry', twoDaysAgo);
      await water({ kind: 'planting', plantingId: carrot.id }, yesterday);

      const second = await check('dry', today);
      expect(second).toBe(`${gardenId}:${carrot.id}:watering:2`);
      expect(await state(first)).toMatchObject({ kind: 'settled' });
      expect(await state(second)).toEqual({ kind: 'open' });
    });

    it('checks the garden and its planting', async () => {
      await expect(check('dry', today, otherPlanting)).rejects.toThrow(PlantingUnavailable);
      await TestBed.inject(GardenPersistence).disableGarden(gardenId);
      await expect(check('dry')).rejects.toThrow(GardenUnavailable);
      await expect(database.activity.count()).resolves.toBe(0);
    });
  });

  describe('settling by watering', () => {
    it.each<[string, (bed: HortinisUuid, planting: HortinisUuid) => WorkTarget]>([
      ['the planting', (_, plantingId) => ({ kind: 'planting', plantingId })],
      ['its whole space', (spaceId) => ({ kind: 'space', spaceId })],
    ])('settles on watering %s on or after the observation', async (_, target) => {
      const id = await check('dry', yesterday);
      await water(target(bedId, carrot.id), twoDaysAgo);
      expect(await state(id)).toEqual({ kind: 'open' });

      const entry = watering(target(bedId, carrot.id), yesterday);
      await activities.log(entry);
      expect(await state(id)).toEqual({ kind: 'settled', activityId: entry.id });
    });

    it('leaves the suggestions of other plantings open', async () => {
      const carrotId = await check('dry');
      const lettuceId = await check('dry', today, lettuce);
      await water({ kind: 'space', spaceId: bedId });

      expect(await state(carrotId)).toMatchObject({ kind: 'settled' });
      expect(await state(lettuceId)).toEqual({ kind: 'open' });
    });

    it('opens the suggestion again when its watering entry is deleted, and Undo settles it', async () => {
      const id = await check('dry');
      const entry = watering({ kind: 'planting', plantingId: carrot.id });
      await activities.log(entry);

      await activities.delete(gardenId, entry.id);
      expect(await state(id)).toEqual({ kind: 'open' });
      await activities.restore(entry);
      expect(await state(id)).toEqual({ kind: 'settled', activityId: entry.id });
    });
  });

  describe('responses', () => {
    let id: string;

    beforeEach(async () => {
      id = (await check('dry', yesterday)) ?? '';
    });

    it('records watering linked to the suggestion and settles it once', async () => {
      const entry = {
        ...watering({ kind: 'space', spaceId: bedId }),
        work: { kind: 'watering', litres: 3 },
      } as Activity;

      await suggestions.recordWatering(gardenId, id, entry, evidence);
      await suggestions.recordWatering(gardenId, id, entry, evidence);

      await expect(database.activity.get(entry.id)).resolves.toMatchObject({
        kind: 'watering',
        litres: 3,
        plantingId: carrot.id,
        suggestionId: id,
      });
      await expect(suggestions.get(gardenId, id)).resolves.toMatchObject({
        state: { kind: 'settled', activityId: entry.id },
        evidence,
      });
      await expect(
        suggestions.recordWatering(
          gardenId,
          id,
          watering({ kind: 'space', spaceId: bedId }),
          evidence,
        ),
      ).rejects.toThrow(SuggestionAnswered);
    });

    it('refuses watering dated before the latest Dry check', async () => {
      await expect(
        suggestions.recordWatering(
          gardenId,
          id,
          watering({ kind: 'planting', plantingId: carrot.id }, twoDaysAgo),
          evidence,
        ),
      ).rejects.toThrow(WateringBeforeObservation);
    });

    it('accepts once as a task due today on the planting, and Undo opens it again', async () => {
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);

      expect(await allTasks()).toEqual([
        {
          id: taskId,
          gardenId,
          title: 'Water Carrot',
          due: today,
          plantingId: carrot.id,
          suggestionId: id,
        },
      ]);
      await expect(tasks.listOpen(gardenId)).resolves.toMatchObject([{ suggestionId: id }]);
      await expect(suggestions.forTask(gardenId, taskId)).resolves.toMatchObject({
        id,
        state: { kind: 'accepted', taskId },
        evidence,
      });
      await expect(
        suggestions.accept(gardenId, id, generateUuidV7(), 'Water Carrot', today, evidence),
      ).rejects.toThrow(SuggestionAnswered);

      await suggestions.undoAccept(gardenId, id, taskId);
      await suggestions.undoAccept(gardenId, id, taskId);
      expect(await allTasks()).toEqual([]);
      await expect(suggestions.get(gardenId, id)).resolves.not.toHaveProperty('evidence');
      expect(await state(id)).toEqual({ kind: 'open' });
    });

    it('creates one task when two tabs accept at once', async () => {
      const otherTab = new HortinisDatabase(database.name);
      const injector = Injector.create({
        providers: [{ provide: HortinisDatabase, useValue: otherTab }],
      });
      const otherSuggestions = runInInjectionContext(injector, () => new SuggestionPersistence());

      const results = await Promise.allSettled([
        suggestions.accept(gardenId, id, generateUuidV7(), 'Water Carrot', today, evidence),
        otherSuggestions.accept(gardenId, id, generateUuidV7(), 'Water Carrot', today, evidence),
      ]);
      otherTab.close();

      expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(await allTasks()).toHaveLength(1);
    });

    it('closes an accepted suggestion when its task is deleted', async () => {
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);
      await tasks.change(
        taskId,
        {
          title: 'Water the carrots',
          due: today,
          target: { kind: 'planting', plantingId: carrot.id },
        },
        today,
      );
      await expect(database.task.get(taskId)).resolves.toMatchObject({ suggestionId: id });

      await tasks.delete(taskId);
      expect(await state(id)).toEqual({ kind: 'closed' });
      await expect(check('dry')).resolves.toBe(`${gardenId}:${carrot.id}:watering:2`);
    });

    it('records Mark done of its task as one Watering entry, and Undo reverses both', async () => {
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);

      await tasks.complete(gardenId, taskId, today);
      await tasks.complete(gardenId, taskId, today);
      const entries = await database.activity.where('taskId').equals(taskId).toArray();
      expect(entries).toEqual([
        {
          id: expect.any(String),
          gardenId,
          kind: 'watering',
          taskId,
          taskTitle: 'Water Carrot',
          suggestionId: id,
          plantingId: carrot.id,
          date: today,
        },
      ]);
      expect(await state(id)).toEqual({ kind: 'settled', activityId: entries[0]?.id });
      const history = await activities.history(gardenId);
      expect(history.find((entry) => entry.id === entries[0]?.id)).toMatchObject({
        activity: { work: { kind: 'watering', task: { id: taskId, title: 'Water Carrot' } } },
      });

      await tasks.reopen(gardenId, taskId);
      await expect(database.activity.where('taskId').equals(taskId).count()).resolves.toBe(0);
      expect(await state(id)).toEqual({ kind: 'accepted', taskId });
    });

    it('reopens the task when its Watering entry is deleted, and Undo completes it', async () => {
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);
      await tasks.complete(gardenId, taskId, today);
      const history = await activities.history(gardenId);
      const done = history.find(
        (entry) => entry.type === 'activity' && entry.activity.work.kind === 'watering',
      );
      if (done?.type !== 'activity') {
        throw new Error('Missing watering entry.');
      }

      await activities.delete(gardenId, done.id);
      await expect(database.task.get(taskId)).resolves.not.toHaveProperty('completedOn');
      expect(await state(id)).toEqual({ kind: 'accepted', taskId });

      await activities.restore(done.activity);
      await expect(database.task.get(taskId)).resolves.toMatchObject({ completedOn: today });
      expect(await state(id)).toEqual({ kind: 'settled', activityId: done.id });
    });

    it('reminds until a date, changes it and shows it again', async () => {
      await suggestions.remind(gardenId, id, '2026-06-18' as LocalDate);
      await suggestions.remind(gardenId, id, '2026-06-20' as LocalDate);
      expect(await state(id)).toEqual({ kind: 'reminded', on: '2026-06-20' });
      await expect(check('dry')).resolves.toBe(id);

      await suggestions.showNow(gardenId, id);
      expect(await state(id)).toEqual({ kind: 'open' });
    });

    it('refuses a reminder on an answered suggestion', async () => {
      await suggestions.accept(gardenId, id, generateUuidV7(), 'Water Carrot', today, evidence);

      await expect(suggestions.remind(gardenId, id, '2026-06-18' as LocalDate)).rejects.toThrow(
        SuggestionAnswered,
      );
      await expect(suggestions.showNow(gardenId, id)).rejects.toThrow(SuggestionAnswered);
    });

    it('dismisses for every later episode until restored', async () => {
      await suggestions.dismiss(gardenId, id, today, evidence);
      await suggestions.dismiss(gardenId, id, today, evidence);

      expect(await state(id)).toEqual({ kind: 'closed' });
      await expect(suggestions.listGarden(gardenId)).resolves.toMatchObject({
        suggestions: [],
        dismissals: [
          {
            gardenId,
            plantingId: carrot.id,
            check: 'watering',
            dismissedOn: today,
            target: { plantingId: carrot.id, spaceName: 'East bed' },
            evidence,
          },
        ],
      });
      await water({ kind: 'planting', plantingId: carrot.id }, today);
      await expect(check('dry', '2026-06-17' as LocalDate)).resolves.toBeUndefined();

      await suggestions.restore(gardenId, carrot.id, 'watering');
      await expect(suggestions.listGarden(gardenId)).resolves.toMatchObject({
        suggestions: [],
        dismissals: [],
      });
      await expect(check('dry', '2026-06-17' as LocalDate)).resolves.toBe(
        `${gardenId}:${carrot.id}:watering:2`,
      );
    });

    it('undoes a dismissal by opening the same suggestion again', async () => {
      await suggestions.dismiss(gardenId, id, today, evidence);

      await suggestions.undoDismiss(gardenId, id);
      await suggestions.undoDismiss(gardenId, id);
      expect(await state(id)).toEqual({ kind: 'open' });
      await expect(database.dismissal.count()).resolves.toBe(0);
    });

    it('keeps suggestions to their garden', async () => {
      await expect(
        suggestions.accept(otherGardenId, id, generateUuidV7(), 'Water', today, evidence),
      ).rejects.toThrow(SuggestionUnavailable);
      await expect(suggestions.dismiss(otherGardenId, id, today, evidence)).rejects.toThrow(
        SuggestionUnavailable,
      );
      await expect(suggestions.get(otherGardenId, id)).resolves.toBeUndefined();
      await expect(suggestions.listGarden(otherGardenId)).resolves.toMatchObject({
        suggestions: [],
        dismissals: [],
      });
      await expect(
        suggestions.restore(otherGardenId, carrot.id, 'watering'),
      ).resolves.toBeUndefined();
    });
  });

  describe('deleting checks', () => {
    it('closes an unanswered suggestion with its last Dry entry, and Undo opens it again', async () => {
      const id = await check('dry');
      // The check is an Activity history entry, beside the carrot's Sown entry and the other one.
      await expect(activities.history(gardenId)).resolves.toHaveLength(3);
      const record = await database.activity
        .where('suggestionId')
        .equals(id ?? '')
        .first();
      const dry: Activity = {
        id: record?.id ?? generateUuidV7(),
        gardenId,
        work: { kind: 'check', check: 'watering', observation: 'dry' },
        target: { kind: 'planting', plantingId: carrot.id },
        date: today,
        suggestionId: id ?? '',
      };

      await activities.delete(gardenId, dry.id);
      // With no Dry entry left there is nothing to show; the stored episode is closed.
      await expect(suggestions.get(gardenId, id ?? '')).resolves.toBeUndefined();
      await expect(database.suggestion.get(id ?? '')).resolves.toMatchObject({
        state: 'closed',
        closedBy: 'entry-deleted',
      });
      await activities.restore(dry);
      expect(await state(id)).toEqual({ kind: 'open' });
    });

    it('keeps the suggestion open with its other Dry entry', async () => {
      const id = await check('dry', yesterday);
      await check('dry', today);
      const latest = await database.activity
        .where('suggestionId')
        .equals(id ?? '')
        .filter(({ date }) => date === today)
        .first();

      await activities.delete(gardenId, latest?.id ?? generateUuidV7());
      await expect(suggestions.get(gardenId, id ?? '')).resolves.toMatchObject({
        state: { kind: 'open' },
        observedOn: yesterday,
        dryChecks: 1,
      });
    });

    it('leaves an accepted task when its Dry entry is deleted', async () => {
      const id = (await check('dry')) ?? '';
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);
      const record = await database.activity.where('suggestionId').equals(id).first();

      await activities.delete(gardenId, record?.id ?? generateUuidV7());
      expect(await state(id)).toEqual({ kind: 'accepted', taskId });
      await expect(suggestions.forTask(gardenId, taskId)).resolves.toMatchObject({
        observedOn: today,
        dryChecks: 0,
      });
    });
  });

  describe('review fixes', () => {
    /** The Activity a history entry holds, for Undo; check entries are built from storage. */
    async function entry(id: string): Promise<Activity> {
      const record = await database.activity.get(id);
      if (!record) {
        throw new Error('Missing entry.');
      }
      const history = await activities.history(gardenId);
      const shown = history.find((item) => item.id === id);
      if (shown?.type === 'activity') {
        return shown.activity;
      }
      return {
        id: record.id,
        gardenId,
        work: {
          kind: 'check',
          check: 'watering',
          observation: record.observation === 'moist' ? 'moist' : 'dry',
        },
        target: { kind: 'planting', plantingId: carrot.id },
        date: record.date as LocalDate,
        ...(record.suggestionId ? { suggestionId: record.suggestionId } : {}),
      };
    }

    async function moistEntry(): Promise<Activity> {
      const record = await database.activity
        .filter(({ observation }) => observation === 'moist')
        .first();
      return entry(record?.id ?? '');
    }

    it('opens nothing for a Dry check dated before a later Moist check', async () => {
      await check('moist', today);

      await expect(check('dry', yesterday)).resolves.toBeUndefined();
      await expect(database.suggestion.count()).resolves.toBe(0);
      await expect(check('dry', '2026-06-17' as LocalDate)).resolves.toBeDefined();
    });

    it('closes a later episode when undoing its task watering, and Undo restores both', async () => {
      const first = (await check('dry', twoDaysAgo)) ?? '';
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, first, taskId, 'Water Carrot', twoDaysAgo, evidence);
      await tasks.complete(gardenId, taskId, yesterday);
      const second = await check('dry', today);
      expect(second).toBe(`${gardenId}:${carrot.id}:watering:2`);
      const watering = await database.activity.where('taskId').equals(taskId).first();
      const done = await entry(watering?.id ?? '');

      await activities.delete(gardenId, done.id);
      expect(await state(first)).toEqual({ kind: 'accepted', taskId });
      await expect(database.suggestion.get(second ?? '')).resolves.toMatchObject({
        state: 'closed',
        closedBy: 'task-reopened',
      });
      await expect(suggestions.listGarden(gardenId)).resolves.toMatchObject({ suggestions: [] });
      await expect(check('dry', today)).resolves.toBe(first);

      await activities.restore(done);
      expect(await state(first)).toEqual({ kind: 'settled', activityId: done.id });
      expect(await state(second)).toEqual({ kind: 'open' });
    });

    it('opens what a Moist check closed when it is deleted, and Undo closes it again', async () => {
      const id = await check('dry', yesterday);
      await check('moist', today);
      const moist = await moistEntry();
      expect(moist.suggestionId).toBe(id);

      await activities.delete(gardenId, moist.id);
      expect(await state(id)).toEqual({ kind: 'open' });
      await activities.restore(moist);
      expect(await state(id)).toEqual({ kind: 'closed' });
    });

    it('brings a reminder back when the Moist check that closed it is deleted', async () => {
      const id = (await check('dry', yesterday)) ?? '';
      await suggestions.remind(gardenId, id, '2026-06-20' as LocalDate);
      await check('moist', today);

      await activities.delete(gardenId, (await moistEntry()).id);
      expect(await state(id)).toEqual({ kind: 'reminded', on: '2026-06-20' });
    });

    it('keeps a suggestion closed while another Moist check is on or after its Dry', async () => {
      const id = await check('dry', twoDaysAgo);
      await check('moist', yesterday);
      const first = await moistEntry();
      await check('moist', today);

      await activities.delete(gardenId, first.id);
      expect(await state(id)).toEqual({ kind: 'closed' });
    });

    it('drops the evidence copy when the watering recorded from a suggestion is deleted', async () => {
      const id = (await check('dry')) ?? '';
      const watered = watering({ kind: 'planting', plantingId: carrot.id });
      await suggestions.recordWatering(gardenId, id, watered, evidence);

      await activities.delete(gardenId, watered.id);
      const reopened = await suggestions.get(gardenId, id);
      expect(reopened?.state).toEqual({ kind: 'open' });
      expect(reopened).not.toHaveProperty('evidence');
    });

    it('keeps the reminder date when a watering that settled it is deleted', async () => {
      const id = (await check('dry', yesterday)) ?? '';
      await suggestions.remind(gardenId, id, '2026-06-20' as LocalDate);
      const watered = watering({ kind: 'space', spaceId: bedId });
      await activities.log(watered);
      expect(await state(id)).toEqual({ kind: 'settled', activityId: watered.id });

      await activities.delete(gardenId, watered.id);
      expect(await state(id)).toEqual({ kind: 'reminded', on: '2026-06-20' });
    });

    it('drops the link of a suggested task moved to another target', async () => {
      const id = (await check('dry')) ?? '';
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);

      await tasks.change(
        taskId,
        { title: 'Water Carrot', due: today, target: { kind: 'planting', plantingId: lettuce.id } },
        today,
      );
      await expect(database.task.get(taskId)).resolves.not.toHaveProperty('suggestionId');
      expect(await state(id)).toEqual({ kind: 'closed' });

      await tasks.complete(gardenId, taskId, today);
      await expect(database.activity.where('taskId').equals(taskId).toArray()).resolves.toEqual([
        expect.objectContaining({ kind: 'task-done', plantingId: lettuce.id }),
      ]);
      expect(await state(id)).toEqual({ kind: 'closed' });
    });

    it('lets an accepted suggestion wait for its task despite a plain watering', async () => {
      const id = (await check('dry')) ?? '';
      const taskId = generateUuidV7();
      await suggestions.accept(gardenId, id, taskId, 'Water Carrot', today, evidence);

      await water({ kind: 'space', spaceId: bedId });
      expect(await state(id)).toEqual({ kind: 'accepted', taskId });
    });

    it('refuses a retried check ID from another garden', async () => {
      const checkId = generateUuidV7();
      const input = { plantingId: carrot.id, observation: 'dry', date: today } as const;
      await suggestions.recordCheck(gardenId, checkId, input);

      await expect(suggestions.recordCheck(otherGardenId, checkId, input)).rejects.toThrow(
        PlantingUnavailable,
      );
    });
  });

  describe('sowing checks', () => {
    let emergenceId: string;
    let harvestId: string;
    const copy = (observation: 'came-up' | 'nothing' | 'not-yet'): EvidenceCopy => ({
      ...evidence,
      observation: { check: 'emergence', observation, date: today },
    });
    const emergence = async () => (await suggestions.sowingPlanting(gardenId, emergenceId))!;

    beforeEach(() => {
      emergenceId = `${gardenId}:${carrot.id}:emergence:1`;
      harvestId = `${gardenId}:${carrot.id}:harvest:1`;
    });

    it('lists each planting with its answers, came-up day and harvest', async () => {
      const { sowing } = await suggestions.listGarden(gardenId);

      expect(sowing).toEqual([
        expect.objectContaining({
          gardenId,
          start: 'sown',
          date: '2026-05-12',
          emergenceId,
          harvestId,
          target: expect.objectContaining({ plantingId: carrot.id, spaceName: 'East bed' }),
        }),
        expect.objectContaining({ target: expect.objectContaining({ plantingId: lettuce.id }) }),
      ]);
    });

    it('records Came up as a history entry linked to the check, once', async () => {
      const entryId = generateUuidV7();
      const answer = () =>
        suggestions.answerEmergence(
          gardenId,
          emergenceId,
          entryId,
          'came-up',
          yesterday,
          copy('came-up'),
        );
      await answer();
      await answer();

      await expect(
        database.activity.where('suggestionId').equals(emergenceId).toArray(),
      ).resolves.toMatchObject([
        { id: entryId, kind: 'check', check: 'emergence', observation: 'came-up', date: yesterday },
      ]);
      await expect(emergence()).resolves.toMatchObject({
        cameUpOn: yesterday,
        emergence: { state: { kind: 'settled', activityId: entryId }, evidence: copy('came-up') },
      });
      const history = await activities.history(gardenId);
      expect(history.find(({ id }) => id === entryId)).toMatchObject({
        activity: { work: { kind: 'check', check: 'emergence', observation: 'came-up' } },
      });
    });

    it('refuses a second answer, and one from another tab writes once', async () => {
      const otherTab = new HortinisDatabase(database.name);
      const injector = Injector.create({
        providers: [{ provide: HortinisDatabase, useValue: otherTab }],
      });
      const otherSuggestions = runInInjectionContext(injector, () => new SuggestionPersistence());

      const results = await Promise.allSettled([
        suggestions.answerEmergence(
          gardenId,
          emergenceId,
          generateUuidV7(),
          'came-up',
          today,
          copy('came-up'),
        ),
        otherSuggestions.answerEmergence(
          gardenId,
          emergenceId,
          generateUuidV7(),
          'nothing',
          today,
          copy('nothing'),
        ),
      ]);
      otherTab.close();

      expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
        reason: expect.any(SuggestionAnswered),
      });
      await expect(
        database.activity.where('suggestionId').equals(emergenceId).count(),
      ).resolves.toBe(1);
    });

    it('reopens the check when its entry is deleted, and Undo answers it again', async () => {
      const entryId = generateUuidV7();
      await suggestions.answerEmergence(
        gardenId,
        emergenceId,
        entryId,
        'nothing',
        today,
        copy('nothing'),
      );
      await expect(emergence()).resolves.toMatchObject({
        emergence: { state: { kind: 'closed' } },
      });
      const history = await activities.history(gardenId);
      const shown = history.find(({ id }) => id === entryId);
      const entry = shown?.type === 'activity' ? shown.activity : undefined;

      await activities.delete(gardenId, entryId);
      await expect(emergence()).resolves.toMatchObject({ emergence: { state: { kind: 'open' } } });

      await activities.restore(entry!);
      await expect(emergence()).resolves.toMatchObject({
        emergence: { state: { kind: 'closed' } },
      });
    });

    it('undoes Came up from its message: the entry goes and the check is asked again', async () => {
      const entryId = generateUuidV7();
      await suggestions.answerEmergence(
        gardenId,
        emergenceId,
        entryId,
        'came-up',
        today,
        copy('came-up'),
      );

      await suggestions.undoEmergence(gardenId, emergenceId, entryId);
      await suggestions.undoEmergence(gardenId, emergenceId, entryId);

      await expect(database.activity.get(entryId)).resolves.toBeUndefined();
      const answered = await emergence();
      expect(answered.emergence?.state).toEqual({ kind: 'open' });
      expect(answered.cameUpOn).toBeUndefined();
    });

    it('asks again on the chosen day, and Undo asks at once', async () => {
      await suggestions.askAgain(gardenId, harvestId, '2026-06-23' as LocalDate, copy('not-yet'));
      await expect(emergence()).resolves.toMatchObject({
        harvest: { state: { kind: 'reminded', on: '2026-06-23' } },
      });
      // A reminder shows under Reminders and dismissed: Change date and Show now apply to it.
      await suggestions.remind(gardenId, harvestId, '2026-06-25' as LocalDate);
      await suggestions.showNow(gardenId, harvestId);
      await suggestions.askAgain(gardenId, harvestId, '2026-06-23' as LocalDate, copy('not-yet'));

      await suggestions.undoAskAgain(gardenId, harvestId);
      await expect(emergence()).resolves.toMatchObject({ harvest: { state: { kind: 'open' } } });
    });

    it('takes no Not yet once a harvest or Nothing came up ended the harvest check', async () => {
      await activities.log({
        id: generateUuidV7(),
        gardenId,
        work: { kind: 'harvest' },
        target: { kind: 'planting', plantingId: carrot.id },
        date: today,
      });
      await expect(
        suggestions.askAgain(gardenId, harvestId, '2026-06-23' as LocalDate, copy('not-yet')),
      ).rejects.toThrow(SuggestionAnswered);
      await expect(emergence()).resolves.toMatchObject({ harvestedBy: expect.any(String) });

      const lettuceHarvest = `${gardenId}:${lettuce.id}:harvest:1`;
      await suggestions.answerEmergence(
        gardenId,
        `${gardenId}:${lettuce.id}:emergence:1`,
        generateUuidV7(),
        'nothing',
        today,
        copy('nothing'),
      );
      await expect(
        suggestions.askAgain(gardenId, lettuceHarvest, '2026-06-23' as LocalDate, copy('not-yet')),
      ).rejects.toThrow(SuggestionAnswered);
    });

    it('records sowing answers given in Log work in the same save as the soil check', async () => {
      const checkId = generateUuidV7();
      const entryId = generateUuidV7();
      const input = {
        plantingId: carrot.id,
        observation: 'moist',
        emergence: { answer: 'came-up', entryId },
        date: yesterday,
        note: 'Rows even',
      } as const;
      const save = () =>
        suggestions.recordCheck(gardenId, checkId, input, undefined, {
          today,
          emergence: copy('came-up'),
        });
      await save();
      await save();

      await expect(
        database.activity.where('plantingId').equals(carrot.id).toArray(),
      ).resolves.toMatchObject([
        { kind: 'check', check: expect.any(String) },
        { kind: 'check', check: expect.any(String) },
      ]);
      await expect(database.activity.get(entryId)).resolves.toMatchObject({
        observation: 'came-up',
        suggestionId: emergenceId,
      });
      await expect(database.activity.get(checkId)).resolves.toMatchObject({ note: 'Rows even' });
      await expect(emergence()).resolves.toMatchObject({ cameUpOn: yesterday });
    });

    it('records Not yet from Log work without a history entry, counted from today', async () => {
      // Log work dated 10 June, answered on 16 June: the checks come back after today.
      await suggestions.recordCheck(
        gardenId,
        generateUuidV7(),
        {
          plantingId: carrot.id,
          emergence: { answer: 'not-yet', entryId: generateUuidV7() },
          harvest: 'not-yet',
          date: '2026-06-10' as LocalDate,
        },
        undefined,
        { today },
      );

      await expect(database.activity.where('plantingId').equals(carrot.id).count()).resolves.toBe(
        0,
      );
      await expect(emergence()).resolves.toMatchObject({
        emergence: { state: { kind: 'reminded', on: '2026-06-19' } },
        harvest: { state: { kind: 'reminded', on: '2026-06-23' } },
      });
    });

    it('refuses sowing answers without the day they are given', async () => {
      await expect(
        suggestions.recordCheck(gardenId, generateUuidV7(), {
          plantingId: carrot.id,
          harvest: 'not-yet',
          date: today,
        }),
      ).rejects.toThrow();
    });

    it('keeps sowing checks to their garden', async () => {
      const otherId = `${otherGardenId}:${otherPlanting.id}:emergence:1`;
      await expect(
        suggestions.answerEmergence(
          gardenId,
          otherId,
          generateUuidV7(),
          'came-up',
          today,
          copy('came-up'),
        ),
      ).rejects.toThrow(SuggestionUnavailable);
      await expect(
        suggestions.askAgain(
          gardenId,
          `${gardenId}:${otherPlanting.id}:harvest:1`,
          today,
          copy('not-yet'),
        ),
      ).rejects.toThrow(PlantingUnavailable);
      await expect(suggestions.sowingPlanting(gardenId, otherId)).resolves.toBeUndefined();
    });

    it('removes the answers with the planting', async () => {
      await suggestions.answerEmergence(
        gardenId,
        emergenceId,
        generateUuidV7(),
        'came-up',
        today,
        copy('came-up'),
      );

      await TestBed.inject(PlantingPersistence).remove(carrot.id);
      await expect(database.suggestion.count()).resolves.toBe(0);
    });
  });

  it('removes a planting with its suggestions and dismissals', async () => {
    const carrotId = (await check('dry')) ?? '';
    await suggestions.dismiss(gardenId, carrotId, today, evidence);
    await check('dry', today, lettuce);

    await TestBed.inject(PlantingPersistence).remove(carrot.id);
    await expect(database.suggestion.toArray()).resolves.toMatchObject([
      { plantingId: lettuce.id },
    ]);
    await expect(database.dismissal.count()).resolves.toBe(0);
  });

  describe('on a cleared planting', () => {
    it('refuses new checks, waterings and accepts, and still reads its checks by ID', async () => {
      const id = await check('dry');
      await TestBed.inject(PlantingPersistence).setCleared(carrot.id, today);

      await expect(check('dry')).rejects.toThrow(PlantingUnavailable);
      await expect(
        suggestions.recordWatering(
          gardenId,
          id ?? '',
          watering({ kind: 'planting', plantingId: carrot.id }),
          evidence,
        ),
      ).rejects.toThrow(PlantingUnavailable);
      await expect(
        suggestions.accept(gardenId, id ?? '', generateUuidV7(), 'Water Carrot', today, evidence),
      ).rejects.toThrow(PlantingUnavailable);
      await expect(state(id)).resolves.toEqual({ kind: 'open' });
      await expect(suggestions.sowingPlantingOf(gardenId, carrot.id)).resolves.toMatchObject({
        target: { plantingId: carrot.id },
      });
      await expect(suggestions.listGarden(gardenId)).resolves.toMatchObject({
        suggestions: [],
        sowing: [
          expect.objectContaining({ target: expect.objectContaining({ plantingId: lettuce.id }) }),
        ],
      });
    });
  });
});
