import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { By } from '@angular/platform-browser';
import { MatSnackBar, type MatSnackBarDismiss } from '@angular/material/snack-bar';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { from } from 'rxjs';
import { routes } from '../../app.routes';
import { AppLanguage } from '../../localization/app-language';
import { ActivityPersistence } from '../../persistence/features/activity-persistence';
import { TaskPersistence } from '../../persistence/features/task-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { type Clock, CLOCK, fixedClock, systemClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type WorkTarget } from '../activity';
import { type Garden } from '../garden';
import { GardenService } from '../garden/garden-service';
import { type Planting } from '../planting';
import { PlantingService } from '../planting/planting-service';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { type Task } from '../task';
import { SuggestionPersistence } from '../../persistence/features/suggestion-persistence';
import { SuggestionService } from '../suggestion/suggestion-service';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type Forecast } from '../forecast';
import { ForecastService } from '../forecast/forecast-service';
import { DueDateField } from './due-date-field';
import { TaskService } from './task-service';
import { CropProjectService } from '../plan/crop-project-service';

describe('Tasks', () => {
  let database: HortinisDatabase;
  let harness: RouterTestingHarness | undefined;
  let garden: Garden;
  let patio: Space;
  let herbs: Space;
  let tomato: Planting;
  let herbBasil: Planting;
  const wide = signal(false);
  let clock: Clock;

  const body = () => document.body;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const all = (selector: string, root: ParentNode = body()) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector));
  const page = () => body().querySelector<HTMLElement>('hortinis-tasks')!;
  const dialog = () => body().querySelector<HTMLElement>('mat-dialog-container');
  const panel = () => page().querySelector<HTMLElement>('.panel');
  const form = () => (dialog() ?? panel())!;
  const button = (name: string, root: ParentNode = body()) =>
    all('button', root).find((element) => text(element) === name) as HTMLButtonElement | undefined;
  const row = (title: string) =>
    all('.task', page()).find((element) => text(element.querySelector('.task__title')) === title);
  const checkbox = (title: string) =>
    body().querySelector<HTMLInputElement>(`input[aria-label="Mark done: ${title}"]`)!;
  const snackBar = () =>
    text(body().querySelector('mat-snack-bar-container .mat-mdc-snack-bar-label'));
  const snackButton = () =>
    body().querySelector<HTMLButtonElement>('mat-snack-bar-container button')!;
  const groups = () =>
    all('.group', page()).map((group) => ({
      heading: `${text(group.querySelector('h2'))} ${text(group.querySelector('.group__head span'))}`,
      rows: all('.task', group).map((element) => text(element.querySelector('.task__open'))),
    }));
  const field = (label: string) =>
    all('mat-form-field', form()).find(
      (element) => text(element.querySelector('mat-label')) === label,
    )!;
  const openTitles = async () =>
    (await TestBed.inject(TaskPersistence).listOpen(garden.id)).map(({ title }) => title);

  async function stable(): Promise<void> {
    for (let index = 0; index < 3; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** Waits for live queries, dialogs and navigation to settle until `check` passes. */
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

  async function open(): Promise<void> {
    harness ??= await RouterTestingHarness.create();
    await harness.navigateByUrl(`/tasks/${garden.id}`);
  }

  async function click(element: HTMLElement | undefined): Promise<void> {
    element!.click();
    await stable();
  }

  async function typeTitle(value: string): Promise<void> {
    const input = field('Task').querySelector<HTMLInputElement>('input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  async function plant(where: Space, name: string, variety?: string): Promise<Planting> {
    const result = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
      spaceId: where.id,
      crop: { source: 'own', name },
      ...(variety ? { variety: { source: 'own', name: variety } } : {}),
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    });
    if (!result.ok) throw new Error(result.failure);
    return result.value;
  }

  /** Adds an open task, created on an earlier day so that it can already be overdue. */
  async function task(title: string, due?: string, target?: WorkTarget): Promise<HortinisUuid> {
    const id = generateUuidV7();
    await TestBed.inject(TaskPersistence).add(
      garden.id,
      id,
      { title, ...(due ? { due: due as LocalDate } : {}), ...(target ? { target } : {}) },
      '2026-06-01' as LocalDate,
    );
    return id;
  }

  async function storedTask(title: string): Promise<Task | undefined> {
    return (await TestBed.inject(TaskPersistence).listOpen(garden.id)).find(
      (stored) => stored.title === title,
    );
  }

  beforeEach(async () => {
    wide.set(false);
    clock = fixedClock(new Date(2026, 5, 16, 9, 0));
    database = new HortinisDatabase(`hortinis-tasks-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: Device, useValue: { wide } },
        { provide: CLOCK, useValue: { now: () => clock.now(), today: () => clock.today() } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
  });

  async function seed(): Promise<void> {
    garden = await TestBed.inject(GardenService).createGarden({ name: 'Home' });
    const spaces = TestBed.inject(SpaceService);
    const container = await spaces.createSpace(garden.id, { name: 'Patio container' });
    if (!container.ok) throw new Error(container.failure);
    patio = container.value;
    const spiral = await spaces.createSpace(garden.id, { name: 'Herb spiral' });
    if (!spiral.ok) throw new Error(spiral.failure);
    herbs = spiral.value;
    await plant(patio, 'Basil');
    tomato = await plant(patio, 'Tomato', 'Sun Gold');
    herbBasil = await plant(herbs, 'Basil');
  }

  afterEach(async () => {
    vi.useRealTimers();
    harness?.fixture.destroy();
    harness = undefined;
    TestBed.inject(AppLanguage).select('en');
    database.close();
    await database.delete();
  });

  describe('with a garden', () => {
    beforeEach(seed);

    it('shows the last day of a task, which is overdue only once that day has passed', async () => {
      const id = await task('Sow Tomato indoors', '2026-06-14');
      await database.table('task').update(id, { until: '2026-06-30' });
      await open();
      await until(() => !!row('Sow Tomato indoors'), 'the task shown');
      expect(groups()).toEqual([
        { heading: 'Today 1', rows: ['Sow Tomato indoors 14 June · until 30 June'] },
      ]);
      expect(page().querySelector('.task__overdue')).toBeNull();

      wide.set(true);
      TestBed.inject(AppLanguage).select('fr');
      await stable();
      expect(text(row('Sow Tomato indoors')!.querySelector('.task__meta'))).toBe(
        'jusqu’au 30 juin',
      );
    });

    it('groups open tasks into Overdue, Today, Coming up and No date with counts', async () => {
      await task('Fix the hose reel');
      await task('Feed tomatoes', '2026-06-20', { kind: 'planting', plantingId: tomato.id });
      await task('Water the seedlings', '2026-06-16', { kind: 'space', spaceId: patio.id });
      await task('Pinch out basil flowers', '2026-06-16', {
        kind: 'planting',
        plantingId: herbBasil.id,
      });
      await task('Stake tomatoes', '2026-06-14', { kind: 'planting', plantingId: tomato.id });
      await open();

      await until(() => groups().length === 4, 'four groups');
      expect(groups()).toEqual([
        {
          heading: 'Overdue 1',
          rows: ['Stake tomatoes 14 June · Tomato · Sun Gold · Patio container'],
        },
        {
          heading: 'Today 2',
          rows: [
            'Water the seedlings Patio container',
            'Pinch out basil flowers Basil · Herb spiral',
          ],
        },
        {
          heading: 'Coming up 1',
          rows: ['Feed tomatoes Sat 20 June · Tomato · Sun Gold · Patio container'],
        },
        { heading: 'No date 1', rows: ['Fix the hose reel'] },
      ]);
      expect(row('Stake tomatoes')!.querySelector('.task__overdue')).not.toBeNull();
      expect(text(page().querySelector('h1'))).toBe('Tasks');
      expect(text(page().querySelector('hortinis-garden-switcher .name'))).toBe('Home');
    });

    it('hides empty groups and shows the date in its own column on a desktop', async () => {
      wide.set(true);
      await task('Stake tomatoes', '2026-06-14', { kind: 'planting', plantingId: tomato.id });
      await open();

      await until(() => groups().length === 1, 'one group');
      expect(groups()[0]!.heading).toBe('Overdue 1');
      expect(text(row('Stake tomatoes')!.querySelector('.task__meta'))).toBe(
        'Tomato · Sun Gold · Patio container',
      );
      expect(text(row('Stake tomatoes')!.querySelector('.task__date'))).toBe('14 June');
    });

    it('marks done with Undo, records the Done entry and undoes by unticking', async () => {
      await task('Water the seedlings', '2026-06-16', { kind: 'space', spaceId: patio.id });
      await task('Weed the edges', '2026-06-16');
      await open();
      await until(() => !!row('Weed the edges'), 'tasks shown');

      await click(checkbox('Water the seedlings'));
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      expect(text(snackButton())).toBe('Undo');
      expect(row('Water the seedlings')!.classList).toContain('task--done');
      expect(await openTitles()).toEqual(['Weed the edges']);
      const doneEntries = async () =>
        (await TestBed.inject(ActivityPersistence).history(garden.id)).filter(
          ({ type }) => type === 'activity',
        );
      expect(await doneEntries()).toMatchObject([
        {
          type: 'activity',
          activity: { work: { kind: 'task-done', taskTitle: 'Water the seedlings' } },
          target: { kind: 'space', spaceName: 'Patio container' },
        },
      ]);

      await click(snackButton());
      await until(
        () => document.activeElement === checkbox('Water the seedlings'),
        'focus back on the reopened task',
      );
      expect(await openTitles()).toEqual(['Water the seedlings', 'Weed the edges']);
      expect(await doneEntries()).toEqual([]);

      await click(checkbox('Weed the edges'));
      await until(() => snackBar() === 'Done: Weed the edges Undo', 'second done message');
      await click(checkbox('Weed the edges'));
      await until(() => snackBar() === '', 'message closed by unticking');
      await until(() => !row('Weed the edges')!.classList.contains('task--done'), 'unticked');
      expect(await openTitles()).toEqual(['Water the seedlings', 'Weed the edges']);
    });

    it('lets a completed task leave once its message closes', async () => {
      await task('Water the seedlings', '2026-06-16');
      await open();
      await until(() => !!row('Water the seedlings'), 'task shown');

      await click(checkbox('Water the seedlings'));
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      TestBed.inject(MatSnackBar).dismiss();

      await until(
        () => text(page().querySelector('.empty h2')) === 'No tasks or suggestions yet',
        'row gone',
      );
      expect(await openTitles()).toEqual([]);
    });

    it('keeps a task ticked again after Undo when the first message closes late', async () => {
      // The first Done message closes only when the test says so.
      const snackBars = TestBed.inject(MatSnackBar);
      const openMessage = snackBars.open.bind(snackBars);
      let closeFirst!: () => void;
      const firstClosed = new Promise<MatSnackBarDismiss>(
        (resolve) => (closeFirst = () => resolve({ dismissedByAction: true })),
      );
      vi.spyOn(snackBars, 'open').mockImplementationOnce((...args) => {
        const ref = openMessage(...args);
        ref.afterDismissed = () => from(firstClosed);
        return ref;
      });
      await task('Water the seedlings', '2026-06-16');
      await open();
      await until(() => !!row('Water the seedlings'), 'task shown');

      await click(checkbox('Water the seedlings'));
      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'done message');
      await click(snackButton());
      await until(
        () => document.activeElement === checkbox('Water the seedlings'),
        'reopened and focused',
      );

      // The second completion waits while the first message finishes closing.
      const service = TestBed.inject(TaskService);
      const complete = service.complete.bind(service);
      let releaseWrite!: () => void;
      const written = new Promise<void>((resolve) => (releaseWrite = resolve));
      vi.spyOn(service, 'complete').mockImplementationOnce(async (gardenId, id) => {
        await written;
        return complete(gardenId, id);
      });
      checkbox('Water the seedlings').click();
      closeFirst();
      await stable();
      releaseWrite();

      await until(() => snackBar() === 'Done: Water the seedlings Undo', 'second done message');
      expect(row('Water the seedlings')!.classList).toContain('task--done');
      expect(checkbox('Water the seedlings').checked).toBe(true);
      expect(await openTitles()).toEqual([]);
    });

    it('moves a Today task to Overdue at midnight while the page is open', async () => {
      vi.useFakeTimers({
        now: new Date(2026, 5, 16, 23, 59, 0),
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'Date'],
      });
      clock = systemClock;
      await task('Water the seedlings', '2026-06-16');
      await open();
      await until(() => groups()[0]?.heading === 'Today 1', 'today group');

      vi.advanceTimersByTime(60 * 1000);
      await until(() => groups()[0]?.heading === 'Overdue 1', 'overdue after midnight');
      expect(groups()[0]!.rows).toEqual(['Water the seedlings 16 June']);
    });

    it('adds a task in the phone dialog, with a target that tells two Basils apart', async () => {
      await task('Weed the edges');
      await open();
      await until(() => !!row('Weed the edges'), 'task shown');
      const add = button('Add a task', page())!;
      add.focus();

      await click(add);
      await until(() => text(dialog()?.querySelector('h2')) === 'Add a task', 'dialog open');
      await click(button('Add', dialog()!));
      expect(text(field('Task').querySelector('mat-error'))).toBe('Enter a task.');
      expect(document.activeElement).toBe(field('Task').querySelector('input'));

      await typeTitle('Pinch out basil flowers');
      await click(field('For (optional)').querySelector<HTMLElement>('.mat-mdc-select-trigger')!);
      expect(
        all('mat-optgroup').map((group) => [
          text(group.querySelector('.mat-mdc-optgroup-label')),
          all('mat-option', group).map(text),
        ]),
      ).toEqual([
        ['Patio container', ['Whole space', 'Basil', 'Tomato · Sun Gold']],
        ['Herb spiral', ['Whole space', 'Basil']],
      ]);
      await click(
        all('mat-option', all('mat-optgroup')[1]).find((element) => text(element) === 'Basil'),
      );
      expect(text(field('For (optional)').querySelector('mat-select-trigger'))).toBe(
        'Basil · Herb spiral',
      );

      await click(button('Add', dialog()!));
      await until(() => dialog() === null, 'dialog closed');
      expect(await storedTask('Pinch out basil flowers')).toMatchObject({
        target: { kind: 'planting', plantingId: herbBasil.id, spaceName: 'Herb spiral' },
      });
      expect(await storedTask('Pinch out basil flowers')).not.toHaveProperty('due');
      await until(() => document.activeElement === add, 'focus back on Add a task');
    });

    it('opens the calendar on Enter in the due date without submitting the form', async () => {
      await open();
      await until(
        () => text(page().querySelector('.empty h2')) === 'No tasks or suggestions yet',
        'empty',
      );
      await click(button('Add a task', page()));
      await until(() => !!dialog(), 'dialog open');
      await typeTitle('Thin the carrots');

      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      field('Due date (optional)').querySelector('input')!.dispatchEvent(enter);
      await stable();

      expect(enter.defaultPrevented).toBe(true);
      await until(() => !!body().querySelector('mat-calendar'), 'calendar open');
      expect(dialog()).not.toBeNull();
      expect(await openTitles()).toEqual([]);
    });

    it('adds one task on a double submit', async () => {
      await open();
      await until(
        () => text(page().querySelector('.empty h2')) === 'No tasks or suggestions yet',
        'empty',
      );
      await click(button('Add a task', page()));
      await until(() => !!dialog(), 'dialog open');
      await typeTitle('Thin the carrots');

      const submit = dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      submit.click();
      submit.click();
      await until(() => dialog() === null, 'dialog closed');
      expect(await openTitles()).toEqual(['Thin the carrots']);
    });

    it('changes an overdue task and keeps its past date when unchanged', async () => {
      await task('Stake tomatoes', '2026-06-14', { kind: 'planting', plantingId: tomato.id });
      await open();
      await until(() => !!row('Stake tomatoes'), 'task shown');

      await click(row('Stake tomatoes')!.querySelector<HTMLElement>('.task__open')!);
      await until(() => text(dialog()?.querySelector('h2')) === 'Change task', 'dialog open');
      expect(field('Due date (optional)').querySelector('input')!.value).toBe('Sunday 14 June');
      expect(text(field('For (optional)').querySelector('mat-select-trigger'))).toBe(
        'Tomato · Sun Gold · Patio container',
      );
      await typeTitle('Stake the tomatoes');
      await click(button('Save', dialog()!));

      await until(() => dialog() === null, 'dialog closed');
      expect(await storedTask('Stake the tomatoes')).toMatchObject({
        due: '2026-06-14',
        target: { plantingId: tomato.id },
      });
    });

    it('deletes a task from the phone dialog at once with a plain message', async () => {
      await task('Fix the hose reel');
      await task('Weed the edges');
      await open();
      await until(() => !!row('Fix the hose reel'), 'task shown');

      await click(row('Fix the hose reel')!.querySelector<HTMLElement>('.task__open')!);
      await until(() => !!dialog(), 'dialog open');
      await click(button('Delete', dialog()!));

      await until(() => snackBar() === 'Task deleted.', 'message');
      expect(body().querySelector('mat-snack-bar-container button')).toBeNull();
      expect(await openTitles()).toEqual(['Weed the edges']);
      await until(() => !row('Fix the hose reel'), 'row gone');
      await until(() => document.activeElement === page().querySelector('h1'), 'focus on heading');
    });

    describe('on a desktop', () => {
      beforeEach(() => wide.set(true));

      const dueField = () =>
        harness!.fixture.debugElement.query(By.directive(DueDateField))
          .componentInstance as DueDateField;

      it('adds from the panel, refusing a past date, and keeps the panel ready', async () => {
        await open();
        await until(
          () => text(page().querySelector('.empty h2')) === 'No tasks or suggestions yet',
          'empty',
        );
        expect(text(panel()?.querySelector('h2'))).toBe('Add a task');
        expect(button('Cancel', panel()!)).toBeUndefined();

        await typeTitle('Thin the carrots');
        dueField().value.set('2026-06-15' as LocalDate);
        await click(button('Add', panel()!));
        await until(
          () =>
            text(field('Due date (optional)').querySelector('mat-error')) ===
            'Choose today or a later day.',
          'past date refused',
        );
        expect(await openTitles()).toEqual([]);

        dueField().value.set('2026-06-18' as LocalDate);
        await click(button('Add', panel()!));
        await until(() => !!row('Thin the carrots'), 'task added');
        expect(await storedTask('Thin the carrots')).toMatchObject({ due: '2026-06-18' });
        await until(
          () => document.activeElement === field('Task').querySelector('input'),
          'focus in a fresh form',
        );
        expect(field('Task').querySelector('input')!.value).toBe('');
      });

      it('shows a fresh Add a task form after switching garden', async () => {
        const allotment = await TestBed.inject(GardenService).createGarden({ name: 'Allotment' });
        await TestBed.inject(SpaceService).createSpace(allotment.id, { name: 'North bed' });
        await open();
        await until(
          () => text(page().querySelector('.empty h2')) === 'No tasks or suggestions yet',
          'empty',
        );
        await typeTitle('Weed');
        await click(field('For (optional)').querySelector<HTMLElement>('.mat-mdc-select-trigger')!);
        await click(all('mat-option').find((element) => text(element) === 'Whole space'));
        expect(text(field('For (optional)').querySelector('mat-select-trigger'))).toBe(
          'Patio container',
        );

        await harness!.navigateByUrl(`/tasks/${allotment.id}`);
        await until(
          () => text(page().querySelector('hortinis-garden-switcher .name')) === 'Allotment',
          'garden B shown',
        );
        await until(() => field('Task').querySelector('input')!.value === '', 'empty title');
        expect(text(field('For (optional)').querySelector('mat-select-trigger'))).toBe(
          'Nothing in particular',
        );

        await typeTitle('Weed');
        await click(button('Add', panel()!));
        await until(() => !!row('Weed'), 'task added');
        expect(
          (await TestBed.inject(TaskPersistence).listOpen(allotment.id)).map(({ title }) => title),
        ).toEqual(['Weed']);
        expect(await openTitles()).toEqual([]);
      });

      it('shows the due date and its calendar in the app language after a switch', async () => {
        await task('Stake tomatoes', '2026-06-14');
        await open();
        await until(() => !!row('Stake tomatoes'), 'task shown');
        await click(row('Stake tomatoes')!.querySelector<HTMLElement>('.task__open')!);
        const date = () => field(dueLabel()).querySelector('input')!.value;
        let dueLabel = () => 'Due date (optional)';
        await until(() => date() === 'Sunday 14 June', 'English date');

        TestBed.inject(AppLanguage).select('fr');
        dueLabel = () => 'Échéance (facultatif)';
        await until(() => date() === 'Dimanche 14 juin', 'French date');

        await click(field(dueLabel()).querySelector('input')!);
        await until(() => !!body().querySelector('mat-calendar'), 'calendar open');
        expect(text(body().querySelector('.mat-calendar-period-button'))).toBe('JUIN 2026');
      });

      it('changes a selected task in the panel and goes back to Add a task', async () => {
        await task('Stake tomatoes', '2026-06-14', { kind: 'planting', plantingId: tomato.id });
        await task('Weed the edges');
        await open();
        await until(() => !!row('Stake tomatoes'), 'task shown');
        const opener = () => row('Stake tomatoes')!.querySelector<HTMLElement>('.task__open')!;

        await click(opener());
        await until(() => text(panel()?.querySelector('h2')) === 'Change task', 'panel changes');
        expect(document.activeElement).toBe(panel()!.querySelector('h2'));
        expect(opener().getAttribute('aria-current')).toBe('true');
        expect(field('Task').querySelector('input')!.value).toBe('Stake tomatoes');

        await click(button('Cancel', panel()!));
        await until(() => text(panel()?.querySelector('h2')) === 'Add a task', 'back to Add');
        await until(() => document.activeElement === opener(), 'focus back on the task');

        await click(opener());
        await until(() => field('Task').querySelector('input')!.value === 'Stake tomatoes', 'form');
        await typeTitle('Stake the tomatoes');
        await click(button('Save', panel()!));

        await until(() => !!row('Stake the tomatoes'), 'task changed');
        expect(text(panel()!.querySelector('h2'))).toBe('Add a task');
        expect(await storedTask('Stake the tomatoes')).toMatchObject({ due: '2026-06-14' });
      });

      it('deletes the selected task from the panel', async () => {
        await task('Fix the hose reel');
        await open();
        await until(() => !!row('Fix the hose reel'), 'task shown');

        await click(row('Fix the hose reel')!.querySelector<HTMLElement>('.task__open')!);
        await until(() => !!button('Delete', panel()!), 'Change task');
        await click(button('Delete', panel()!));

        await until(() => snackBar() === 'Task deleted.', 'message');
        await until(() => text(panel()?.querySelector('h2')) === 'Add a task', 'back to Add');
        expect(await openTitles()).toEqual([]);
      });
    });

    it('shows an error with Try again when the spaces for the target cannot be read', async () => {
      const persistence = TestBed.inject(SpacePersistence);
      const listSpaces = persistence.listSpaces.bind(persistence);
      const spy = vi.spyOn(persistence, 'listSpaces').mockRejectedValue(new Error('Read failed.'));
      await task('Weed the edges');
      await open();

      await until(
        () => text(page().querySelector('.empty h2')) === 'Could not load the tasks.',
        'error',
      );
      spy.mockImplementation(listSpaces);
      await click(button('Try again', page()));
      await until(() => !!row('Weed the edges'), 'loaded');

      await click(button('Add a task', page()));
      await until(() => !!dialog(), 'dialog open');
      await click(field('For (optional)').querySelector<HTMLElement>('.mat-mdc-select-trigger')!);
      expect(all('mat-optgroup .mat-mdc-optgroup-label').map(text)).toEqual([
        'Patio container',
        'Herb spiral',
      ]);
    });

    it('shows loading, then an error with Try again', async () => {
      const persistence = TestBed.inject(TaskPersistence);
      const listOpen = persistence.listOpen.bind(persistence);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const spy = vi.spyOn(persistence, 'listOpen').mockImplementation(async () => {
        await held;
        throw new Error('Read failed.');
      });
      await open();

      await until(() => text(page().querySelector('.loading')) === 'Loading tasks…', 'loading');
      expect(button('Add a task', page())?.disabled).toBe(true);

      release();
      await until(
        () => text(page().querySelector('.empty h2')) === 'Could not load the tasks.',
        'error',
      );
      spy.mockImplementation(listOpen);
      await click(button('Try again', page()));
      await until(
        () => text(page().querySelector('.empty h2')) === 'No tasks or suggestions yet',
        'loaded',
      );
    });
  });

  describe('crop projects', () => {
    beforeEach(seed);

    async function project(
      name: string,
      window?: [string, string],
      wait = false,
    ): Promise<HortinisUuid> {
      const id = generateUuidV7();
      const result = await TestBed.inject(CropProjectService).create(garden.id, id, {
        spaceId: patio.id,
        crop: { source: 'own', name },
        start: 'sown',
        ...(window
          ? { window: { start: window[0] as LocalDate, end: window[1] as LocalDate } }
          : {}),
        wait,
      });
      if (!result.ok) throw new Error(result.failure);
      return id;
    }

    it('puts projects in Overdue, Today for their whole window, Coming up and No date', async () => {
      await project('Leek', ['2026-06-01', '2026-06-10']);
      await project('Garlic', ['2026-06-10', '2026-06-20']);
      await project('Broad bean', ['2026-06-12', '2026-06-30'], true);
      await project('Onion', ['2026-07-01', '2026-07-10']);
      await project('Shallot');
      await task('Water the seedlings', '2026-06-16', { kind: 'space', spaceId: patio.id });
      await open();

      await until(() => groups().length === 4, 'groups');
      expect(groups()).toEqual([
        {
          heading: 'Overdue 1',
          rows: ['Sow: Leek Patio container · 1–10 June Crop project Window ended Wed 10 Jun'],
        },
        {
          heading: 'Today 3',
          rows: [
            'Sow: Garlic Patio container · 10–20 June Crop project',
            'Sow: Broad bean Patio container · 12–30 June Crop project Waiting for: Basil and Tomato · Sun Gold',
            'Water the seedlings Patio container',
          ],
        },
        { heading: 'Coming up 1', rows: ['Sow: Onion Patio container · 1–10 July Crop project'] },
        { heading: 'No date 1', rows: ['Sow: Shallot Patio container · No date Crop project'] },
      ]);
      // A project row has the crop-project icon instead of a checkbox.
      expect(page().querySelector('[data-project] mat-checkbox')).toBeNull();
      expect(page().querySelector('[data-project] .project__icon')).not.toBeNull();
    });

    it('adds the amount and the repeat to a project row, in both languages', async () => {
      const id = await project('Radish', ['2026-07-01', '2026-07-10']);
      await database
        .table('cropProject')
        .update(id, { amount: 60, repeat: { index: 2, count: 4 } });
      await open();
      await until(() => groups().length === 1, 'groups');
      expect(groups()[0]!.rows).toEqual([
        'Sow: Radish Patio container · 1–10 July · 60 seeds · Sowing 2 of 4 Crop project',
      ]);
      TestBed.inject(AppLanguage).select('fr');
      await until(() => groups()[0]!.rows[0]!.includes('60 graines · Semis 2 sur 4'), 'French');
    });

    it('shows projects instead of the empty state', async () => {
      await project('Shallot');
      await open();

      await until(() => groups().length === 1, 'No date group');
      expect(page().querySelector('.empty')).toBeNull();
    });

    it('opens a project full screen on a phone', async () => {
      await project('Garlic', ['2026-06-10', '2026-06-20']);
      await open();
      await until(() => !!page().querySelector('[data-project] .task__open'), 'project row');

      await click(page().querySelector<HTMLElement>('[data-project] .task__open')!);
      await until(
        () => text(dialog()?.querySelector('.head__name')) === 'Garlic',
        'project screen',
      );
      expect(text(dialog()!.querySelector('h2'))).toBe('Crop project');
    });

    it('moves focus to the next row after deleting or recording from the project screen', async () => {
      const garlic = await project('Garlic', ['2026-06-10', '2026-06-20']);
      const leek = await project('Leek', ['2026-06-11', '2026-06-20']);
      await task('Water the seedlings', '2026-06-16', { kind: 'space', spaceId: patio.id });
      await open();
      await until(() => !!page().querySelector(`[data-project="${garlic}"] .task__open`), 'rows');
      const opener = (id: string) =>
        page().querySelector<HTMLElement>(`[data-project="${id}"] .task__open`)!;

      // Delete Garlic from its screen: focus goes to Leek's row.
      await click(opener(garlic));
      await until(() => text(dialog()?.querySelector('.head__name')) === 'Garlic', 'screen');
      await click(
        dialog()!.querySelector<HTMLElement>('button[aria-label="More for this crop project"]')!,
      );
      await click(
        all('.mat-mdc-menu-panel [mat-menu-item]').find((item) => text(item) === 'Delete'),
      );
      await until(() => document.activeElement === opener(leek), 'focus on Leek');

      // Record Leek from its screen and close it: focus goes to the task row.
      await click(opener(leek));
      await until(() => text(dialog()?.querySelector('.head__name')) === 'Leek', 'screen');
      await click(button('Record sowing', dialog()!));
      const sheet = () => all('mat-dialog-container')[1];
      await until(() => !!sheet() && !!button('Record sowing', sheet()), 'sheet');
      await click(button('Record sowing', sheet()));
      await until(() => !!dialog()?.querySelector('.recorded'), 'done');
      await click(dialog()!.querySelector<HTMLElement>('.sheet__head button')!);
      await until(
        () => document.activeElement === row('Water the seedlings')?.querySelector('.task__open'),
        'focus on the task',
      );
    });

    it('opens a project in the Plan page side panel on desktop', async () => {
      wide.set(true);
      await project('Garlic', ['2026-06-10', '2026-06-20']);
      await open();
      await until(() => !!page()?.querySelector('[data-project] .task__open'), 'project row');
      expect(text(page().querySelector('[data-project] .task__date'))).toBe('10–20 June');

      await click(page().querySelector<HTMLElement>('[data-project] .task__open')!);
      await until(
        () =>
          TestBed.inject(Router).url === `/plan/${garden.id}` &&
          text(body().querySelector('#project-panel-name')) === 'Garlic',
        'Plan page with the project',
      );
    });

    it('names projects in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await project('Garlic', ['2026-06-10', '2026-06-20']);
      await open();

      await until(() => groups().length === 1, 'group');
      expect(groups()[0]!.heading).toBe('Aujourd’hui 1');
      expect(groups()[0]!.rows[0]).toBe(
        'Semer : Garlic Patio container · 10–20 juin Projet de culture',
      );
    });
  });

  it('invites the gardener to create a first garden', async () => {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/tasks');

    await until(
      () => text(page()?.querySelector('.empty h2')) === 'Create your first garden',
      'no-garden state',
    );
    expect(text(page().querySelector('.empty p'))).toBe(
      'Tasks belong to a garden. Create one to start.',
    );
    expect(TestBed.inject(Router).url).toBe('/tasks');
  });

  describe('suggestions', () => {
    beforeEach(seed);

    const suggestionRows = () =>
      all('[data-suggestion]', page()).map((element) => text(element.querySelector('.task__open')));

    async function dry(planting: Planting, date = '2026-06-16'): Promise<string> {
      const result = await TestBed.inject(SuggestionService).recordCheck(
        garden.id,
        generateUuidV7(),
        { plantingId: planting.id, observation: 'dry', date: date as LocalDate },
      );
      if (!result.ok || !result.value) throw new Error('No suggestion.');
      return result.value;
    }

    const state = async (id: string) =>
      (await TestBed.inject(SuggestionPersistence).get(garden.id, id))?.state;

    it('lists open suggestions first, with their reason, and opens one', async () => {
      await dry(tomato, '2026-06-15');
      await dry(herbBasil);
      await task('Stake tomatoes', '2026-06-16');
      await open();

      await until(() => groups().length === 2, 'two groups');
      expect(groups().map(({ heading }) => heading)).toEqual(['Suggestions 2', 'Today 1']);
      expect(suggestionRows()).toEqual([
        'Water Basil Basil · Herb spiral Soil dry today',
        'Water Tomato Tomato · Sun Gold · Patio container Soil dry yesterday',
      ]);

      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(() => text(dialog()?.querySelector('h2')) === 'Water Basil', 'dialog');
    });

    it('turns a suggestion into a task that explains itself and records Watering', async () => {
      const id = await dry(herbBasil);
      await TestBed.inject(SuggestionService).accept(
        garden.id,
        id,
        generateUuidV7(),
        'Water Basil',
      );
      await open();

      await until(() => !!row('Water Basil'), 'task row');
      expect(text(row('Water Basil')?.querySelector('.from-suggestion'))).toBe(
        'From a suggestion · Mark done records Watering',
      );
      expect(suggestionRows()).toEqual([]);

      await click(row('Water Basil')!.querySelector<HTMLElement>('.task__open')!);
      const why = () => form().querySelector<HTMLElement>('mat-expansion-panel-header');
      await until(() => text(why()) === 'Why this task', 'why');
      await click(why()!);
      expect(text(form().querySelector('hortinis-why-task .note'))).toBe(
        'Saved with the task on 16 June.',
      );
      expect(text(form().querySelector('.ev--observation .ev__say'))).toBe(
        'Soil near the roots: Dry',
      );
      await click(button('Cancel', form()));

      const box = body().querySelector<HTMLInputElement>(
        'input[aria-label="Mark done: Water Basil. Records Watering."]',
      )!;
      await click(box);
      await until(() => snackBar() === 'Watering recorded: Basil Undo', 'message');
      const waterings = async () =>
        (await TestBed.inject(ActivityPersistence).history(garden.id)).filter(
          (entry) => entry.type === 'activity' && entry.activity.work.kind === 'watering',
        );
      expect(await waterings()).toHaveLength(1);
      expect((await state(id))?.kind).toBe('settled');

      await click(snackButton());
      await until(() => !!checkbox('Water Basil. Records Watering.'), 'reopened');
      expect(await waterings()).toHaveLength(0);
      expect(await openTitles()).toEqual(['Water Basil']);
    });

    it('keeps reminders and dismissed checks in a collapsed panel at the end', async () => {
      const reminded = await dry(tomato);
      await TestBed.inject(SuggestionService).remind(
        garden.id,
        reminded,
        '2026-06-18' as LocalDate,
      );
      const dismissed = await dry(herbBasil);
      await TestBed.inject(SuggestionService).dismiss(garden.id, dismissed);
      await open();

      await until(() => !!page().querySelector('hortinis-reminders'), 'panel');
      expect(text(page().querySelector('.empty h2'))).toBe('No tasks or suggestions yet');
      await click(page().querySelector<HTMLElement>('mat-expansion-panel-header')!);
      expect(
        all('hortinis-reminders .row', page()).map((element) =>
          text(element.querySelector('.row__text')),
        ),
      ).toEqual([
        'Water Tomato Tomato · Sun Gold · Patio container Comes back Thursday 18 June',
        'Watering suggestions Basil · Herb spiral Dismissed 16 June',
      ]);

      await click(button('Show now', page()));
      await until(() => suggestionRows().length === 1, 'shown');
      expect(snackBar()).toBe('“Water Tomato” is back under Suggestions.');
      expect(await state(reminded)).toEqual({ kind: 'open' });

      await click(button('Restore', page()));
      await until(() => !page().querySelector('hortinis-reminders'), 'restored');
      expect(snackBar()).toBe('Watering suggestions restored for Basil.');
    });

    it('changes a reminder date in a small dialog', async () => {
      const id = await dry(tomato);
      await TestBed.inject(SuggestionService).remind(garden.id, id, '2026-06-18' as LocalDate);
      await open();
      await until(() => !!page().querySelector('hortinis-reminders'), 'panel');
      await click(page().querySelector<HTMLElement>('mat-expansion-panel-header')!);

      await click(button('Change date', page()));
      await until(() => text(dialog()?.querySelector('h2')) === 'Change reminder date', 'dialog');
      await click(button('In a week', dialog()!));
      await click(button('Save', dialog()!));

      await until(() => !dialog(), 'closed');
      expect(await state(id)).toEqual({ kind: 'reminded', on: '2026-06-23' });
    });

    it('shows a suggestion in the desktop panel, and Escape returns to Add a task', async () => {
      wide.set(true);
      await dry(herbBasil);
      await open();
      await until(() => suggestionRows().length === 1, 'row');

      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(() => text(panel()?.querySelector('h2')) === 'Water Basil', 'panel');
      expect(panel()?.querySelector('h2')).toBe(document.activeElement);
      expect(button('Record watering', panel()!)).toBeDefined();

      panel()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await stable();
      await until(() => text(panel()?.querySelector('h2')) === 'Add a task', 'add');
    });

    it('moves focus to the panel heading after a response on a larger screen', async () => {
      wide.set(true);
      await dry(herbBasil);
      await open();
      await until(() => suggestionRows().length === 1, 'row');

      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(() => !!button('Add to tasks', panel()!), 'panel');
      await click(button('Add to tasks', panel()!));

      await until(() => text(panel()?.querySelector('h2')) === 'Add a task', 'add');
      await until(() => document.activeElement === panel()?.querySelector('h2'), 'focus');
      expect(document.activeElement).not.toBe(document.body);
    });

    it('returns the panel to Add a task when another tab answers the suggestion', async () => {
      wide.set(true);
      const id = await dry(herbBasil);
      await open();
      await until(() => suggestionRows().length === 1, 'row');
      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(() => text(panel()?.querySelector('h2')) === 'Water Basil', 'panel');

      await TestBed.inject(SuggestionService).dismiss(garden.id, id);
      // Reminders and dismissed now shows too, so name the side panel itself.
      await until(() => text(page().querySelector('aside.panel h2')) === 'Add a task', 'add');
    });

    it('shows a failed read in the desktop panel with Try again', async () => {
      wide.set(true);
      await dry(herbBasil);
      await open();
      await until(() => suggestionRows().length === 1, 'row');
      const persistence = TestBed.inject(SuggestionPersistence);
      const get = persistence.get.bind(persistence);
      const spy = vi.spyOn(persistence, 'get').mockRejectedValue(new Error('Read failed.'));

      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(
        () => text(panel()?.querySelector('[role="alert"]')) === 'Could not read this suggestion.',
        'error',
      );
      spy.mockImplementation(get);
      await click(button('Try again', panel()!));
      await until(() => text(panel()?.querySelector('h2')) === 'Water Basil', 'read again');
    });

    it('moves focus to the heading when another tab answers the open suggestion', async () => {
      const id = await dry(herbBasil);
      await open();
      await until(() => suggestionRows().length === 1, 'row');

      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(() => text(dialog()?.querySelector('h2')) === 'Water Basil', 'dialog');
      await TestBed.inject(SuggestionService).dismiss(garden.id, id);

      await until(() => !dialog(), 'closed');
      await until(
        () => document.activeElement === page().querySelector('h1'),
        'focus on the heading',
      );
    });

    it('keeps the suggestion panel while switching to another suggestion', async () => {
      wide.set(true);
      await dry(herbBasil);
      await dry(tomato);
      await open();
      await until(() => suggestionRows().length === 2, 'rows');
      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(() => !!page().querySelector('.panel--suggestion h2'), 'first');

      const headings: string[] = [];
      const observer = new MutationObserver(() =>
        headings.push(text(page().querySelector('aside.panel h2'))),
      );
      observer.observe(page(), { childList: true, subtree: true, characterData: true });
      const second = all('[data-suggestion] .task__open', page())[1]!;
      const secondTitle = text(second.querySelector('.task__title'));
      await click(second);
      await until(
        () => text(page().querySelector('.panel--suggestion h2')) === secondTitle,
        'second',
      );
      observer.disconnect();
      expect(headings).not.toContain('Add a task');
    });

    /** Makes the next `accept` wait for `release`, then run for real. */
    function holdAccept(): () => void {
      const service = TestBed.inject(SuggestionService);
      const accept = service.accept.bind(service);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      vi.spyOn(service, 'accept').mockImplementationOnce(async (...args) => {
        await held;
        return accept(...args);
      });
      return release;
    }

    it('keeps the answered suggestion in the panel while its answer is written', async () => {
      wide.set(true);
      await dry(herbBasil);
      await dry(tomato);
      await task('Stake tomatoes', '2026-06-16');
      await open();
      await until(() => suggestionRows().length === 2 && !!row('Stake tomatoes'), 'rows');
      const first = all('[data-suggestion] .task__open', page())[0]!;
      const firstTitle = text(first.querySelector('.task__title'));
      await click(first);
      await until(() => !!button('Add to tasks', panel()!), 'panel');

      const release = holdAccept();
      await click(button('Add to tasks', page().querySelector<HTMLElement>('aside.panel')!));
      // Another suggestion and a task cannot be opened while the answer is written.
      await click(all('[data-suggestion] .task__open', page())[1]);
      await click(row('Stake tomatoes')!.querySelector<HTMLElement>('.task__open')!);
      expect(text(page().querySelector('.panel--suggestion h2'))).toBe(firstTitle);

      release();
      await until(() => suggestionRows().length === 1, 'answered');
      await until(() => text(page().querySelector('aside.panel h2')) === 'Add a task', 'add');
      expect(await openTitles()).toHaveLength(2);
    });

    it('keeps a failed answer’s alert when another row is tapped meanwhile', async () => {
      wide.set(true);
      await dry(herbBasil);
      await dry(tomato);
      await open();
      await until(() => suggestionRows().length === 2, 'rows');
      const first = all('[data-suggestion] .task__open', page())[0]!;
      const firstTitle = text(first.querySelector('.task__title'));
      await click(first);
      await until(() => !!button('Add to tasks', panel()!), 'panel');

      let fail!: () => void;
      const held = new Promise<void>((resolve) => (fail = resolve));
      vi.spyOn(TestBed.inject(SuggestionService), 'accept').mockImplementationOnce(async () => {
        await held;
        throw new Error('Write failed.');
      });
      await click(button('Add to tasks', page().querySelector<HTMLElement>('aside.panel')!));
      await click(all('[data-suggestion] .task__open', page())[1]);
      fail();

      const aside = () => page().querySelector<HTMLElement>('aside.panel')!;
      await until(
        () =>
          text(aside().querySelector('[role="alert"]')) ===
          'Could not save your answer. Nothing was changed.',
        'alert',
      );
      expect(text(aside().querySelector('h2'))).toBe(firstTitle);
    });

    it('keeps a half-typed task when an answer elsewhere is undone', async () => {
      wide.set(true);
      const id = await dry(herbBasil);
      await open();
      await until(() => suggestionRows().length === 1, 'row');
      await click(all('[data-suggestion] .task__open', page())[0]);
      await until(
        () => text(page().querySelector('.panel--suggestion h2')) === 'Water Basil',
        'shown',
      );

      await TestBed.inject(SuggestionService).dismiss(garden.id, id);
      await until(() => text(page().querySelector('aside.panel h2')) === 'Add a task', 'add');
      // Reminders and dismissed shows too, so name the side panel's field itself.
      const title = () => page().querySelector<HTMLInputElement>('aside.panel input')!;
      title().value = 'Net the brassicas';
      title().dispatchEvent(new Event('input'));
      await stable();
      await TestBed.inject(SuggestionService).undoDismiss(garden.id, id);
      await until(() => suggestionRows().length === 1, 'reopened');

      expect(text(page().querySelector('aside.panel h2'))).toBe('Add a task');
      expect(title().value).toBe('Net the brassicas');
    });

    it('explains a task with the plant it was saved for after the planting changed', async () => {
      const id = await dry(tomato);
      await TestBed.inject(SuggestionService).accept(
        garden.id,
        id,
        generateUuidV7(),
        'Water Tomato',
      );
      const changed = await TestBed.inject(PlantingService).change(tomato.id, {
        spaceId: patio.id,
        crop: { source: 'own', name: 'Tomato' },
        variety: { source: 'own', name: 'Gardener’s Delight' },
        start: 'sown',
        date: '2026-05-12' as LocalDate,
      });
      if (!changed.ok) throw new Error(changed.failure);
      await open();

      await until(() => !!row('Water Tomato'), 'task row');
      await click(row('Water Tomato')!.querySelector<HTMLElement>('.task__open')!);
      const why = () => form().querySelector<HTMLElement>('mat-expansion-panel-header');
      await until(() => text(why()) === 'Why this task', 'why');
      await click(why()!);

      expect(all('hortinis-why-task .note--changed', form()).map(text)).toEqual([
        'The planting’s crop or variety has changed since. This is the guidance saved for Tomato · Sun Gold.',
      ]);
      expect(text(form().querySelector('.ev--observation .ev__meta'))).toBe(
        'Today, 16 June · Tomato · Sun Gold',
      );
    });

    describe('sowing checks', () => {
      const iconOf = (element: Element | null) =>
        element?.getAttribute('data-mat-icon-name') ?? null;

      beforeEach(async () => {
        await TestBed.inject(CatalogPreviewService).import(
          [...previewFixture({ gardenChecks: true })].map(([name, bytes]) => ({
            name,
            size: bytes.length,
            arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
          })),
          new AbortController().signal,
        );
        // Emergence due 5 January (broader crop); harvest due 1 May (variety, 120 days).
        const result = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
          spaceId: patio.id,
          crop: {
            source: 'catalog',
            subjectId: 'check_growing_type',
            release: '1.0.0',
            names: { en: 'Carrot', fr: 'Carotte' },
          },
          variety: {
            source: 'catalog',
            subjectId: 'check_cultivar',
            release: '1.0.0',
            names: { en: 'Touchon', fr: 'Touchon' },
          },
          start: 'sown',
          date: '2026-01-01' as LocalDate,
        });
        if (!result.ok) throw new Error(result.failure);
      });

      it('lists the checks due, oldest first, with their icon and reason', async () => {
        await open();

        await until(() => suggestionRows().length === 2, 'sowing rows');
        expect(suggestionRows()).toEqual([
          'Has Carrot come up? Carrot · Touchon · Patio container Sown 1 January · due since 5 January',
          'Is Carrot ready to harvest? Carrot · Touchon · Patio container Sown 1 January · due since 1 May',
        ]);
        expect(
          all('[data-suggestion] .suggestion__icon mat-icon', page()).map((icon) => iconOf(icon)),
        ).toEqual(['sown', 'harvest']);
      });

      it('records Came up from the phone dialog, with Undo', async () => {
        await open();
        await until(() => suggestionRows().length === 2, 'sowing rows');

        await click(all('[data-suggestion] .task__open', page())[0]);
        await until(() => text(dialog()?.querySelector('h2')) === 'Has Carrot come up?', 'dialog');
        expect(text(dialog()?.querySelector('.ev__due'))).toBe(
          'Due 5 January: sown 1 January + 4 days.',
        );
        await click(button('Came up', dialog()!));
        await until(() => text(dialog()?.querySelector('h2')) === 'Came up', 'step');
        expect(document.activeElement).toBe(dialog()?.querySelector('h2'));
        expect(text(dialog()?.querySelector('.next'))).toBe(
          'Next: “Is Carrot ready to harvest?” from 1 May.',
        );
        await click(button('Save', dialog()!));

        await until(() => snackBar() === 'Carrot came up today. Recorded. Undo', 'message');
        await until(() => suggestionRows().length === 1, 'answered');
        expect(document.activeElement).toBe(page().querySelector('h1'));
        await click(snackButton());
        await until(() => suggestionRows().length === 2, 'undone');
      });

      it('asks again after Not yet, with Undo', async () => {
        await open();
        await until(() => suggestionRows().length === 2, 'sowing rows');

        await click(all('[data-suggestion] .task__open', page())[0]);
        await until(() => !!button('Not yet', dialog() ?? body()), 'dialog');
        await click(button('Not yet', dialog()!));

        await until(() => snackBar() === 'Hortinis asks again on Friday 19 June. Undo', 'message');
        await until(() => suggestionRows().length === 1, 'reminded');
        await click(snackButton());
        await until(() => suggestionRows().length === 2, 'undone');
      });

      it('opens Log work with Harvest selected from Yes in the desktop panel', async () => {
        wide.set(true);
        await open();
        await until(() => suggestionRows().length === 2, 'sowing rows');

        await click(all('[data-suggestion] .task__open', page())[1]);
        await until(
          () => text(panel()?.querySelector('h2')) === 'Is Carrot ready to harvest?',
          'panel',
        );
        const yes = button('Yes, record harvest', panel()!);
        expect(iconOf(yes!.querySelector('mat-icon'))).toBe('harvest');
        await click(yes);

        await until(() => text(dialog()?.querySelector('h2')) === 'Log work', 'Log work');
        expect(text(dialog()?.querySelector('.summary'))).toContain(
          'Harvest · Carrot · Touchon · Patio container · Today',
        );
      });

      it('names the checks in French', async () => {
        TestBed.inject(AppLanguage).select('fr');
        await open();

        await until(() => suggestionRows().length === 2, 'sowing rows');
        expect(suggestionRows()[0]).toBe(
          'Carotte : levée visible ? Carotte · Touchon · Patio container Semis du 1 janvier · prévu depuis le 5 janvier',
        );
      });
    });

    describe('why this task notes', () => {
      const checkCrop = {
        source: 'catalog',
        subjectId: 'check_crop',
        release: '1.0.0',
        names: { en: 'Check crop' },
      } as const;

      function install(version: string): Promise<void> {
        return TestBed.inject(CatalogPreviewService).import(
          [...previewFixture({ version, gardenChecks: true })].map(([name, bytes]) => ({
            name,
            size: bytes.length,
            arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
          })),
          new AbortController().signal,
        );
      }

      /** Adds "Water …" to tasks for the planting, then gives it `crop`. */
      async function acceptThenChange(planting: Planting, crop: Planting['crop']): Promise<void> {
        const id = await dry(planting);
        await TestBed.inject(SuggestionService).accept(garden.id, id, generateUuidV7(), 'Water it');
        const changed = await TestBed.inject(PlantingService).change(planting.id, {
          spaceId: planting.spaceId,
          crop,
          start: 'sown',
          date: '2026-05-12' as LocalDate,
        });
        if (!changed.ok) throw new Error(changed.failure);
      }

      async function notes(): Promise<string[]> {
        await open();
        await until(() => !!row('Water it'), 'task row');
        await click(row('Water it')!.querySelector<HTMLElement>('.task__open')!);
        const why = () => form().querySelector<HTMLElement>('mat-expansion-panel-header');
        await until(() => text(why()) === 'Why this task', 'why');
        await click(why()!);
        await stable();
        return all('hortinis-why-task .note--changed', form()).map(text);
      }

      const plantingNote = (name: string) =>
        `The planting’s crop or variety has changed since. This is the guidance saved for ${name}.`;
      const catalogNote =
        'The installed catalog has changed since. This is the guidance as it was when you added the task.';

      beforeEach(() => install('1.0.0'));

      it('shows only the planting note after a catalog crop became an own name', async () => {
        const planting = await plant(patio, 'Placeholder');
        await TestBed.inject(PlantingService).change(planting.id, {
          spaceId: patio.id,
          crop: checkCrop,
          start: 'sown',
          date: '2026-05-12' as LocalDate,
        });
        await acceptThenChange(planting, { source: 'own', name: 'Beet' });

        expect(await notes()).toEqual([plantingNote('Check crop')]);
      });

      it('shows only the planting note after an own name became a catalog crop', async () => {
        await acceptThenChange(herbBasil, checkCrop);

        expect(await notes()).toEqual([plantingNote('Basil')]);
      });

      it('shows only the catalog note after a new release', async () => {
        const planting = await plant(patio, 'Placeholder');
        await TestBed.inject(PlantingService).change(planting.id, {
          spaceId: patio.id,
          crop: checkCrop,
          start: 'sown',
          date: '2026-05-12' as LocalDate,
        });
        const id = await dry(planting);
        await TestBed.inject(SuggestionService).accept(garden.id, id, generateUuidV7(), 'Water it');
        await install('2.0.0');

        expect(await notes()).toEqual([catalogNote]);
      });
    });

    describe('the forecast', () => {
      const line = () => page().querySelector<HTMLButtonElement>('hortinis-forecast-line button');
      const why = () => form().querySelector<HTMLElement>('mat-expansion-panel-header');

      function installCatalog(options: Parameters<typeof previewFixture>[0]): Promise<void> {
        return TestBed.inject(CatalogPreviewService).import(
          [...previewFixture(options)].map(([name, bytes]) => ({
            name,
            size: bytes.length,
            arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
          })),
          new AbortController().signal,
        );
      }

      /** Saves the garden's forecast for tomorrow, entered today. */
      async function enterForecast(low: number, high: number): Promise<Forecast> {
        const date = '2026-06-17' as LocalDate;
        const saved = await TestBed.inject(ForecastService).saveForecast(garden.id, {
          date,
          low,
          high,
        });
        if (!saved.ok) throw new Error(saved.failure);
        return {
          gardenId: garden.id,
          date,
          low,
          high,
          enteredOn: clock.today(),
          source: 'gardener',
        };
      }

      async function addPrecaution(
        forecast: Forecast,
        planting: Planting,
        warning: 'frost' | 'heat',
        title: string,
      ): Promise<void> {
        const added = await TestBed.inject(ForecastService).addPrecautionTask(
          forecast,
          planting.id,
          warning,
          generateUuidV7(),
          title,
        );
        if (!added.ok) throw new Error(added.failure);
      }

      async function openWhy(title: string): Promise<HTMLElement> {
        await open();
        await until(() => !!row(title), 'task row');
        await click(row(title)!.querySelector<HTMLElement>('.task__open')!);
        await until(() => text(why()) === 'Why this task', 'why');
        await click(why()!);
        return form().querySelector<HTMLElement>('hortinis-why-task')!;
      }

      it('shows the line above Suggestions and opens the form with no forecast', async () => {
        await open();

        await until(() => !!line(), 'line');
        expect(line()!.getAttribute('aria-label')).toBe(
          'No forecast. Enter forecast. Open the forecast',
        );
        await click(line()!);
        await until(() => text(dialog()?.querySelector('h2')) === 'Enter your forecast', 'form');
      });

      it('opens the forecast view once a forecast is entered', async () => {
        await enterForecast(-2, 13);
        await open();

        await until(
          () => text(line()?.querySelector('.line__first')) === 'Frost Wed 17 Jun',
          'line',
        );
        await click(line()!);
        await until(() => text(dialog()?.querySelector('h2')) === 'Forecast', 'view');
        expect(all('.row', dialog()!).length).toBe(3);
      });

      it('marks forecast tasks and explains a frost task from its saved copy', async () => {
        const forecast = await enterForecast(-2, 13);
        await addPrecaution(forecast, tomato, 'frost', 'Protect from frost: Tomato');
        await open();

        await until(() => !!row('Protect from frost: Tomato'), 'task row');
        const from = row('Protect from frost: Tomato')!.querySelector('.from-forecast');
        expect(text(from)).toBe('From the forecast');
        expect(from!.querySelector('mat-icon')!.getAttribute('data-mat-icon-name')).toBe(
          'snowflake',
        );

        const shown = await openWhy('Protect from frost: Tomato');
        expect(all('.note', shown).map(text)).toEqual([
          'Saved with the task on 16 June.',
          'Hortinis doesn’t know which plantings are under cover. Skip any that are protected.',
        ]);
        expect(
          ['.block__head', '.block__say', '.block__meta'].map((part) =>
            text(shown.querySelector(`.block--forecast ${part}`)),
          ),
        ).toEqual([
          'Your forecast',
          'Wednesday 17 June · Low −2 °C · High 13 °C',
          'Entered by you on Tue 16 Jun',
        ]);
        expect(all('.block', shown).map(text).slice(1)).toEqual([
          'Hortinis’s rule Frost alert when the low is 0 °C or below. The task is due the day before the forecast day, or today if that day has come.',
          '“Tomato” is your own crop name, so the catalog can’t say.',
        ]);
      });

      it('notes a replaced forecast and a changed catalog on a frost task', async () => {
        const forecast = await enterForecast(-2, 13);
        await addPrecaution(forecast, tomato, 'frost', 'Protect from frost: Tomato');
        await enterForecast(-1, 12);
        await installCatalog({ version: '1.0.0' });

        const shown = await openWhy('Protect from frost: Tomato');
        await until(() => all('.note--changed', shown).length === 2, 'notes');
        expect(all('.note--changed', shown).map(text)).toEqual([
          'You have entered a new forecast since. This is the forecast as it was when you added the task.',
          'The installed catalog has changed since. This is the guidance as it was when you added the task.',
        ]);
        expect(text(shown.querySelector('.block--forecast .block__say'))).toBe(
          'Wednesday 17 June · Low −2 °C · High 13 °C',
        );
      });

      it('shows the catalog evidence saved with a frost-sensitive task', async () => {
        await installCatalog({ gardenForecast: true });
        const added = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
          spaceId: patio.id,
          crop: {
            source: 'catalog',
            subjectId: 'frost_crop',
            release: '1.0.0',
            names: { en: 'Frost crop' },
          },
          start: 'planted',
          date: '2026-05-12' as LocalDate,
        });
        if (!added.ok) throw new Error(added.failure);
        const forecast = await enterForecast(-2, 13);
        await addPrecaution(forecast, added.value, 'frost', 'Protect from frost: Frost crop');

        const shown = await openWhy('Protect from frost: Frost crop');
        const evidence = shown.querySelector('hortinis-frost-evidence')!;
        expect(text(evidence.querySelector('.head'))).toBe('Frost sensitivity · Crop · Frost crop');
        expect(text(evidence.querySelector('.value'))).toBe('Frost-sensitive');
        expect(text(evidence.querySelector('.source'))).toContain('Catalog 1.0.0');
        expect(text(shown.querySelector('.note'))).toBe(
          'Saved with the task on 16 June, from catalog 1.0.0.',
        );
      });

      it('explains a heat task in the desktop panel, with no catalog evidence', async () => {
        wide.set(true);
        const forecast = await enterForecast(17, 33);
        await addPrecaution(forecast, herbBasil, 'heat', 'Check soil near the roots: Basil');

        const shown = await openWhy('Check soil near the roots: Basil');
        expect(text(row('Check soil near the roots: Basil')!.querySelector('.from-forecast'))).toBe(
          'From the forecast',
        );
        expect(all('.block', shown).map(text).slice(1)).toEqual([
          'Hortinis’s rule Heat alert when the high is 32 °C or above, for every planting. No catalog evidence is used. The task is due on the forecast day.',
          'The heat alert uses no catalog evidence: it rests on your forecast and Hortinis’s threshold.',
        ]);
        expect(shown.querySelector('hortinis-frost-evidence')).toBeNull();
      });
    });

    it('shows suggestions in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await dry(herbBasil);
      await open();

      await until(() => suggestionRows().length === 1, 'row');
      expect(groups().map(({ heading }) => heading)).toEqual(['Suggestions 1']);
      expect(suggestionRows()).toEqual(['Arroser : Basil Basil · Herb spiral Sol sec aujourd’hui']);
    });
  });
});
