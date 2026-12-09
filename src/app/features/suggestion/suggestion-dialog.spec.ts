import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { ActivityPersistence } from '../../persistence/features/activity-persistence';
import { SuggestionPersistence } from '../../persistence/features/suggestion-persistence';
import { TaskPersistence } from '../../persistence/features/task-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { type Garden } from '../garden';
import { GardenService } from '../garden/garden-service';
import { type Planting } from '../planting';
import { PlantingService } from '../planting/planting-service';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { SpaceService } from '../space/space-service';
import {
  SuggestionDialog,
  type SuggestionDialogData,
  type SuggestionDialogResult,
} from './suggestion-dialog';
import { SuggestionService } from './suggestion-service';

const today = '2026-06-16' as LocalDate;
const yesterday = '2026-06-15' as LocalDate;

describe('SuggestionDialog', () => {
  let database: HortinisDatabase;
  let garden: Garden;
  let basil: Planting;
  let closed: Promise<SuggestionDialogResult>;

  const body = () => document.body;
  const pane = () => body().querySelector<HTMLElement>('hortinis-suggestion-dialog')!;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (name: string) =>
    Array.from(pane().querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name || element.getAttribute('aria-label') === name,
    )!;
  const alert = () => text(pane().querySelector('[role="alert"]'));
  const snackBar = () =>
    text(body().querySelector('mat-snack-bar-container .mat-mdc-snack-bar-label'));
  const snackButton = () =>
    body().querySelector<HTMLButtonElement>('mat-snack-bar-container button')!;
  const isOpen = () => !!body().querySelector('hortinis-suggestion-dialog');

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await stable();
  }

  /** Records a Dry check on Basil and returns the suggestion it opened. */
  async function dry(date = today): Promise<string> {
    const result = await TestBed.inject(SuggestionService).recordCheck(
      garden.id,
      generateUuidV7(),
      { plantingId: basil.id, observation: 'dry', date },
    );
    if (!result.ok || !result.value) throw new Error('No suggestion.');
    return result.value;
  }

  async function open(suggestionId: string, changeDate = false): Promise<void> {
    const dialog = TestBed.inject(MatDialog).open<
      SuggestionDialog,
      SuggestionDialogData,
      SuggestionDialogResult
    >(
      SuggestionDialog,
      sheetDialogConfig(false, { gardenId: garden.id, suggestionId, changeDate }),
    );
    closed = firstValueFrom(dialog.afterClosed());
    await stable();
  }

  const state = async (id: string) =>
    (await TestBed.inject(SuggestionPersistence).get(garden.id, id))?.state;
  const openTasks = () => TestBed.inject(TaskPersistence).listOpen(garden.id);

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-suggestion-dialog-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 10)) },
        { provide: Device, useValue: { wide: () => false } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    TestBed.inject(AppLanguage).select('en');
    garden = await TestBed.inject(GardenService).createGarden({ name: 'Home' });
    const space = await TestBed.inject(SpaceService).createSpace(garden.id, { name: 'Patio' });
    if (!space.ok) throw new Error(space.failure);
    const planting = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
      spaceId: space.value.id,
      crop: { source: 'own', name: 'Basil' },
      start: 'sown',
      date: '2026-05-12' as LocalDate,
    });
    if (!planting.ok) throw new Error(planting.failure);
    basil = planting.value;
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    await stable();
    database.close();
    await database.delete();
  });

  it('adds the suggestion to today’s tasks once, and Undo reopens it', async () => {
    const id = await dry();
    await open(id);
    expect(text(pane().querySelector('h2'))).toBe('Water Basil');

    // Two taps before the write ends: the second does nothing.
    button('Add to tasks').click();
    button('Add to tasks').click();
    await stable();

    expect(await closed).toBe('accept');
    expect(await openTasks()).toMatchObject([
      { title: 'Water Basil', due: today, suggestionId: id },
    ]);
    expect(snackBar()).toBe('Added to today’s tasks: Water Basil Undo');

    await click(snackButton());
    expect(await openTasks()).toEqual([]);
    expect(await state(id)).toEqual({ kind: 'open' });
  });

  it('keeps the view after a failed write, and Add to tasks again writes once', async () => {
    const id = await dry();
    const service = TestBed.inject(SuggestionPersistence);
    const accept = service.accept.bind(service);
    const spy = vi.spyOn(service, 'accept').mockRejectedValueOnce(new Error('Quota exceeded.'));
    await open(id);

    await click(button('Add to tasks'));
    expect(alert()).toBe('Could not save your answer. Nothing was changed.');
    expect(button('Add to tasks').querySelector('mat-icon')?.getAttribute('svgIcon')).toBe(
      'hortinis:retry',
    );
    expect(isOpen()).toBe(true);

    spy.mockImplementation(accept);
    await click(button('Add to tasks'));
    expect(await closed).toBe('accept');
    expect(await openTasks()).toHaveLength(1);
  });

  it('records watering from the latest Dry day only, then settles the suggestion', async () => {
    await dry(yesterday);
    const id = await dry(today);
    await open(id);

    await click(button('Record watering'));
    expect(text(pane().querySelector('h2'))).toBe('Record watering');
    expect(pane().querySelector('h2')).toBe(document.activeElement);
    expect(text(pane().querySelector('mat-hint'))).toBe(
      'Today only: your observation is from today.',
    );
    expect(button('Yesterday').disabled).toBe(true);
    expect(text(pane().querySelector('.sheet__note'))).toBe(
      'This watering answers the suggestion “Water Basil”.',
    );

    const litres = pane().querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
    litres.value = '2';
    litres.dispatchEvent(new Event('input'));
    await stable();
    expect(text(pane().querySelector('.summary'))).toBe(
      'You are logging Watering · Basil · Patio · Today · 2 L',
    );
    await click(button('Save'));

    expect(await closed).toBe('record');
    expect(snackBar()).toBe('Watering recorded: Basil');
    const history = await TestBed.inject(ActivityPersistence).history(garden.id);
    expect(
      history.flatMap((entry) =>
        entry.type === 'activity' && entry.activity.work.kind === 'watering'
          ? [entry.activity]
          : [],
      ),
    ).toMatchObject([{ work: { kind: 'watering', litres: 2 }, date: today, suggestionId: id }]);
    expect((await state(id))?.kind).toBe('settled');
  });

  it('offers the days from the latest Dry check, and Back returns to the suggestion', async () => {
    const id = await dry(yesterday);
    await open(id);

    await click(button('Record watering'));
    expect(text(pane().querySelector('mat-hint'))).toBe(
      'From 15 June, the day of your latest observation, to today.',
    );
    expect(button('Yesterday').disabled).toBe(false);

    await click(button('Back to the suggestion'));
    expect(text(pane().querySelector('h2'))).toBe('Water Basil');
    expect(pane().querySelector('h2')).toBe(document.activeElement);
  });

  it('reminds in 3 days by default, or on a shortcut', async () => {
    const id = await dry();
    await open(id);

    await click(button('Remind me later'));
    expect(text(pane().querySelector('.question'))).toBe('When should “Water Basil” come back?');
    expect(button('In 3 days').getAttribute('aria-pressed')).toBe('true');
    await click(button('In a week'));
    await click(button('Set reminder'));

    expect(await closed).toBe('remind');
    expect(await state(id)).toEqual({ kind: 'reminded', on: '2026-06-23' });
    expect(snackBar()).toBe('Reminder set for Tuesday 23 June.');
  });

  it('stops the suggestions at once with Undo', async () => {
    const id = await dry();
    await open(id);

    await click(button('Doesn’t apply here'));
    expect(await closed).toBe('dismiss');
    expect(snackBar()).toBe('No more watering suggestions for Basil. Undo');
    expect(
      (await TestBed.inject(SuggestionPersistence).listGarden(garden.id)).dismissals,
    ).toHaveLength(1);

    await click(snackButton());
    expect(await state(id)).toEqual({ kind: 'open' });
  });

  it('changes a reminder’s date in the small dialog', async () => {
    const id = await dry();
    await TestBed.inject(SuggestionService).remind(garden.id, id, '2026-06-18' as LocalDate);
    await open(id, true);

    expect(text(pane().querySelector('h2'))).toBe('Change reminder date');
    expect(text(pane().querySelector('input'))).toBe('');
    await click(button('Tomorrow'));
    await click(button('Save'));

    expect(await closed).toBe('remind');
    expect(await state(id)).toEqual({ kind: 'reminded', on: '2026-06-17' });
  });

  it('closes the suggestion when its planting is removed meanwhile', async () => {
    const id = await dry();
    await open(id);

    await TestBed.inject(PlantingService).remove(basil.id);
    await stable();

    expect(alert()).toBe('This planting is no longer available, so the suggestion is closed.');
    expect(button('Record watering')).toBeUndefined();
    await click(button('Close'));
    expect(await closed).toBeUndefined();
  });

  it('keeps the picked reminder day when the live suggestion is read again', async () => {
    const id = await dry();
    await open(id);
    await click(button('Remind me later'));
    await click(button('In a week'));

    // Another Dry check counts in the same suggestion, so its live read emits again.
    await dry(yesterday);
    await stable();
    expect(button('In a week').getAttribute('aria-pressed')).toBe('true');
    await click(button('Set reminder'));

    expect(await closed).toBe('remind');
    expect(await state(id)).toEqual({ kind: 'reminded', on: '2026-06-23' });
  });

  it('shows a failed read with Try again and Close', async () => {
    const id = await dry();
    const persistence = TestBed.inject(SuggestionPersistence);
    const get = persistence.get.bind(persistence);
    const spy = vi.spyOn(persistence, 'get').mockRejectedValue(new Error('Read failed.'));
    await open(id);

    expect(alert()).toBe('Could not read this suggestion.');
    expect(button('Record watering')).toBeUndefined();
    spy.mockImplementation(get);
    await click(button('Try again'));
    expect(text(pane().querySelector('h2'))).toBe('Water Basil');
    expect(button('Record watering')).toBeDefined();
  });

  it('shows a refused reminder day on its field and moves focus there', async () => {
    const id = await dry();
    vi.spyOn(TestBed.inject(SuggestionService), 'remind').mockResolvedValueOnce({
      ok: false,
      failure: 'reminder-not-future',
    });
    await open(id);
    await click(button('Remind me later'));
    await click(button('Set reminder'));

    expect(text(pane().querySelector('mat-error'))).toBe('Choose a day after today.');
    expect(document.activeElement).toBe(pane().querySelector('mat-form-field input'));
    expect(isOpen()).toBe(true);
  });
});
