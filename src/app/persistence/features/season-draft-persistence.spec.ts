import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { CropProjectPersistence } from './crop-project-persistence';
import { GardenPersistence } from './garden-persistence';
import {
  DraftChanged,
  ProjectsChanged,
  RunOutdated,
  SeasonDraftPersistence,
} from './season-draft-persistence';
import { GardenUnavailable, SpacePersistence, SpaceUnavailable } from './space-persistence';
import { TaskPersistence } from './task-persistence';
import { HortinisDatabase } from '../hortinis-database';
import { type SeasonCreation, type SeasonRow, type SeasonRun } from '../../features/season-draft';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

const day = (value: string) => value as LocalDate;
const today = day('2027-01-19');
const dates = { start: day('2027-05-15'), end: day('2027-05-29') };

describe('SeasonDraftPersistence', () => {
  let name: string;
  let database: HortinisDatabase;
  let drafts: SeasonDraftPersistence;
  let gardenId: HortinisUuid;
  let bed: HortinisUuid;

  const row = (fields: Partial<SeasonRow> = {}): SeasonRow => ({
    id: generateUuidV7(),
    crop: { source: 'own', name: 'Tomato' },
    ...fields,
  });

  /** What a run gives an empty row. */
  const filledIn = (empty: SeasonRow): SeasonRow => ({
    ...empty,
    spaceId: bed,
    start: 'planted',
    dates,
    entry: { kind: 'area', squareMetres: 6 },
    filled: {
      space: { from: dates.start, free: 6 },
      start: { factId: 'spacing' },
      dates: { rule: 'calendar', calendarRuleId: 'window' },
      entry: { free: 6, sharedBy: 1 },
    },
  });

  beforeEach(async () => {
    name = `hortinis-drafts-${crypto.randomUUID()}`;
    database = new HortinisDatabase(name);
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: database }],
    });
    drafts = TestBed.inject(SeasonDraftPersistence);
    gardenId = (await TestBed.inject(GardenPersistence).createGarden({ name: 'Home' })).id;
    bed = (await TestBed.inject(SpacePersistence).createSpace(gardenId, { name: 'Bed' })).id;
  });

  afterEach(async () => {
    database.close();
    await database.delete();
  });

  const rows = async () => (await drafts.get(gardenId))?.rows ?? [];

  /** The same persistence on its own connection, as a second tab has. */
  function secondTab(): { drafts: SeasonDraftPersistence; close: () => void } {
    const other = new HortinisDatabase(name);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: HortinisDatabase, useValue: other }],
    });
    return { drafts: TestBed.inject(SeasonDraftPersistence), close: () => other.close() };
  }

  const runOf = (before: SeasonRow[], after: SeasonRow[]): SeasonRun => ({
    id: generateUuidV7(),
    before,
    after,
  });

  /** Adds empty rows, fills them in and returns the run. */
  async function run(...empty: SeasonRow[]): Promise<SeasonRun> {
    await drafts.addRows(gardenId, empty, today);
    const applied = runOf(await rows(), empty.map(filledIn));
    await drafts.applyRun(gardenId, applied, today);
    return applied;
  }

  it('adds several rows once, all or none', async () => {
    const [first, second] = [row(), row()];
    await drafts.addRows(gardenId, [second, first], today);
    await drafts.addRows(gardenId, [first, second], today);
    await expect(rows()).resolves.toEqual([first, second]);

    const elsewhere = row({ spaceId: generateUuidV7() });
    await expect(drafts.addRows(gardenId, [row(), elsewhere], today)).rejects.toBeInstanceOf(
      SpaceUnavailable,
    );
    await expect(rows()).resolves.toHaveLength(2);
  });

  describe('a run', () => {
    it('is written once to the draft it was worked out from', async () => {
      const [first, second] = [row(), row()];
      const applied = await run(first, second);
      await expect(rows()).resolves.toEqual([filledIn(first), filledIn(second)]);

      await expect(drafts.applyRun(gardenId, applied, today)).rejects.toBeInstanceOf(DraftChanged);
    });

    it.each<[string, (rows: SeasonRow[]) => Promise<void>]>([
      [
        'a row changed',
        ([first]) => drafts.changeRow(gardenId, { ...first!, start: 'sown' }, today),
      ],
      ['a row was added', () => drafts.addRows(gardenId, [row()], today)],
      ['a row left', ([first]) => drafts.removeRow(gardenId, first!.id, today)],
    ])('is refused once %s', async (_, change) => {
      await drafts.addRows(gardenId, [row(), row()], today);
      const before = await rows();
      await change(before);
      const current = await rows();

      await expect(
        drafts.applyRun(gardenId, runOf(before, before.map(filledIn)), today),
      ).rejects.toBeInstanceOf(DraftChanged);
      await expect(rows()).resolves.toEqual(current);
    });

    it('is refused for a removed garden and a space of another garden', async () => {
      const empty = row();
      await drafts.addRows(gardenId, [empty], today);
      const after = [{ ...filledIn(empty), spaceId: generateUuidV7() }];
      await expect(drafts.applyRun(gardenId, runOf([empty], after), today)).rejects.toBeInstanceOf(
        SpaceUnavailable,
      );

      await TestBed.inject(GardenPersistence).disableGarden(gardenId);
      for (const command of [
        drafts.applyRun(gardenId, runOf([empty], [filledIn(empty)]), today),
        drafts.undoRun(gardenId, runOf([empty], after), today),
        drafts.clearFilled(gardenId, today),
      ]) {
        await expect(command).rejects.toBeInstanceOf(GardenUnavailable);
      }
    });

    it('is written by one of two tabs', async () => {
      const empty = row();
      await drafts.addRows(gardenId, [empty], today);
      const tab = secondTab();
      const applied = runOf([empty], [filledIn(empty)]);

      const results = await Promise.allSettled([
        drafts.applyRun(gardenId, applied, today),
        tab.drafts.applyRun(gardenId, applied, today),
      ]);

      expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      tab.close();
    });

    it('is undone but for what another tab changed, removed or added since', async () => {
      const [first, second, gone] = [row(), row(), row()];
      const applied = await run(first, second, gone);
      const tab = secondTab();
      const [edited] = await rows();
      const filled = { ...edited!.filled };
      delete filled.entry;
      const mine: SeasonRow = { ...edited!, entry: { kind: 'count', amount: 6 }, filled };
      const added = row();
      await tab.drafts.changeRow(gardenId, mine, today);
      await tab.drafts.removeRow(gardenId, gone.id, today);
      await tab.drafts.addRows(gardenId, [added], today);

      await drafts.undoRun(gardenId, applied, today);

      await expect(rows()).resolves.toEqual([
        { ...first, entry: { kind: 'count', amount: 6 } },
        second,
        added,
      ]);
      tab.close();
    });

    it('can have all its values removed, and brought back', async () => {
      const [first, second] = [row(), row({ start: 'sown' })];
      await run(first);
      await drafts.addRows(gardenId, [second], today);
      const before = await rows();

      const cleared = await drafts.clearFilled(gardenId, today);
      await expect(rows()).resolves.toEqual([first, second]);

      await drafts.undoRun(gardenId, cleared, today);
      await expect(rows()).resolves.toEqual(before);
    });

    it.each<[string, (first: SeasonRow) => SeasonRow]>([
      // The later run chose the bed again for the same reason, but for another crop.
      ['the same values', (first) => first],
      // The later run left a value empty with a new reason.
      ['a reason alone', (first) => ({ ...first, left: { repeat: 'too-short' } })],
    ])('cannot be undone after a newer run in another tab: %s', async (_, change) => {
      const applied = await run(row());
      const tab = secondTab();
      const renamed: SeasonRow = {
        ...(await rows())[0]!,
        crop: { source: 'own', name: 'Leek' },
        reasonsFor: { crop: { source: 'own', name: 'Tomato' } },
      };
      await tab.drafts.changeRow(gardenId, renamed, today);
      const next = { ...renamed };
      delete next.reasonsFor;
      const newer = runOf([renamed], [change(next)]);
      await tab.drafts.applyRun(gardenId, newer, today);
      const current = await rows();

      await expect(drafts.undoRun(gardenId, applied, today)).rejects.toBeInstanceOf(RunOutdated);
      await expect(rows()).resolves.toEqual(current);
      await expect(drafts.get(gardenId)).resolves.toMatchObject({ lastRun: newer.id });

      await tab.drafts.undoRun(gardenId, newer, today);
      await expect(rows()).resolves.toEqual([renamed]);
      tab.close();
    });

    it('cannot be undone after its values were removed in another tab, nor twice', async () => {
      const applied = await run(row());
      const tab = secondTab();
      const cleared = await tab.drafts.clearFilled(gardenId, today);
      await expect(drafts.undoRun(gardenId, applied, today)).rejects.toBeInstanceOf(RunOutdated);

      await drafts.undoRun(gardenId, cleared, today);
      await expect(drafts.get(gardenId)).resolves.not.toHaveProperty('lastRun');
      await expect(drafts.undoRun(gardenId, cleared, today)).rejects.toBeInstanceOf(RunOutdated);
      tab.close();
    });

    describe('after its draft was empty', () => {
      const emptied: [string, (filled: SeasonRow) => Promise<() => Promise<unknown>>][] = [
        [
          'its crop removed and put back',
          async (filled) => {
            await drafts.removeRow(gardenId, filled.id, today);
            return () => drafts.addRows(gardenId, [filled], today);
          },
        ],
        [
          'its projects created and undone',
          async (filled) => {
            const creation = { rows: [{ row: filled, projectIds: [generateUuidV7()] }] };
            await drafts.create(gardenId, creation, new Map(), today);
            return () => drafts.undoCreate(gardenId, creation, today);
          },
        ],
      ];

      it.each(emptied)('can still be undone: %s', async (_, leave) => {
        const empty = row();
        const applied = await run(empty);
        const comeBack = await leave(filledIn(empty));
        await expect(drafts.get(gardenId)).resolves.toBeNull();
        await comeBack();

        await drafts.undoRun(gardenId, applied, today);
        await expect(rows()).resolves.toEqual([empty]);
      });

      it.each(emptied)('cannot once values were removed: %s', async (_, leave) => {
        const empty = row();
        const applied = await run(empty);
        const comeBack = await leave(filledIn(empty));
        await drafts.clearFilled(gardenId, today);
        await comeBack();

        await expect(drafts.undoRun(gardenId, applied, today)).rejects.toBeInstanceOf(RunOutdated);
        await expect(rows()).resolves.toEqual([filledIn(empty)]);
      });

      it('cannot after a newer run, nor in a new draft', async () => {
        const empty = row();
        const applied = await run(empty);
        const filled = filledIn(empty);
        await drafts.removeRow(gardenId, empty.id, today);
        await drafts.addRows(gardenId, [filled], today);
        await drafts.applyRun(gardenId, runOf([filled], [filled]), today);
        await expect(drafts.undoRun(gardenId, applied, today)).rejects.toBeInstanceOf(RunOutdated);

        await drafts.discard(gardenId);
        await expect(database.seasonDraft.count()).resolves.toBe(0);
        await drafts.addRows(gardenId, [filled], today);
        await expect(drafts.undoRun(gardenId, applied, today)).rejects.toBeInstanceOf(RunOutdated);
      });
    });

    it('changes nothing when the garden has no draft', async () => {
      await expect(drafts.clearFilled(gardenId, today)).resolves.toMatchObject({
        before: [],
        after: [],
      });
      await expect(drafts.undoRun(gardenId, runOf([row()], [row()]), today)).rejects.toBeInstanceOf(
        RunOutdated,
      );
      await expect(drafts.get(gardenId)).resolves.toBeNull();
    });
  });

  describe('a creation with a seedlings task', () => {
    const task = () => ({
      id: generateUuidV7(),
      title: 'Sow Tomato indoors',
      due: day('2027-03-01'),
      until: day('2027-04-15'),
    });
    const ready = () => row({ spaceId: bed, start: 'planted', dates, seedlings: true });
    const none = new Map();

    async function prepared(): Promise<SeasonCreation> {
      const [tomato, leek] = [ready(), row({ spaceId: bed, start: 'sown', dates })];
      await drafts.addRows(gardenId, [tomato, leek], today);
      return {
        rows: [
          { row: leek, projectIds: [generateUuidV7()] },
          { row: tomato, projectIds: [generateUuidV7()], task: task() },
        ],
      };
    }
    const open = () => TestBed.inject(TaskPersistence).listOpen(gardenId);

    it('adds the task once, whatever the retries and tabs', async () => {
      const creation = await prepared();
      const tab = secondTab();

      await Promise.all([
        drafts.create(gardenId, creation, none, today),
        tab.drafts.create(gardenId, creation, none, today),
      ]);
      await drafts.create(gardenId, creation, none, today);

      await expect(database.task.toArray()).resolves.toEqual([
        { ...creation.rows[1]!.task, gardenId },
      ]);
      tab.close();
    });

    it('adds no project when the task cannot be written', async () => {
      const creation = await prepared();
      const add = vi.spyOn(database.task, 'bulkAdd').mockRejectedValue(new Error('Quota'));
      await expect(drafts.create(gardenId, creation, none, today)).rejects.toThrow('Quota');
      add.mockRestore();

      await expect(database.cropProject.count()).resolves.toBe(0);
      await expect(rows()).resolves.toHaveLength(2);
    });

    it('creates from a row whose keys are in another order', async () => {
      const creation = await prepared();
      const rows = creation.rows.map((item) => ({
        ...item,
        row: Object.fromEntries(Object.entries(item.row).reverse()) as unknown as SeasonRow,
      }));
      await drafts.create(gardenId, { rows }, none, today);
      await expect(database.cropProject.count()).resolves.toBe(2);
    });

    it('takes the task away with Undo', async () => {
      const creation = await prepared();
      await drafts.create(gardenId, creation, none, today);
      await expect(open()).resolves.toMatchObject([
        { title: 'Sow Tomato indoors', due: '2027-03-01', until: '2027-04-15' },
      ]);

      await expect(drafts.undoCreate(gardenId, creation, today)).resolves.toEqual({
        removed: 1,
        kept: 0,
      });

      await expect(database.task.count()).resolves.toBe(0);
      await expect(rows()).resolves.toHaveLength(2);
    });

    it('keeps a task marked done, also when the same projects are created again', async () => {
      const creation = await prepared();
      const { id } = creation.rows[1]!.task!;
      await drafts.create(gardenId, creation, none, today);
      await TestBed.inject(TaskPersistence).complete(gardenId, id, today);

      await expect(drafts.undoCreate(gardenId, creation, today)).resolves.toEqual({
        removed: 0,
        kept: 1,
      });
      await expect(database.task.toArray()).resolves.toMatchObject([{ id, completedOn: today }]);

      await drafts.create(gardenId, creation, none, today);
      await expect(database.task.toArray()).resolves.toMatchObject([{ id, completedOn: today }]);
      await expect(database.cropProject.count()).resolves.toBe(2);
    });

    it('leaves the task when its project goes, and when Undo is refused', async () => {
      const creation = await prepared();
      await drafts.create(gardenId, creation, none, today);
      await TestBed.inject(CropProjectPersistence).delete(
        gardenId,
        creation.rows[1]!.projectIds[0]!,
      );

      await expect(drafts.undoCreate(gardenId, creation, today)).rejects.toBeInstanceOf(
        ProjectsChanged,
      );
      await expect(open()).resolves.toHaveLength(1);
    });
  });
});
