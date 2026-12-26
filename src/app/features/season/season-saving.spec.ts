import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { SeasonDraftPersistence } from '../../persistence/features/season-draft-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type SeasonRow } from '../season-draft';
import { SeasonSaving } from './season-saving';
import { SeasonService } from './season-service';

describe('SeasonSaving', () => {
  let database: HortinisDatabase;
  let gardenId: HortinisUuid;
  let saving: SeasonSaving;
  let service: SeasonService;

  const row = (name: string): SeasonRow => ({
    id: generateUuidV7(),
    crop: { source: 'own', name },
    start: 'sown',
  });
  const names = (rows: readonly SeasonRow[] | undefined) =>
    rows?.map(({ crop }) => crop.source === 'own' && crop.name);
  const stored = async () =>
    names((await TestBed.inject(SeasonDraftPersistence).get(gardenId))?.rows);

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-saving-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2027, 0, 19, 9)) },
        SeasonSaving,
      ],
    });
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    service = TestBed.inject(SeasonService);
    saving = TestBed.inject(SeasonSaving);
    saving.gardenId.set(gardenId);
    await stable();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    database.close();
    await database.delete();
  });

  it('shows a change at once and saves the latest one of each row in order', async () => {
    const [first, second] = [row('R'), row('Leek')];
    const change = vi.spyOn(service, 'changeRow');
    saving.save(first);
    for (const name of ['Ra', 'Rad', 'Radish']) {
      saving.save({ ...first, crop: { source: 'own', name } });
    }
    saving.save(second);
    expect(names(saving.rows())).toEqual(['Radish', 'Leek']);

    await expect(saving.settled()).resolves.toBe(true);
    await expect(stored()).resolves.toEqual(['Radish', 'Leek']);
    expect(change).toHaveBeenCalledTimes(1);

    // Once shown by the live read, another tab's change is not hidden by this one.
    await stable();
    await service.changeRow(gardenId, { ...first, crop: { source: 'own', name: 'Turnip' } });
    await stable();
    expect(names(saving.rows())).toEqual(['Turnip', 'Leek']);
  });

  it('keeps a change that fails on screen until Try again', async () => {
    const radish = row('Radish');
    vi.spyOn(service, 'addRow').mockRejectedValueOnce(new Error('full'));
    saving.save(radish);
    await expect(saving.settled()).resolves.toBe(false);
    expect(names(saving.rows())).toEqual(['Radish']);
    await expect(saving.retry()).resolves.toBe(true);

    vi.spyOn(service, 'changeRow').mockRejectedValue(new Error('full'));
    saving.save({ ...radish, start: 'planted' });
    await expect(saving.settled()).resolves.toBe(false);
    await stable();
    expect(saving.failed()).toBe(true);
    expect(saving.rows()?.[0]?.start).toBe('planted');

    vi.restoreAllMocks();
    await expect(saving.retry()).resolves.toBe(true);
    const draft = await TestBed.inject(SeasonDraftPersistence).get(gardenId);
    expect(draft?.rows[0]?.start).toBe('planted');
  });

  it('hides a removed row and puts it back', async () => {
    const [first, second] = [row('Radish'), row('Leek')];
    saving.save(first);
    saving.save(second);
    await saving.settled();

    await expect(saving.remove(first.id)).resolves.toBe(true);
    expect(names(saving.rows())).toEqual(['Leek']);
    saving.save(first);
    await saving.settled();
    await stable();
    expect(names(saving.rows())).toEqual(['Radish', 'Leek']);
    await expect(stored()).resolves.toEqual(['Radish', 'Leek']);
  });

  it('lets go of a row another tab took out of the draft', async () => {
    const radish = row('Radish');
    saving.save(radish);
    await saving.settled();
    await stable();
    await database.table('seasonDraft').clear();
    saving.save({ ...radish, start: 'planted' });
    await expect(saving.settled()).resolves.toBe(true);
    await stable();
    expect(saving.rows()).toEqual([]);
  });
});
