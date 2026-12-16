import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { ActivityPersistence } from '../../persistence/features/activity-persistence';
import { PlantingPersistence } from '../../persistence/features/planting-persistence';
import { TaskPersistence } from '../../persistence/features/task-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { SuggestionPersistence } from '../../persistence/features/suggestion-persistence';
import { SuggestionService } from '../suggestion/suggestion-service';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { type LogWorkInput } from '../activity';
import { type Garden } from '../garden';
import { GardenService } from '../garden/garden-service';
import { type Planting } from '../planting';
import { PlantingService } from '../planting/planting-service';
import { CropProjectService } from '../plan/crop-project-service';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { TaskService } from '../task/task-service';
import { ActivityService } from './activity-service';

describe('History', () => {
  let database: HortinisDatabase;
  let harness: RouterTestingHarness | undefined;
  let garden: Garden;
  let patio: Space;
  let bed: Space;
  let basil: Planting;
  const wide = signal(false);

  const body = () => document.body;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const all = (selector: string, root: ParentNode = body()) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector));
  const page = () => body().querySelector<HTMLElement>('hortinis-history')!;
  const snackBar = () =>
    text(body().querySelector('mat-snack-bar-container .mat-mdc-snack-bar-label'));
  const snackButton = () =>
    body().querySelector<HTMLButtonElement>('mat-snack-bar-container button')!;
  const days = () =>
    all('.day', page()).map((day) => ({
      heading: text(day.querySelector('h2')),
      entries: all('.entry', day).map((entry) =>
        all('.entry__text > span', entry).map(text).join(' / '),
      ),
    }));
  const entry = (title: string) =>
    all('[data-entry]', page()).find((element) => text(element).startsWith(title));
  const more = (title: string) => entry(title)!.querySelector<HTMLButtonElement>('.more')!;
  const menuItems = () => all('.mat-mdc-menu-panel [mat-menu-item]').map(text);
  const menuNote = () => text(body().querySelector('.mat-mdc-menu-panel .menu-note'));
  const menuItem = (name: string) =>
    all('.mat-mdc-menu-panel [mat-menu-item]').find((element) => text(element) === name)!;
  const dialog = () => body().querySelector<HTMLElement>('mat-dialog-container');

  async function stable(): Promise<void> {
    for (let index = 0; index < 3; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function until(check: () => boolean, description: string): Promise<void> {
    const passes = () => {
      try {
        return check();
      } catch {
        return false;
      }
    };
    for (let attempt = 0; attempt < 100 && !passes(); attempt++) {
      await stable();
    }
    expect(passes(), description).toBe(true);
  }

  async function click(element: HTMLElement | undefined): Promise<void> {
    element!.click();
    await stable();
  }

  async function open(path = `/history/${garden.id}`): Promise<void> {
    harness ??= await RouterTestingHarness.create();
    await harness.navigateByUrl(path);
  }

  async function log(input: Omit<LogWorkInput, 'date'> & { date: string }): Promise<void> {
    const result = await TestBed.inject(ActivityService).logWork(garden.id, generateUuidV7(), {
      ...input,
      date: input.date as LocalDate,
    });
    if (!result.ok) throw new Error(result.failure);
  }

  async function space(name: string): Promise<Space> {
    const result = await TestBed.inject(SpaceService).createSpace(garden.id, { name });
    if (!result.ok) throw new Error(result.failure);
    return result.value;
  }

  beforeEach(async () => {
    wide.set(false);
    database = new HortinisDatabase(`hortinis-history-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: Device, useValue: { wide } },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 9, 0)) },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
  });

  afterEach(async () => {
    harness?.fixture.destroy();
    harness = undefined;
    database.close();
    await database.delete();
  });

  describe('with a garden', () => {
    beforeEach(async () => {
      garden = await TestBed.inject(GardenService).createGarden({ name: 'Home' });
      patio = await space('Patio container');
      bed = await space('East bed');
      const result = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
        spaceId: patio.id,
        crop: { source: 'own', name: 'Basil' },
        start: 'sown',
        date: '2026-06-03' as LocalDate,
      });
      if (!result.ok) throw new Error(result.failure);
      basil = result.value;
    });

    it('groups the entries by day, newest first, with their targets and notes', async () => {
      await log({
        work: { kind: 'weeding' },
        target: { kind: 'space', spaceId: bed.id },
        date: '2026-06-15',
      });
      await log({
        work: { kind: 'watering', litres: 2 },
        target: { kind: 'planting', plantingId: basil.id },
        date: '2026-06-16',
        note: 'Soil was dry 3 cm down',
      });
      await log({
        work: { kind: 'other', name: 'Mulching' },
        target: { kind: 'space', spaceId: patio.id },
        date: '2026-06-13',
      });
      await open();

      await until(() => days().length === 4, 'four days');
      expect(days()).toEqual([
        {
          heading: 'Today · Tuesday 16 June',
          entries: ['Watering · 2 L / Basil · Patio container / Soil was dry 3 cm down'],
        },
        { heading: 'Yesterday · Monday 15 June', entries: ['Weeding / East bed'] },
        { heading: 'Saturday 13 June', entries: ['Mulching / Patio container'] },
        { heading: 'Wednesday 3 June', entries: ['Sown / Basil · Patio container'] },
      ]);
      expect(more('Watering').getAttribute('aria-label')).toBe('More for Watering');
      expect(text(page().querySelector('h1'))).toBe('Activity history');
    });

    it('shows a table with day rows on a desktop', async () => {
      wide.set(true);
      await log({
        work: { kind: 'watering', litres: 0.5 },
        target: { kind: 'planting', plantingId: basil.id },
        date: '2026-06-16',
      });
      await open();

      await until(() => all('tbody tr', page()).length === 4, 'table rows');
      expect(all('thead th', page()).map(text)).toEqual(['Activity', 'For', 'Water', 'Note']);
      expect(
        all('tbody tr', page()).map((row) => all('th, td', row).map(text).join(' / ')),
      ).toEqual([
        'Today · Tuesday 16 June',
        'Watering / Basil · Patio container / 0.5 L /  / ',
        'Wednesday 3 June',
        'Sown / Basil · Patio container /  /  / ',
      ]);
    });

    it('deletes an entry at once and restores it with Undo', async () => {
      await log({
        work: { kind: 'weeding' },
        target: { kind: 'space', spaceId: bed.id },
        date: '2026-06-16',
      });
      await open();
      await until(() => !!entry('Weeding'), 'entry shown');

      await click(more('Weeding'));
      expect(menuItems()).toEqual(['Delete']);
      expect(menuNote()).toBe('');
      await click(menuItem('Delete'));

      await until(() => snackBar() === 'Entry deleted. Undo', 'message');
      await until(() => !entry('Weeding'), 'entry gone');
      expect(document.activeElement).toBe(more('Sown'));

      await click(snackButton());
      await until(() => !!entry('Weeding'), 'entry back');
      await until(() => document.activeElement === more('Weeding'), 'focus on its ⋮');
    });

    it('opens the task again when its Done entry is deleted, and Undo completes it again', async () => {
      const tasks = TestBed.inject(TaskService);
      const id = generateUuidV7();
      await tasks.add(garden.id, id, { title: 'Thin the lettuce' });
      await tasks.complete(garden.id, id);
      const openTitles = async () =>
        (await TestBed.inject(TaskPersistence).listOpen(garden.id)).map(({ title }) => title);
      await open();
      await until(() => !!entry('Done: Thin the lettuce'), 'Done entry shown');

      await click(more('Done: Thin the lettuce'));
      expect(menuItems()).toEqual(['Delete']);
      expect(menuNote()).toBe('Its task opens again.');
      await click(menuItem('Delete'));

      await until(() => snackBar() === 'Entry deleted. The task is open again. Undo', 'message');
      expect(await openTitles()).toEqual(['Thin the lettuce']);

      await click(snackButton());
      await until(() => !!entry('Done: Thin the lettuce'), 'entry back');
      expect(await openTitles()).toEqual([]);
    });

    it('changes the planting from its Sown entry and stays on History', async () => {
      await open();
      await until(() => !!entry('Sown'), 'Sown entry shown');

      await click(more('Sown'));
      expect(menuItems()).toEqual(['Change the planting']);
      expect(menuNote()).toBe('This entry follows its planting.');
      await click(menuItem('Change the planting'));
      await until(() => text(dialog()?.querySelector('h2')) === 'Change planting', 'dialog');
      await click(dialog()!.querySelectorAll<HTMLElement>('mat-button-toggle button')[1]!);
      await click(dialog()!.querySelector<HTMLElement>('button[type="submit"]')!);

      await until(() => dialog() === null, 'dialog closed');
      await until(() => !!entry('Planted'), 'entry follows the planting');
      expect(TestBed.inject(Router).url).toBe(`/history/${garden.id}`);
      expect(await TestBed.inject(PlantingPersistence).listBySpace(patio.id)).toMatchObject([
        { id: basil.id, start: 'planted' },
      ]);
      await until(() => document.activeElement === more('Planted'), 'focus on its ⋮');
    });

    it('shows the empty state', async () => {
      await TestBed.inject(PlantingService).remove(basil.id);
      await open();

      await until(
        () => text(page().querySelector('.empty h2')) === 'No work recorded yet',
        'empty state',
      );
      expect(text(page().querySelector('.empty p'))).toBe(
        'Work you log on the garden walk and tasks you complete appear here, newest first.',
      );
    });

    it('shows loading, then an error with Try again', async () => {
      const persistence = TestBed.inject(ActivityPersistence);
      const history = persistence.history.bind(persistence);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const spy = vi.spyOn(persistence, 'history').mockImplementation(async () => {
        await held;
        throw new Error('Read failed.');
      });
      await open();

      await until(
        () => text(page().querySelector('.loading')) === 'Loading history…',
        'loading state',
      );
      release();
      await until(
        () => text(page().querySelector('.empty h2')) === 'Could not load the history.',
        'error state',
      );
      spy.mockImplementation(history);
      await click(all('button', page()).find((element) => text(element) === 'Try again'));
      await until(() => !!entry('Sown'), 'loaded');
    });

    it('labels checks, and the watering that answered a suggestion or its task', async () => {
      const suggestions = TestBed.inject(SuggestionService);
      const check = async (observation: 'dry' | 'moist', date: string) => {
        const result = await suggestions.recordCheck(garden.id, generateUuidV7(), {
          plantingId: basil.id,
          observation,
          date: date as LocalDate,
        });
        if (!result.ok) throw new Error(result.failure);
        return result.value ?? '';
      };
      const first = await check('dry', '2026-06-14');
      await suggestions.recordWatering(garden.id, first, generateUuidV7(), {
        date: '2026-06-14' as LocalDate,
      });
      const second = await check('dry', '2026-06-15');
      const taskId = generateUuidV7();
      await suggestions.accept(garden.id, second, taskId, 'Water Basil');
      await TestBed.inject(TaskService).complete(garden.id, taskId);
      await check('moist', '2026-06-16');
      await open();

      await until(() => days().length === 4, 'four days');
      // Entries of one day keep their creation order, which a fixed clock does not decide here.
      const sorted = days().map((day) => ({ ...day, entries: [...day.entries].sort() }));
      expect(sorted.slice(0, 3)).toEqual([
        {
          heading: 'Today · Tuesday 16 June',
          entries: [
            'Checked soil near the roots: Moist / Basil · Patio container',
            'Watering / Basil · Patio container / Task: Water Basil',
          ],
        },
        {
          heading: 'Yesterday · Monday 15 June',
          entries: ['Checked soil near the roots: Dry / Basil · Patio container'],
        },
        {
          heading: 'Sunday 14 June',
          entries: [
            'Checked soil near the roots: Dry / Basil · Patio container',
            'Watering / Basil · Patio container / After the dry-soil check',
          ],
        },
      ]);
      expect(
        entry('Checked soil near the roots: Moist')?.querySelector('.icon--check'),
      ).not.toBeNull();
    });

    it('closes the open suggestion when its Dry entry is deleted, and Undo restores both', async () => {
      const result = await TestBed.inject(SuggestionService).recordCheck(
        garden.id,
        generateUuidV7(),
        { plantingId: basil.id, observation: 'dry', date: '2026-06-16' as LocalDate },
      );
      if (!result.ok || !result.value) throw new Error('No suggestion.');
      const id = result.value;
      const state = async () =>
        (await TestBed.inject(SuggestionPersistence).get(garden.id, id))?.state;
      await open();

      await until(() => !!entry('Checked soil near the roots: Dry'), 'entry');
      await click(more('Checked soil near the roots: Dry'));
      expect(menuNote()).toBe(
        'Its suggestion closes if you haven’t answered it and no other dry check remains. A task already added stays.',
      );
      await click(menuItem('Delete'));
      await until(() => !entry('Checked soil near the roots: Dry'), 'deleted');
      expect(snackBar()).toBe('Entry deleted. Undo');
      expect(await state()).toBeUndefined();

      await click(snackButton());
      await until(() => !!entry('Checked soil near the roots: Dry'), 'restored');
      expect(await state()).toEqual({ kind: 'open' });
    });

    it('reopens a suggested task when its Watering entry is deleted, and says so', async () => {
      const suggestions = TestBed.inject(SuggestionService);
      const result = await suggestions.recordCheck(garden.id, generateUuidV7(), {
        plantingId: basil.id,
        observation: 'dry',
        date: '2026-06-16' as LocalDate,
      });
      if (!result.ok || !result.value) throw new Error('No suggestion.');
      const taskId = generateUuidV7();
      await suggestions.accept(garden.id, result.value, taskId, 'Water Basil');
      await TestBed.inject(TaskService).complete(garden.id, taskId);
      await open();

      await until(() => !!entry('Watering'), 'entry');
      await click(more('Watering'));
      expect(menuNote()).toBe('Its task opens again.');
      await click(menuItem('Delete'));
      await until(() => !entry('Watering'), 'deleted');
      expect(snackBar()).toBe('Entry deleted. The task is open again. Undo');
    });

    it('labels the emergence answers, and deleting one asks the check again', async () => {
      const emergenceId = `${garden.id}:${basil.id}:emergence:1`;
      const answer = (observation: 'came-up' | 'nothing', plantingId = basil.id) =>
        TestBed.inject(SuggestionPersistence).answerEmergence(
          garden.id,
          `${garden.id}:${plantingId}:emergence:1`,
          generateUuidV7(),
          observation,
          '2026-06-16' as LocalDate,
          {
            observation: { check: 'emergence', observation, date: '2026-06-16' as LocalDate },
            planting: { crop: { source: 'own', name: 'Basil' } },
            catalog: { status: 'own-crop' },
            savedOn: '2026-06-16' as LocalDate,
          },
        );
      const radish = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
        spaceId: bed.id,
        crop: { source: 'own', name: 'Radish' },
        start: 'sown',
        date: '2026-06-03' as LocalDate,
      });
      if (!radish.ok) throw new Error(radish.failure);
      await answer('came-up');
      await answer('nothing', radish.value.id);
      await open();

      await until(() => !!entry('Came up') && !!entry('Nothing came up'), 'entries');
      const icon = entry('Came up')?.querySelector('.icon--check mat-icon');
      expect(icon?.getAttribute('data-mat-icon-name')).toBe('sown');
      await click(more('Came up'));
      expect(menuNote()).toBe('Hortinis asks again whether it came up.');
      await click(menuItem('Delete'));
      await until(() => !entry('Came up'), 'deleted');
      await expect(
        TestBed.inject(SuggestionPersistence).sowingPlanting(garden.id, emergenceId),
      ).resolves.toMatchObject({ emergence: { state: { kind: 'open' } } });

      TestBed.inject(AppLanguage).select('fr');
      await until(() => !!entry('Rien n’a levé'), 'French label');
    });

    it('says deleting a Moist check that closed a suggestion can reopen it', async () => {
      const suggestions = TestBed.inject(SuggestionService);
      const check = async (observation: 'dry' | 'moist') =>
        suggestions.recordCheck(garden.id, generateUuidV7(), {
          plantingId: basil.id,
          observation,
          date: '2026-06-16' as LocalDate,
        });
      await check('dry');
      await check('moist');
      await open();

      await until(() => !!entry('Checked soil near the roots: Moist'), 'entry');
      await click(more('Checked soil near the roots: Moist'));
      expect(menuNote()).toBe('The suggestion it closed can open again.');
    });

    describe('cleared plantings', () => {
      beforeEach(async () => {
        await TestBed.inject(PlantingService).clear(basil.id, '2026-06-15' as LocalDate);
      });

      it('shows the Cleared entry and changes its day', async () => {
        await open();

        await until(() => !!entry('Cleared'), 'Cleared entry');
        expect(text(entry('Cleared'))).toBe('Cleared Basil · Patio container');
        await click(more('Cleared'));
        expect(menuItems()).toEqual(['Change date', 'Delete entry']);
        expect(menuNote()).toBe('Basil goes back to Patio container');

        await click(menuItem('Change date'));
        await until(() => text(dialog()?.querySelector('h2')) === 'Clear Basil', 'Clear sheet');
        await click(all('button', dialog()!).find((element) => text(element) === 'Today'));
        await click(all('button', dialog()!).find((element) => text(element) === 'Save'));
        await until(
          () => days()[0]?.heading === 'Today · Tuesday 16 June' && !!entry('Cleared'),
          'Cleared entry moved to today',
        );
      });

      it('puts the planting back on Delete entry, and Undo clears it again', async () => {
        await log({
          work: { kind: 'weeding' },
          target: { kind: 'space', spaceId: patio.id },
          date: '2026-06-15',
        });
        await open();
        await until(() => !!entry('Cleared'), 'Cleared entry');
        const order = () => all('[data-entry]', page()).map((row) => row.dataset['entry']);
        const before = order();

        await click(more('Cleared'));
        await click(menuItem('Delete entry'));
        await until(() => !entry('Cleared'), 'entry gone');
        await until(() => snackBar() === 'Basil is back in Patio container. Undo', 'message');
        const plantings = TestBed.runInInjectionContext(() =>
          TestBed.inject(PlantingService).plantings(() => patio.id),
        );
        await until(() => plantings.value()?.length === 1, 'Basil back in the walk');

        await click(snackButton());
        await until(() => !!entry('Cleared'), 'Cleared again');
        await until(() => plantings.value()?.length === 0, 'Basil left the walk again');
        // The entry comes back with its ID, in its place, and its ⋮ has focus again.
        expect(order()).toEqual(before);
        await until(() => document.activeElement === more('Cleared'), 'focus on its ⋮');
      });
    });

    it('marks a Sown entry that a crop project recorded', async () => {
      const id = generateUuidV7();
      await TestBed.inject(CropProjectService).create(garden.id, id, {
        spaceId: bed.id,
        crop: { source: 'own', name: 'Garlic' },
        start: 'sown',
        wait: false,
      });
      await TestBed.inject(CropProjectService).record(
        garden.id,
        id,
        generateUuidV7(),
        '2026-06-16' as LocalDate,
      );
      await open();

      await until(() => !!entry('Sown Garlic'), 'Sown entry');
      expect(text(entry('Sown Garlic'))).toBe('Sown Garlic · East bed From a crop project');
    });

    it('keeps a cleared planting’s day on or before its cleared day when changed', async () => {
      await TestBed.inject(PlantingService).clear(basil.id, '2026-06-15' as LocalDate);
      await open();
      await until(() => !!entry('Sown'), 'Sown entry');

      await click(more('Sown'));
      await click(menuItem('Change the planting'));
      await until(() => text(dialog()?.querySelector('h2')) === 'Change planting', 'dialog');
      const shortcut = (name: string) =>
        all('hortinis-past-date-field .shortcut', dialog()!).find(
          (element) => text(element) === name,
        ) as HTMLButtonElement;
      // Cleared on 15 June: Yesterday is that day, and Today comes after it.
      expect(shortcut('Today').disabled).toBe(true);
      expect(shortcut('Yesterday').disabled).toBe(false);

      // A day after it, as from another tab, is a field error on the date, not a dead end.
      vi.spyOn(TestBed.inject(PlantingService), 'change').mockResolvedValueOnce({
        ok: false,
        failure: 'date-after-cleared',
      });
      await click(dialog()!.querySelector<HTMLElement>('button[type="submit"]')!);
      await until(() => !!dialog()?.querySelector('mat-error'), 'error');
      expect(text(dialog()!.querySelector('hortinis-past-date-field mat-error'))).toBe(
        'Choose 15 June or an earlier day: it was cleared then.',
      );
      expect(dialog()!.querySelector('[role="alert"]')).toBeNull();
    });

    it('names the Cleared entry in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await TestBed.inject(PlantingService).clear(basil.id, '2026-06-15' as LocalDate);
      await open();

      await until(() => !!entry('Terminée'), 'Cleared entry');
      await click(more('Terminée'));
      expect(menuItems()).toEqual(['Changer la date', 'Supprimer l’entrée']);
      TestBed.inject(AppLanguage).select('en');
    });
  });

  it('invites the gardener to create a first garden', async () => {
    wide.set(true);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/history');

    await until(
      () => text(page()?.querySelector('.empty h2')) === 'Create your first garden',
      'no-garden state',
    );
    expect(text(page().querySelector('.empty p'))).toBe(
      'Activity history belongs to a garden. Create one to start.',
    );
  });
});
