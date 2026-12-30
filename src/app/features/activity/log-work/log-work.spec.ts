import 'fake-indexeddb/auto';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../../localization/app-language';
import { ActivityPersistence } from '../../../persistence/features/activity-persistence';
import { PlantingPersistence } from '../../../persistence/features/planting-persistence';
import { HortinisDatabase } from '../../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../../utils/clock';
import { Device } from '../../../utils/device';
import { generateUuidV7 } from '../../../utils/uuid-v7';
import { type WorkTarget } from '../../activity';
import { type Garden } from '../../garden';
import { GardenService } from '../../garden/garden-service';
import { type Planting } from '../../planting';
import { sheetDialogConfig } from '../../planting/planting-form/sheet-dialog';
import { PlantingService } from '../../planting/planting-service';
import { type Space } from '../../space';
import { SpaceService } from '../../space/space-service';
import { SuggestionPersistence } from '../../../persistence/features/suggestion-persistence';
import { TaskPersistence } from '../../../persistence/features/task-persistence';
import { SuggestionService } from '../../suggestion/suggestion-service';
import { CatalogPreviewService } from '../../catalog-preview/catalog-preview-service';
import { previewFixture } from '../../../../../test/catalog-preview-fixture';
import { LogWork, type LogWorkData } from './log-work';

describe('LogWork', () => {
  let database: HortinisDatabase;
  let garden: Garden;
  let patio: Space;
  let herbs: Space;
  let basil: Planting;
  let tomato: Planting;
  let dialog: MatDialogRef<LogWork, boolean>;
  let closed: Promise<boolean | undefined>;

  const pane = () => document.querySelector<HTMLElement>('hortinis-log-work')!;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const title = () => text(pane().querySelector('h2'));
  const summary = () => text(pane().querySelector('.summary'));
  const alert = () => text(pane().querySelector('[role="alert"]'));
  const errors = () => Array.from(pane().querySelectorAll('mat-error, .error'), text);
  const submit = () => pane().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const button = (name: string) =>
    Array.from(pane().querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name || element.getAttribute('aria-label') === name,
    )!;
  const field = (label: string) =>
    Array.from(pane().querySelectorAll('mat-form-field')).find(
      (element) => text(element.querySelector('mat-label')) === label,
    );
  const control = (label: string) =>
    field(label)!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
  const forValue = () => text(field('For')?.querySelector('.mat-mdc-select-value'));

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function type(label: string, value: string): Promise<void> {
    const input = control(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  async function chooseActivity(name: string): Promise<void> {
    const chip = Array.from(pane().querySelectorAll('mat-chip-option')).find(
      (element) => text(element) === name,
    )!;
    chip.querySelector<HTMLElement>('.mdc-evolution-chip__action--primary')!.click();
    await stable();
  }

  async function openFor(): Promise<string[]> {
    field('For')!.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await stable();
    return Array.from(document.querySelectorAll('mat-option'), text);
  }

  async function chooseFor(name: string): Promise<void> {
    await openFor();
    Array.from(document.querySelectorAll<HTMLElement>('mat-option'))
      .find((option) => text(option) === name)!
      .click();
    await stable();
  }

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await stable();
  }

  async function space(name: string): Promise<Space> {
    const result = await TestBed.inject(SpaceService).createSpace(garden.id, { name });
    if (!result.ok) throw new Error(result.failure);
    return result.value;
  }

  async function plant(space: Space, name: string): Promise<Planting> {
    const result = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
      spaceId: space.id,
      crop: { source: 'own', name },
      start: 'sown',
      date: '2026-05-12' as Planting['date'],
    });
    if (!result.ok) throw new Error(result.failure);
    return result.value;
  }

  async function open(target: WorkTarget, space = patio): Promise<void> {
    dialog = TestBed.inject(MatDialog).open<LogWork, LogWorkData, boolean>(
      LogWork,
      sheetDialogConfig(false, { space, target }),
    );
    closed = firstValueFrom(dialog.afterClosed());
    await stable();
  }

  /** Logged work in the garden's history. */
  async function activities() {
    const history = await TestBed.inject(ActivityPersistence).history(garden.id);
    return history.flatMap((entry) => (entry.type === 'activity' ? [entry.activity] : []));
  }

  const plantings = () => TestBed.inject(PlantingPersistence).listBySpace(patio.id);

  beforeEach(async () => {
    database = new HortinisDatabase(`hortinis-log-work-${crypto.randomUUID()}`);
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
    patio = await space('Patio container');
    herbs = await space('Herb spiral');
    basil = await plant(patio, 'Basil');
    tomato = await plant(patio, 'Tomato');
    await plant(herbs, 'Basil');
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    await stable();
    database.close();
    await database.delete();
  });

  describe('sowing checks', () => {
    let carrot: Planting;
    const questions = () =>
      Array.from(pane().querySelectorAll('.check__question'), (element) => text(element));
    const chip = (name: string, group: string) =>
      Array.from(pane().querySelectorAll(`[aria-labelledby="${group}"] mat-chip-option`)).find(
        (element) => text(element) === name,
      )!;
    const choose = (name: string, group: string) =>
      click(chip(name, group).querySelector<HTMLElement>('.mdc-evolution-chip__action--primary')!);
    const selected = (name: string, group: string) =>
      chip(name, group).querySelector('[aria-selected="true"]') !== null;

    async function openCarrot(harvest = false): Promise<void> {
      dialog = TestBed.inject(MatDialog).open<LogWork, LogWorkData, boolean>(
        LogWork,
        sheetDialogConfig(false, {
          space: patio,
          target: { kind: 'planting', plantingId: carrot.id },
          ...(harvest ? { harvest } : {}),
        }),
      );
      closed = firstValueFrom(dialog.afterClosed());
      await stable();
      await stable();
    }

    beforeEach(async () => {
      const files = previewFixture({ gardenChecks: true });
      await TestBed.inject(CatalogPreviewService).import(
        [...files].map(([name, bytes]) => ({
          name,
          size: bytes.length,
          arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
        })),
        new AbortController().signal,
      );
      // Emergence due 5 January from the broader crop; harvest due 1 May from the variety.
      const result = await TestBed.inject(PlantingService).add(garden.id, generateUuidV7(), {
        spaceId: patio.id,
        crop: {
          source: 'catalog',
          subjectId: 'check_growing_type',
          release: '1.0.0',
          names: { en: 'Carrot' },
        },
        variety: {
          source: 'catalog',
          subjectId: 'check_cultivar',
          release: '1.0.0',
          names: { en: 'Touchon' },
        },
        start: 'sown',
        date: '2026-01-01' as Planting['date'],
      });
      if (!result.ok) throw new Error(result.failure);
      carrot = result.value;
    });

    it('asks the sowing checks due for the planting, with the day they were due', async () => {
      await openCarrot();

      expect(questions()).toEqual([
        'Soil near the roots',
        'Has Carrot come up? Due since 5 January',
        'Ready to harvest? Due since 1 May',
      ]);

      await chooseFor('Whole space');
      expect(text(pane().querySelector('.check-none'))).toBe(
        'Checks are about one planting. Choose one in For.',
      );
    });

    it('saves Came up alone as a history entry, and the check is no longer asked', async () => {
      await openCarrot();
      await choose('Came up', 'emergence-label');
      expect(summary()).toContain('Came up · Carrot · Touchon · Patio container · Today');

      await click(submit());
      await expect(closed).resolves.toBe(true);
      expect(await activities()).toMatchObject([
        { work: { kind: 'check', check: 'emergence', observation: 'came-up' }, date: '2026-06-16' },
      ]);
      await expect(
        TestBed.inject(SuggestionService).get(garden.id, `${garden.id}:${carrot.id}:emergence:1`),
      ).resolves.toMatchObject({ state: { kind: 'settled' } });
    });

    it('asks again after Not yet counted from today, even for an earlier day', async () => {
      await openCarrot();
      // Yesterday's work: Not yet still counts from today, the day the answer is given.
      await click(button('Yesterday'));
      await choose('Not yet', 'emergence-label');
      expect(text(pane().querySelector('.check__note'))).toBe('Asks again on Friday 19 June.');

      await choose('Not yet', 'harvest-label');
      expect(Array.from(pane().querySelectorAll('.check__note'), text)).toEqual([
        'Asks again on Friday 19 June.',
        'Asks again on Tuesday 23 June.',
      ]);
      await click(submit());
      await expect(closed).resolves.toBe(true);
      expect(await activities()).toEqual([]);
      const service = TestBed.inject(SuggestionService);
      await expect(
        service.get(garden.id, `${garden.id}:${carrot.id}:emergence:1`),
      ).resolves.toMatchObject({ state: { kind: 'reminded', on: '2026-06-19' } });
      await expect(
        service.get(garden.id, `${garden.id}:${carrot.id}:harvest:1`),
      ).resolves.toMatchObject({ state: { kind: 'reminded', on: '2026-06-23' } });
    });

    it('refuses a note that only Not yet would carry, and keeps it with a check', async () => {
      await openCarrot();
      await choose('Not yet', 'emergence-label');
      await type('Note (optional)', 'Rows still bare');
      await click(submit());

      expect(errors()).toContain(
        'Not yet adds no history entry to keep this note. Choose an activity or a check, or clear the note.',
      );
      expect(document.activeElement).toBe(control('Note (optional)'));
      expect(dialog.getState()).toBe(0);
      expect(await activities()).toEqual([]);

      await choose('Moist', 'soil-label');
      expect(errors()).toEqual([]);
      await click(submit());
      await expect(closed).resolves.toBe(true);
      expect(await activities()).toMatchObject([
        {
          work: { kind: 'check', check: 'watering', observation: 'moist' },
          note: 'Rows still bare',
        },
      ]);
    });

    it('selects Harvest with Yes, and Save ends the harvest check', async () => {
      await openCarrot();
      await choose('Yes', 'harvest-label');

      expect(selected('Harvest', 'activity-label')).toBe(true);
      expect(text(pane().querySelector('.check__note'))).toBe(
        'Harvest is selected above, so Save records it.',
      );

      await click(submit());
      await expect(closed).resolves.toBe(true);
      expect(await activities()).toMatchObject([{ work: { kind: 'harvest' } }]);
      await expect(
        TestBed.inject(SuggestionService).get(garden.id, `${garden.id}:${carrot.id}:harvest:1`),
      ).resolves.toMatchObject({ state: { kind: 'settled' } });
    });

    it('opens from Yes with Harvest selected and the question answered', async () => {
      await openCarrot(true);

      expect(selected('Yes', 'harvest-label')).toBe(true);
      expect(selected('Harvest', 'activity-label')).toBe(true);
      expect(summary()).toContain('Harvest · Carrot · Touchon · Patio container · Today');
    });

    it('asks the checks in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await openCarrot();

      expect(questions()).toEqual([
        'Sol près des racines',
        'Carrot : levée visible ? Prévu depuis le 5 janvier',
        'Récolte possible ? Prévu depuis le 1 mai',
      ]);
    });
  });

  it('opens on a planting with that planting chosen and offers only this space', async () => {
    await open({ kind: 'planting', plantingId: basil.id });

    expect(title()).toBe('Log work');
    expect(text(pane().querySelector('.sheet__context'))).toBe('In Patio container');
    expect(forValue()).toBe('Basil');
    expect(summary()).toBe('Choose an activity or answer a check to see what will be saved.');
    // The Basil of the herb spiral is never offered.
    expect(await openFor()).toEqual(['Whole space', 'Basil', 'Tomato', 'Add a planting…']);
  });

  it('opens on the space with Whole space chosen and logs weeding there', async () => {
    await open({ kind: 'space', spaceId: patio.id });
    expect(forValue()).toBe('Whole space');

    await chooseActivity('Weeding');
    expect(summary()).toBe('You are logging Weeding · Patio container · Today');
    expect(field('Water in litres (optional)')).toBeUndefined();
    await click(submit());

    expect(await closed).toBe(true);
    expect(await activities()).toMatchObject([
      {
        gardenId: garden.id,
        work: { kind: 'weeding' },
        target: { kind: 'space', spaceId: patio.id },
        date: '2026-06-16',
      },
    ]);
  });

  it('logs watering with litres typed with a French decimal comma', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await open({ kind: 'planting', plantingId: basil.id });

    await chooseActivity('Arrosage');
    await type('Eau en litres (facultatif)', '0,5');
    // Names the gardener typed are never translated.
    expect(summary()).toBe('Vous notez Arrosage · Basil · Patio container · Aujourd’hui · 0,5 L');
    await click(submit());

    expect(await closed).toBe(true);
    expect(await activities()).toMatchObject([
      {
        work: { kind: 'watering', litres: 0.5 },
        target: { kind: 'planting', plantingId: basil.id },
      },
    ]);
  });

  it('refuses litres that are not a number and an Other activity without a name', async () => {
    await open({ kind: 'planting', plantingId: tomato.id });
    await click(submit());
    expect(errors()).toEqual(['Choose an activity or answer a check.']);

    await chooseActivity('Watering');
    await type('Water in litres (optional)', 'two');
    await click(submit());
    expect(errors()).toEqual(['Enter a number, such as 0.5.']);

    await chooseActivity('Other');
    expect(field('Water in litres (optional)')).toBeUndefined();
    await click(submit());
    expect(errors()).toEqual(['Name the work you did.']);
    expect(await activities()).toEqual([]);

    await type('What did you do?', '  Mulching ');
    expect(summary()).toBe('You are logging Mulching · Tomato · Patio container · Today');
    await click(submit());
    expect(await activities()).toMatchObject([{ work: { kind: 'other', name: 'Mulching' } }]);
  });

  it('dates the work with the Today and Yesterday shortcuts and a note', async () => {
    await open({ kind: 'space', spaceId: patio.id });
    await chooseActivity('Harvest');
    expect(control('Date').value).toBe('Today, 16 June');

    await click(button('Yesterday'));
    expect(control('Date').value).toBe('Yesterday, 15 June');
    expect(button('Yesterday').getAttribute('aria-pressed')).toBe('true');
    expect(summary()).toBe('You are logging Harvest · Patio container · Yesterday');
    await click(button('Today'));
    expect(control('Date').value).toBe('Today, 16 June');
    await click(button('Yesterday'));
    await type('Note (optional)', ' First tomatoes ');
    await click(submit());

    expect(await activities()).toMatchObject([
      { work: { kind: 'harvest' }, date: '2026-06-15', note: 'First tomatoes' },
    ]);
  });

  it('offers no day after today in the calendar', async () => {
    await open({ kind: 'space', spaceId: patio.id });
    await click(pane().querySelector<HTMLElement>('mat-datepicker-toggle button')!);

    const day = (label: string) =>
      document.querySelector(`.mat-calendar-body-cell[aria-label="${label}"]`);
    expect(day('16 June 2026')?.getAttribute('aria-disabled')).toBeNull();
    expect(day('17 June 2026')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('adds a planting in a step and comes back with the work entry kept', async () => {
    await open({ kind: 'space', spaceId: patio.id });
    await chooseActivity('Watering');
    await type('Water in litres (optional)', '2');
    await click(button('Yesterday'));
    await type('Note (optional)', 'Before the heat');

    await chooseFor('Add a planting…');
    expect(title()).toBe('Add a planting');
    expect(text(pane().querySelector('.sheet__note'))).toBe(
      'Your work entry (Watering) is kept. You go back to it after this step.',
    );
    await click(submit());
    expect(errors()).toEqual(['Choose or type a crop.', 'Choose Sown or Planted.']);

    await type('Crop', 'Sweet pepper');
    await click(pane().querySelectorAll<HTMLElement>('mat-button-toggle button')[1]!);
    await type('Plants (optional)', '6');
    await click(submit());

    expect(title()).toBe('Log work');
    expect(forValue()).toBe('Sweet pepper');
    expect(text(field('For'))).toContain('New planting, added to this space.');
    expect(control('Water in litres (optional)').value).toBe('2');
    expect(control('Note (optional)').value).toBe('Before the heat');
    expect(summary()).toBe(
      'You are logging Watering · Sweet pepper · Patio container · Yesterday · 2 L',
    );
    await click(submit());

    const pepper = (await plantings()).find(
      ({ crop }) => crop.source === 'own' && crop.name === 'Sweet pepper',
    );
    expect(pepper).toMatchObject({
      spaceId: patio.id,
      start: 'planted',
      date: '2026-06-16',
      amount: 6,
    });
    expect(await activities()).toMatchObject([
      {
        work: { kind: 'watering', litres: 2 },
        target: { kind: 'planting', plantingId: pepper!.id },
        date: '2026-06-15',
      },
    ]);
  });

  it('leaves the step with Back, Cancel or Escape without changing the work entry', async () => {
    await open({ kind: 'planting', plantingId: basil.id });
    await chooseActivity('Feeding');
    const count = (await plantings()).length;

    for (const leave of [
      () => click(button('Back to Log work')),
      () => click(button('Cancel')),
      async () => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await stable();
      },
    ]) {
      await chooseFor('Add a planting…');
      await type('Crop', 'Leek');
      expect(title()).toBe('Add a planting');
      await leave();
      expect(title()).toBe('Log work');
      expect(forValue()).toBe('Basil');
      expect(summary()).toBe('You are logging Feeding · Basil · Patio container · Today');
    }
    expect(await plantings()).toHaveLength(count);

    // A second Escape closes the dialog without logging anything.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await closed).toBe(false);
    expect(await activities()).toEqual([]);
  });

  it('keeps a planting added in the step when the work entry is cancelled', async () => {
    await open({ kind: 'space', spaceId: patio.id });
    await chooseFor('Add a planting…');
    await type('Crop', 'Chard');
    await click(pane().querySelectorAll<HTMLElement>('mat-button-toggle button')[0]!);
    await click(submit());
    await click(button('Cancel'));

    expect(await closed).toBe(false);
    expect(await activities()).toEqual([]);
    expect((await plantings()).map(({ crop }) => crop)).toContainEqual({
      source: 'own',
      name: 'Chard',
    });
  });

  it('keeps every entry after a failed save, and Save again writes once', async () => {
    const persistence = TestBed.inject(ActivityPersistence);
    const log = vi.spyOn(persistence, 'log').mockRejectedValueOnce(new Error('Disk full.'));
    await open({ kind: 'planting', plantingId: basil.id });
    await chooseActivity('Watering');
    await type('Water in litres (optional)', '1.5');
    await click(submit());

    expect(alert()).toBe('Could not save this work. Your entries are kept.');
    expect(document.activeElement).toBe(pane().querySelector('[role="alert"]'));
    expect(text(submit())).toBe('Save again');
    expect(control('Water in litres (optional)').value).toBe('1.5');
    expect(await activities()).toEqual([]);

    await click(submit());
    expect(await closed).toBe(true);
    expect(log).toHaveBeenCalledTimes(2);
    expect(await activities()).toMatchObject([{ work: { kind: 'watering', litres: 1.5 } }]);
  });

  it('writes once when Save is tapped twice', async () => {
    await open({ kind: 'planting', plantingId: basil.id });
    await chooseActivity('Weeding');
    submit().click();
    submit().click();
    await stable();

    expect(await closed).toBe(true);
    expect(await activities()).toHaveLength(1);
  });

  it('shows a dialog error when the garden is no longer available', async () => {
    await open({ kind: 'planting', plantingId: basil.id });
    await chooseActivity('Weeding');
    await TestBed.inject(GardenService).deleteGarden(garden.id);
    await click(submit());

    expect(alert()).toBe('This garden is no longer available.');
    expect(pane().querySelector('button[type="submit"]')).toBeNull();
    await click(button('Close'));
    expect(await closed).toBe(false);
    expect(await activities()).toEqual([]);
  });

  describe('checks', () => {
    const labels = () =>
      Array.from(pane().querySelectorAll('mat-form-field mat-label, .group-label'), text);
    const snackBar = () =>
      text(document.querySelector('mat-snack-bar-container .mat-mdc-snack-bar-label'));

    async function dryBasil(): Promise<string> {
      const result = await TestBed.inject(SuggestionService).recordCheck(
        garden.id,
        generateUuidV7(),
        { plantingId: basil.id, observation: 'dry', date: '2026-06-16' as Planting['date'] },
      );
      if (!result.ok || !result.value) throw new Error('No suggestion.');
      return result.value;
    }

    const state = async (id: string) =>
      (await TestBed.inject(SuggestionPersistence).get(garden.id, id))?.state;

    it('puts For first, then Activity, then Check', async () => {
      await open({ kind: 'planting', plantingId: basil.id });

      expect(labels()).toEqual(['For', 'Activity', 'Check', 'Date', 'Note (optional)']);
      expect(text(pane().querySelector('.check__question'))).toBe('Soil near the roots');
    });

    it('asks for a planting for a check, and an activity or a check before Save', async () => {
      await open({ kind: 'space', spaceId: patio.id });

      expect(text(pane().querySelector('.check-none'))).toBe(
        'Checks are about one planting. Choose one in For.',
      );
      await click(submit());
      expect(errors()).toEqual(['Choose an activity or answer a check.']);

      await chooseFor('Basil');
      await chooseActivity('Moist');
      expect(errors()).toEqual([]);
      expect(summary()).toBe(
        'You are logging Soil near the roots: Moist · Basil · Patio container · Today',
      );
      await click(submit());

      expect(await closed).toBe(true);
      expect(await activities()).toMatchObject([
        { work: { kind: 'check', observation: 'moist' }, target: { plantingId: basil.id } },
      ]);
    });

    it('continues with the suggestion after a Dry check, and closes it for later', async () => {
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Dry');
      await click(submit());

      expect(title()).toBe('Water Basil');
      expect(text(pane().querySelector('.saved'))).toBe('Saved: soil near the roots dry, today.');
      expect(pane().querySelector('h2')).toBe(document.activeElement);

      await click(button('Close (decide later)'));
      expect(await closed).toBe(true);
      const { suggestions } = await TestBed.inject(SuggestionPersistence).listGarden(garden.id);
      expect(suggestions).toMatchObject([{ plantingId: basil.id, state: { kind: 'open' } }]);
    });

    it('saves a Dry check with watering in one save, and suggests nothing', async () => {
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Watering');
      await chooseActivity('Dry');

      expect(text(pane().querySelector('.check__note'))).toBe(
        'Watering is selected, so no watering suggestion follows.',
      );
      expect(summary()).toBe(
        'You are logging Watering · Basil · Patio container · Today Soil near the roots: Dry · Basil · Patio container · Today',
      );
      await click(submit());

      expect(await closed).toBe(true);
      expect((await activities()).map(({ work }) => work.kind).sort()).toEqual([
        'check',
        'watering',
      ]);
    });

    it('warns that Moist closes the open suggestion, and confirms it after Save', async () => {
      const id = await dryBasil();
      await open({ kind: 'planting', plantingId: basil.id });

      expect(text(pane().querySelector('.banner'))).toBe('Suggestion: Water Basil Show');
      await chooseActivity('Moist');
      expect(text(pane().querySelector('.check__note'))).toBe(
        'Closes the open suggestion “Water Basil”.',
      );
      await click(submit());

      expect(await closed).toBe(true);
      expect(snackBar()).toBe('Saved. “Water Basil” is no longer suggested.');
      expect(await state(id)).toEqual({ kind: 'closed' });
    });

    it('shows the open suggestion from the banner, and Back keeps the work entry', async () => {
      await dryBasil();
      await open({ kind: 'planting', plantingId: tomato.id });
      expect(pane().querySelector('.banner')).toBeNull();
      await chooseFor('Basil');
      await chooseActivity('Weeding');

      await click(button('Show'));
      expect(title()).toBe('Water Basil');
      expect(pane().querySelector('.saved')).toBeNull();

      await click(button('Back to Log work'));
      expect(title()).toBe('Log work');
      expect(forValue()).toBe('Basil');
      expect(summary()).toBe('You are logging Weeding · Basil · Patio container · Today');
    });

    it('comes back to the work entry after answering a suggestion opened from the banner', async () => {
      await dryBasil();
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Weeding');
      await type('Note (optional)', 'Under the netting');

      await click(button('Show'));
      await click(button('Add to tasks'));

      expect(title()).toBe('Log work');
      expect(summary()).toBe('You are logging Weeding · Basil · Patio container · Today');
      expect(control('Note (optional)').value).toBe('Under the netting');
      // The banner leaves once the live suggestions have been read again.
      await vi.waitFor(() => expect(pane().querySelector('.banner')).toBeNull());
      expect(await TestBed.inject(TaskPersistence).listOpen(garden.id)).toMatchObject([
        { title: 'Water Basil' },
      ]);
      await click(submit());
      expect(await closed).toBe(true);
    });

    it('closes after a Dry check that joins a suggestion already added to tasks', async () => {
      const id = await dryBasil();
      await TestBed.inject(SuggestionService).accept(
        garden.id,
        id,
        generateUuidV7(),
        'Water Basil',
      );
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Dry');
      await click(submit());

      expect(await closed).toBe(true);
      expect(document.querySelector('hortinis-suggestion-view')).toBeNull();
      expect((await state(id))?.kind).toBe('accepted');
    });

    it('says the watering answers the suggestion when Moist comes with Watering', async () => {
      const id = await dryBasil();
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Watering');
      await chooseActivity('Moist');

      expect(text(pane().querySelector('.check__note'))).toBe(
        'This watering answers the suggestion “Water Basil”.',
      );
      await click(submit());
      expect(await closed).toBe(true);
      expect((await state(id))?.kind).toBe('settled');
    });

    it('shows a failed read of the suggestion with Try again', async () => {
      await dryBasil();
      const persistence = TestBed.inject(SuggestionPersistence);
      const get = persistence.get.bind(persistence);
      await open({ kind: 'planting', plantingId: basil.id });
      const spy = vi.spyOn(persistence, 'get').mockRejectedValue(new Error('Read failed.'));

      await click(button('Show'));
      expect(alert()).toBe('Could not read this suggestion.');
      spy.mockImplementation(get);
      await click(button('Try again'));
      expect(title()).toBe('Water Basil');
    });

    it('continues to the suggestion when its read after a saved Dry check fails', async () => {
      const service = TestBed.inject(SuggestionService);
      vi.spyOn(service, 'get').mockRejectedValueOnce(new Error('Read failed.'));
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Dry');
      await click(submit());

      expect(alert()).not.toBe('Could not save this work. Your entries are kept.');
      expect(title()).toBe('Water Basil');
      expect(await activities()).toMatchObject([{ work: { kind: 'check', observation: 'dry' } }]);
    });

    it('confirms what Moist closed from the save, even before the suggestions are read', async () => {
      await dryBasil();
      // The garden's suggestions cannot be read here, so no note can guess before Save.
      vi.spyOn(TestBed.inject(SuggestionPersistence), 'listGarden').mockRejectedValue(
        new Error('Read failed.'),
      );
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Moist');
      expect(pane().querySelector('.check__note')).toBeNull();
      await click(submit());

      expect(await closed).toBe(true);
      expect(snackBar()).toBe('Saved. “Water Basil” is no longer suggested.');
    });

    it('says nothing after Moist when there was no suggestion to close', async () => {
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Moist');
      await click(submit());

      expect(await closed).toBe(true);
      expect(snackBar()).toBe('');
    });

    it('says Dry with Watering suggests nothing only from the open suggestion’s day', async () => {
      await dryBasil();
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Watering');
      await chooseActivity('Dry');
      expect(text(pane().querySelector('.check__note'))).toBe(
        'Watering is selected, so no watering suggestion follows.',
      );

      // A watering dated before the latest Dry check settles nothing.
      await click(button('Yesterday'));
      expect(pane().querySelector('.check__note')).toBeNull();
    });

    it('reports logged work after Record watering from the banner', async () => {
      await dryBasil();
      await open({ kind: 'planting', plantingId: basil.id });
      await click(button('Show'));
      await click(button('Record watering'));
      await click(button('Save'));
      expect(title()).toBe('Log work');

      await click(button('Cancel'));
      expect(await closed).toBe(true);
    });

    it('moves focus to the alert when a check save fails unexpectedly', async () => {
      vi.spyOn(TestBed.inject(SuggestionService), 'recordCheck').mockResolvedValueOnce({
        ok: false,
        failure: 'suggestion-unavailable',
      });
      await open({ kind: 'planting', plantingId: basil.id });
      await chooseActivity('Dry');
      await click(submit());

      expect(alert()).toBe('Could not save this work. Your entries are kept.');
      expect(document.activeElement).toBe(pane().querySelector('[role="alert"]'));
    });
  });
});
