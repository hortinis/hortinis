import 'fake-indexeddb/auto';
import { Location } from '@angular/common';
import { ApplicationRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { type FixtureOptions, previewFixture } from '../../../../test/catalog-preview-fixture';
import { AppLanguage } from '../../localization/app-language';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { GardenService } from '../garden/garden-service';
import { type PlantName } from '../planting';
import { type SeasonDraft, type SeasonRow } from '../season-draft';
import { SpaceService } from '../space/space-service';
import { Season } from './season';
import { SeasonFollowUp } from './season-follow-up';
import { type SeasonSaving } from './season-saving';
import { SeasonService } from './season-service';

const day = (value: string) => value as LocalDate;
const dates = { start: day('2027-03-15'), end: day('2027-03-28') };
const catalogNames: Record<string, PlantName> = Object.fromEntries(
  [
    ['season_crop', 'Season crop', 'Culture de saison'],
    ['twin_crop', 'Twin crop', 'Culture à deux rendements'],
    ['chamber_crop', 'Chamber crop', 'Culture en chambre'],
    ['silent_season_crop', 'Silent season crop', 'Culture sans données'],
    ['gone_crop', 'Gone crop', 'Culture disparue'],
  ].map(([subjectId, en, fr]) => [
    subjectId,
    { source: 'catalog', subjectId, release: '1.0.0', names: { en, fr } } as PlantName,
  ]),
);

describe('Season', () => {
  let database: HortinisDatabase;
  let fixture: ComponentFixture<Season>;
  let gardenId: HortinisUuid;
  let bed: HortinisUuid;
  const wide = signal(false);

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/⁠/g, '').replace(/\s+/g, ' ').trim() ?? '';
  const page = () => fixture.nativeElement as HTMLElement;
  const query = <T extends Element = HTMLElement>(selector: string, root: ParentNode = page()) =>
    root.querySelector<T>(selector);
  const all = (selector: string, root: ParentNode = page()) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector));
  const button = (name: string, root: ParentNode = page()) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name || element.getAttribute('aria-label') === name,
    );
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container');
  const snack = () =>
    text(Array.from(document.body.querySelectorAll('mat-snack-bar-container')).at(-1));
  const service = () => TestBed.inject(SeasonService);
  const draft = async () =>
    (await database.table('seasonDraft').get(gardenId)) as SeasonDraft | undefined;
  const projects = () => database.table('cropProject').toArray();
  const active = () => document.activeElement;
  /** Compares elements without printing the page when they differ. */
  const expectActive = (element: Element | null | undefined) => {
    const name = (item: Element | null | undefined) => item?.outerHTML.slice(0, 200);
    expect([element === active(), name(active())]).toEqual([true, name(element)]);
  };
  const url = () => TestBed.inject(Router).url;

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function until(condition: () => boolean | Promise<boolean>): Promise<void> {
    for (let index = 0; index < 60 && !(await condition()); index++) {
      await stable();
    }
    expect(await condition()).toBe(true);
    await stable();
  }

  const row = (name: string, fields: Partial<SeasonRow> = {}): SeasonRow => ({
    id: generateUuidV7(),
    crop: catalogNames[name] ?? { source: 'own', name },
    start: 'sown',
    ...fields,
  });
  const ready = (name: string, fields: Partial<SeasonRow> = {}) =>
    row(name, { spaceId: bed, dates, ...fields });

  /** Stores the rows, then opens the page. */
  async function render(...rows: SeasonRow[]): Promise<void> {
    for (const item of rows) {
      expect(await service().addRow(gardenId, item)).toEqual({ ok: true });
    }
    fixture = TestBed.createComponent(Season);
    fixture.componentRef.setInput('gardenId', gardenId);
    await stable();
  }

  async function type(input: Element | null | undefined, value: string): Promise<void> {
    const field = input as HTMLInputElement;
    field.dispatchEvent(new FocusEvent('focusin'));
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await stable();
  }

  async function click(element: HTMLElement | null | undefined): Promise<void> {
    element!.click();
    await stable();
  }

  async function press(target: Element, key: string): Promise<void> {
    const keyCode = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 }[key];
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }),
    );
    await stable();
  }

  async function toggle(name: string): Promise<void> {
    await click(
      all('mat-button-toggle button').find((element) => text(element) === name) as HTMLElement,
    );
  }

  async function install(options: FixtureOptions = { gardenSeason: true }): Promise<void> {
    await TestBed.inject(CatalogPreviewService).import(
      [...previewFixture(options)].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
  }

  /** Opens a date field's calendar and picks a day of the month it shows. */
  async function pickDay(field: 'start' | 'end', wanted: number): Promise<void> {
    await click(query(`.window-${field} input`));
    const cells = Array.from(
      document.body.querySelectorAll<HTMLElement>('.mat-calendar-body-cell'),
    );
    await click(cells.find((element) => text(element) === String(wanted)));
  }

  /** The browser's `CloseWatcher`: `back` closes the newest one, as the phone's Back does. */
  function stubBack() {
    const watchers: { close: () => void; destroyed: boolean }[] = [];
    vi.stubGlobal(
      'CloseWatcher',
      class extends EventTarget {
        readonly entry = {
          close: () => {
            this.entry.destroyed = true;
            this.dispatchEvent(new Event('close'));
          },
          destroyed: false,
        };
        constructor() {
          super();
          watchers.push(this.entry);
        }
        destroy(): void {
          this.entry.destroyed = true;
        }
      },
    );
    const live = () => watchers.filter(({ destroyed }) => !destroyed);
    const back = async () => {
      live().at(-1)!.close();
      await stable();
    };
    return { live, back };
  }

  const amount = () => query<HTMLInputElement>('[data-field="amount"] input')!;
  const lines = () => all('.line', query('hortinis-season-amount')!).map(text);
  const saved = async (index = 0) => (await draft())?.rows[index];

  beforeEach(async () => {
    wide.set(false);
    database = new HortinisDatabase(`hortinis-season-page-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2027, 0, 19, 9)) },
        { provide: Device, useValue: { wide } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([
          { path: 'plan', children: [] },
          { path: 'plan/:gardenId', children: [] },
          { path: 'plan/:gardenId/season', children: [] },
        ]),
      ],
    });
    gardenId = (await TestBed.inject(GardenService).createGarden({ name: 'Home' })).id;
    await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
    const spaces = TestBed.inject(SpaceService);
    const created = await spaces.createSpace(gardenId, { name: 'East bed' });
    if (!created.ok) throw new Error(created.failure);
    bed = created.value.id;
    await spaces.placeSpace(gardenId, bed, { x: 0, y: 0, width: 2, length: 7 });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(MatSnackBar).dismiss();
    TestBed.inject(AppLanguage).select('en');
    fixture?.destroy();
    await new Promise((resolve) => setTimeout(resolve, 10));
    database.close();
    await database.delete();
  });

  describe('the phone list', () => {
    it('starts empty and stores nothing until a crop has a name', async () => {
      await render();
      expect(text(query('.empty h2'))).toBe('What do you want to grow?');
      expectActive(query('h1'));
      expect(button('Review')).toBeUndefined();

      await click(button('Add a crop'));
      expect(text(query('h1'))).toBe('New crop');
      expectActive(query('[data-field="crop"] input'));
      await toggle('Plant');
      expect(await draft()).toBeUndefined();

      await type(query('[data-field="crop"] input'), 'Purple bean');
      await until(async () => !!(await saved()));
      expect(await saved()).toMatchObject({
        crop: { source: 'own', name: 'Purple bean' },
        start: 'planted',
      });

      await click(button('Add another'));
      expect(text(query('h1'))).toBe('New crop');
      expectActive(query('[data-field="crop"] input'));
      await click(button('Done'));
      expect(all('.row')).toHaveLength(1);
      expect((await draft())?.rows).toHaveLength(1);
    });

    it('shows each crop with its entry, estimate, repeats and what it needs', async () => {
      await install();
      await render(
        ready('season_crop', { entry: { kind: 'harvest', kilograms: 10 } }),
        ready('season_crop', {
          entry: { kind: 'area', squareMetres: 2 },
          repeat: { count: 4, weeksApart: 3 },
        }),
        row('Bean', { start: 'planted', entry: { kind: 'count', amount: 2 } }),
      );
      await until(() => all('.summary__estimate').length === 2 && all('.tag').length === 3);

      expect(all('.row .text').map(text)).toEqual([
        'Season crop Yours to plan Sow · 15–28 March · East bed 10 kg wanted about 1.3–2 m²',
        'Season crop Yours to plan Sow · 15–28 March · East bed 4 sowings, 3 weeks apart 2 m² about 133 plants',
        'Bean own name Plant 2 plants Still needed: space, dates',
      ]);
      expect(text(query('.saved'))).toBe('Saved on this device');
    });

    it('waits for Sow or Plant without choosing one', async () => {
      await install();
      const undecided = ready('season_crop', { entry: { kind: 'count', amount: 60 } });
      delete undecided.start;
      await render(undecided);
      await until(() => !!query('.tag'));
      expect(text(query('.row .text'))).toBe(
        'Season crop Yours to plan 15–28 March · East bed 60 seeds or plants Still needed: Sow or Plant',
      );

      await click(button('Review'));
      await click(query(`[data-finish="${undecided.id}"]`));
      expectActive(query('[data-field="start"] button'));
      expect(all('[data-field="start"] [aria-checked="true"]')).toEqual([]);
      expect(await saved()).toEqual(undecided);

      await toggle('Plant');
      await until(async () => (await saved())?.start === 'planted');
      expect(await saved()).toEqual({ ...undecided, start: 'planted' });
    });

    it('waits for Sow or Plant in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      const undecided = ready('Haricot', { entry: { kind: 'count', amount: 1 } });
      delete undecided.start;
      await render(undecided);
      expect(text(query('.row .summary'))).toBe('1 graine ou plant');
      expect(text(query('.needs'))).toBe('Il manque : Semer ou Planter');
    });

    it('shows a missing Sow or Plant in the table', async () => {
      wide.set(true);
      const undecided = ready('Bean');
      delete undecided.start;
      await render(undecided);
      expect(text(query('tbody .missing'))).toBe('Sow or Plant');

      await click(query('tbody .missing'));
      expectActive(query('[data-field="start"] button'));
    });

    it.each([
      ['a default spacing for both methods', 'season_crop', 'Choose Sow or Plant first'],
      ['only a default spacing', 'planning_bean', 'Choose Sow or Plant first'],
      ['one default spacing and others', 'planning_tomato', 'Not chosen · 1 in the catalog'],
    ])('says what to do without Sow or Plant for %s', async (_, subjectId, wanted) => {
      await install({ gardenSeason: true, gardenPlanning: true });
      const undecided = ready('Crop', {
        crop: { source: 'catalog', subjectId, release: '1.0.0', names: { en: subjectId } },
        entry: { kind: 'count', amount: 60 },
      });
      delete undecided.start;
      await render(undecided);
      await click(query('.row .open'));
      await until(() => text(query('.spacing__text')) === `Spacing ${wanted}`);
      expect(lines()[1]).toContain(
        subjectId === 'planning_tomato' ? 'Choose a spacing to estimate this' : wanted,
      );
    });

    it('gives the reasons back once a letter typed in the variety is deleted', async () => {
      await install();
      const filled = ready('season_crop', { filled: { start: { factId: 'spacing' } } });
      await render(filled);
      await click(query('.row .open'));
      const variety = () => all('[data-field="crop"] input')[1];
      await until(() => !!variety());
      await type(variety(), 'T');
      await until(async () => !!(await saved())?.reasonsFor);
      await click(button('Done'));
      await click(query('.row .open'));
      await type(variety(), '');
      await until(async () => !(await saved())?.reasonsFor);
      expect(await saved()).toEqual(filled);
    });

    it.each([
      ['en', 'Choose Sow or Plant first', 'Spacing'],
      ['fr', 'Choisissez d’abord Semer ou Planter', 'Espacement'],
    ] as const)(
      'asks for Sow or Plant before a spacing, in %s',
      async (language, wanted, label) => {
        TestBed.inject(AppLanguage).select(language);
        await install();
        const undecided = ready('season_crop', { entry: { kind: 'count', amount: 60 } });
        delete undecided.start;
        await render(undecided);
        await click(query('.row .open'));
        await until(() => lines().some((line) => line.includes(wanted)));
        expect(text(query('.spacing__text'))).toBe(`${label} ${wanted}`);
      },
    );

    it('reads in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await install();
      await render(
        ready('season_crop', {
          entry: { kind: 'harvest', kilograms: 2.5 },
          repeat: { count: 2, weeksApart: 1 },
        }),
        row('Haricot'),
      );
      await until(() => all('.summary__estimate').length === 1 && all('.tag').length === 2);

      expect(text(query('h1'))).toBe('Brouillon de saison');
      expect(all('.row .text').map(text)).toEqual([
        'Culture de saison À vous de planifier Semer · 15–28 mars · East bed 2 semis, à 1 semaine d’intervalle Objectif : 2,5 kg environ 0,3–0,5 m²',
        'Haricot nom personnel Semer Sans quantité Il manque : espace, dates',
      ]);
    });

    it('follows a language switch in the list and the review of an existing draft', async () => {
      await install();
      await render(
        ready('season_crop', {
          entry: { kind: 'harvest', kilograms: 2.5 },
          repeat: { count: 2, weeksApart: 3 },
        }),
        row('Bean'),
      );
      await until(() => all('.summary__estimate').length === 1 && all('.tag').length === 2);
      expect(all('.row .text').map(text)[0]).toBe(
        'Season crop Yours to plan Sow · 15–28 March · East bed 2 sowings, 3 weeks apart 2.5 kg wanted about 0.3–0.5 m²',
      );
      const before = await draft();

      TestBed.inject(AppLanguage).select('fr');
      await stable();
      expect(all('.row .text').map(text)[0]).toBe(
        'Culture de saison À vous de planifier Semer · 15–28 mars · East bed 2 semis, à 3 semaines d’intervalle Objectif : 2,5 kg environ 0,3–0,5 m²',
      );
      await click(button('Vérifier'));
      expect(text(query('.project__text'))).toMatch(
        /^Culture de saison À vous de planifier Semer · 15–28 mars · East bed Semis 1 sur 2 /,
      );

      TestBed.inject(AppLanguage).select('en');
      await stable();
      expect(text(query('.project__text'))).toMatch(
        /^Season crop Yours to plan Sow · 15–28 March · East bed Sowing 1 of 2 /,
      );
      expect(await draft()).toEqual(before);
    });

    it('opens a crop and returns to its row with Done and with the phone’s Back', async () => {
      const { live, back } = stubBack();
      await render(ready('Radish'), row('Leek'));
      expect(live()).toHaveLength(0);

      await click(all('.open')[0]);
      expect(text(query('h1'))).toBe('Radish');
      expectActive(query('h1'));
      await click(button('Done'));
      expectActive(all('.open')[0]);

      await click(all('.open')[1]);
      await back();
      expectActive(all('.open')[1]);

      // Review, then a crop above it: Back closes one level at a time.
      await click(button('Review'));
      await click(button('Finish: Leek'));
      expect(text(query('h1'))).toBe('Leek');
      expect(live()).toHaveLength(2);
      await back();
      expect(text(query('h1'))).toBe('Review');
      expectActive(button('Finish: Leek'));
      await back();
      expect(text(query('h1'))).toBe('Season draft');
      expect(live()).toHaveLength(0);
    });

    it('removes a crop with Undo, and moves to the next row or Add a crop', async () => {
      await render(ready('Radish'), ready('Leek'));

      await click(button('More for Radish'));
      await click(button('Remove from the draft', document.body));
      await until(() => all('.row').length === 1);
      expectActive(query('.open'));
      expect(snack()).toContain('Radish removed.');

      await click(button('Undo', document.body));
      await until(() => all('.row').length === 2);
      expect(all('.name').map(text)[0]).toContain('Radish');
      expectActive(all('.open')[0]);
      await until(async () => (await draft())?.rows.length === 2);

      for (const name of ['Radish', 'Leek']) {
        await click(button(`More for ${name}`));
        await click(button('Remove from the draft', document.body));
        await stable();
      }
      await until(async () => (await draft()) === undefined);
      expectActive(button('Add a crop'));
      expect(text(query('.empty h2'))).toBe('What do you want to grow?');
    });

    it('puts a removed crop back without leaving the crop being added', async () => {
      await render(ready('Radish'), ready('Leek'));
      await click(button('More for Leek'));
      await click(button('Remove from the draft', document.body));
      await until(() => all('.row').length === 1);
      await click(button('Add a crop'));
      await type(query('[data-field="crop"] input'), 'Tom');

      await click(button('Undo', document.body));
      await until(async () => (await draft())?.rows.length === 3);
      expect(text(query('h1'))).toBe('Tom');
      expectActive(query('[data-field="crop"] input'));
    });

    it('puts a removed crop back after the page is left', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await render(ready('Radish'), ready('Leek'));
      await click(button('More for Leek'));
      await click(button('Remove from the draft', document.body));
      await until(async () => (await draft())?.rows.length === 1);
      fixture.destroy();

      await click(button('Undo', document.body));
      await until(async () => (await draft())?.rows.length === 2);
      expect(errors).not.toHaveBeenCalled();
    });

    it('closes only Add a space with Back, and not while it is saving', async () => {
      const { live, back } = stubBack();
      await database.table('space').clear();
      await render();
      await click(button('Add a crop'));
      await click(button('Add a space', query('[data-field="space"]')!));
      await until(() => !!dialog());
      expect(live()).toHaveLength(2);

      const ref = TestBed.inject(MatDialog).openDialogs[0]!;
      ref.disableClose = true;
      await back();
      expect(dialog()).not.toBeNull();
      ref.disableClose = false;
      await back();
      expect(dialog()).toBeNull();
      expect(text(query('h1'))).toBe('New crop');
      expect(live()).toHaveLength(1);
    });

    it('says a garden has no spaces and still lists crops', async () => {
      await database.table('space').clear();
      await render(row('Radish'));

      expect(text(query('.no-spaces'))).toContain('This garden has no spaces yet.');
      await click(query('.open'));
      expect(query('[data-field="space"] mat-select')).toBeNull();
      expect(button('Add a space', query('[data-field="space"]')!)).toBeDefined();
    });

    it('keeps a change that could not be saved and tries again', async () => {
      await render(ready('Radish'));
      const change = vi.spyOn(service(), 'changeRow').mockRejectedValue(new Error('full'));
      await click(query('.open'));
      await toggle('Plant');
      await until(() => !!query('.alert'));

      await click(button('Done'));
      expect(text(query('.alert'))).toContain('Your last change isn’t saved.');
      expect(query('.saved')).toBeNull();
      expect(text(query('.row .line'))).toContain('Plant');
      expect((await saved())?.start).toBe('sown');

      change.mockRestore();
      await click(button('Try again'));
      await until(() => !query('.alert'));
      expect((await saved())?.start).toBe('planted');
    });
  });

  describe('one crop', () => {
    const open = async (item: SeasonRow) => {
      await render(item);
      await click(query('.open'));
    };

    it('enters seeds, an area, the whole space or a harvest, and derives the others', async () => {
      await install();
      await open(ready('season_crop'));
      await until(() => !!query('.spacing'));
      // The catalog's default for sowing is used, and never stored.
      expect(text(query('.spacing__text'))).toBe(
        'Spacing 5 cm apart, rows 30 cm The catalog’s default spacing when sown',
      );
      expect(query('.results')).toBeNull();

      await type(amount(), '60');
      await until(() => lines().length === 3);
      expect(lines()).toEqual([
        'Seeds 60 You entered',
        'Area About 0.9 m² Estimate If every seed becomes a plant East bed is 14 m²',
        expect.stringMatching(/^Harvest About 4\.5–7\.2 kg Estimate Yield from /),
      ]);
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 60 });

      await toggle('Area');
      expect(amount().value).toBe('');
      expect(query('.results')).toBeNull();
      await type(amount(), '2,5');
      expect(lines()[0]).toBe('Plants About 167 Estimate Plants left growing, not seeds to sow.');
      await click(button('Fill East bed · 14 m²'));
      expect(amount().value).toBe('14');
      expect(text(query('.whole'))).toBe('All of East bed');
      await until(async () => (await saved())?.entry?.kind === 'whole-space');
      expect(lines()[1]).toBe('Area 14 m² You entered East bed is 14 m²');

      await toggle('Harvest');
      await type(amount(), '10');
      expect(lines()).toEqual([
        'Plants About 83–133 Estimate Plants left growing, not seeds to sow.',
        expect.stringMatching(/^Area About 1\.3–2 m² Estimate Yield from .+ East bed is 14 m²$/),
        'Harvest 10 kg You entered',
      ]);
      await click(button('How this is estimated'));
      expect(all('.step').map(text)).toEqual(
        ['Area: 10 kg ÷ 5–8 kg/m² = 1.3–2 m²', 'Plants: 1.3–2 m² × 66.7 plants/m² = 83–133'].map(
          (step) => step.replace('66.7', '67'),
        ),
      );
      expect(text(query('hortinis-project-estimate'))).toContain('Curator accepted Catalog 1.0.0');

      // The seeds typed before come back while the crop is open.
      await toggle('Seeds');
      expect(amount().value).toBe('60');
      expect(await saved()).not.toHaveProperty('spacing');
    });

    it('takes a number of plants as plants, without the note on seeds', async () => {
      await install();
      await open(ready('season_crop', { start: 'planted', entry: { kind: 'count', amount: 32 } }));
      await until(() => lines().length === 3);

      expect(lines()).toEqual([
        'Plants 32 You entered',
        'Area About 2 m² Estimate East bed is 14 m²',
        expect.stringMatching(/^Harvest About 10–16 kg Estimate Yield from /),
      ]);
      await click(button('How this is estimated'));
      const how = text(query('hortinis-project-estimate'));
      expect(how).toContain('Area: 32 plants ÷ 16 plants/m² = 2 m²');
      expect(how).not.toMatch(/seed/);

      // An area gives plants too, with no note on seeds to sow.
      await toggle('Area');
      await type(amount(), '2');
      expect(lines()[0]).toBe('Plants About 32 Estimate');
    });

    it.each(['Done', 'Add another'])('saves an amount typed just before %s', async (exit) => {
      await open(ready('Bean', { start: 'planted' }));
      // Both events come before the page renders, as when a phone falls behind.
      amount().value = '12';
      amount().dispatchEvent(new Event('input', { bubbles: true }));
      button(exit)!.click();
      await stable();
      await until(async () => !!(await saved())?.entry);
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 12 });
    });

    it('keeps the last of two quick changes to what was saved', async () => {
      await open(ready('Bean', { start: 'planted', entry: { kind: 'count', amount: 1 } }));
      // Both events come before the page renders: the second goes back to the saved value.
      for (const value of ['12', '1']) {
        amount().value = value;
        amount().dispatchEvent(new Event('input', { bubbles: true }));
      }
      await stable();
      expect(amount().value).toBe('1');
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 1 });
    });

    it.each<[string, () => void]>([
      ['Done', () => button('Done')!.click()],
      ['Add another', () => button('Add another')!.click()],
      ['Back: Plan', () => button('Back: Plan')!.click()],
      ['another row', () => query('.name', all('tr[data-row]')[1])!.click()],
    ])('saves an amount typed and a choice made just before %s', async (exit, leave) => {
      wide.set(exit === 'Back: Plan' || exit === 'another row');
      await render(row('Bean', { spaceId: bed }), row('Leek'));
      if (!wide()) {
        await click(query('.open'));
      }
      // All of it comes before the page renders.
      amount().value = '12';
      amount().dispatchEvent(new Event('input', { bubbles: true }));
      all('mat-button-toggle button')
        .find((element) => text(element) === 'Plant')!
        .click();
      leave();
      await until(async () => (await saved())?.start === 'planted');
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 12 });
    });

    it('keeps the last of two quick changes, each just before another row', async () => {
      wide.set(true);
      await render(ready('Bean', { entry: { kind: 'count', amount: 1 } }), row('Leek'));
      // The first is saved, but not shown yet, when the second goes back to the earlier value.
      for (const value of ['12', '1']) {
        amount().value = value;
        amount().dispatchEvent(new Event('input', { bubbles: true }));
        query('.name', all('tr[data-row]')[1])!.click();
      }
      await stable();
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 1 });
    });

    it('keeps a choice made just as another crop’s save is read back', async () => {
      await render(row('Bean'), row('Leek'));
      await click(all('.open')[1]);
      all('mat-button-toggle button')
        .find((element) => text(element) === 'Plant')!
        .click();
      // The live read gives new copies of every row, this one unchanged.
      const read = (fixture.componentInstance as unknown as { saving: SeasonSaving }).saving.draft;
      read.set(structuredClone(read.value()));
      await until(async () => (await saved(1))?.start === 'planted');
    });

    it('refuses a bad number, hides its results and saves the rest', async () => {
      await install();
      await open(ready('season_crop', { entry: { kind: 'count', amount: 60 } }));
      await until(() => lines().length === 3);

      await type(amount(), '6.5');
      amount().dispatchEvent(new FocusEvent('blur'));
      await stable();
      expect(text(query('hortinis-season-amount mat-error'))).toBe(
        'Enter a whole number from 1 to 100,000, like 60.',
      );
      expect(lines()).toEqual([]);
      await toggle('Plant');
      await until(async () => (await saved())?.start === 'planted');
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 60 });
      expect(amount().value).toBe('6.5');
    });

    it('says a window is reversed or incomplete, whichever date was changed', async () => {
      const window = { start: day('2027-05-10'), end: day('2027-05-20') };
      await open(ready('Radish', { dates: window }));
      const errors = () => all('[data-field="dates"] mat-error').map(text);
      expect(errors()).toEqual([]);

      await pickDay('start', 25);
      expect(errors()).toEqual(['The end must be on or after the start.']);
      expect((await saved())?.dates).toEqual(window);
      await pickDay('start', 12);
      expect(errors()).toEqual([]);
      await until(async () => {
        const dates = (await saved())?.dates;
        return dates !== 'no-date' && dates?.start === '2027-05-12';
      });
    });

    it.each([
      ['start', 'Enter an end, or tick No date yet.'],
      ['end', 'Enter a start, or tick No date yet.'],
    ] as const)('asks for the other date after only a %s', async (field, message) => {
      await open(row('Radish'));
      const errors = () => all('[data-field="dates"] mat-error').map(text);
      expect(errors()).toEqual([]);
      await pickDay(field, 25);
      expect(errors()).toEqual([message]);
      await click(query('mat-checkbox input'));
      expect(errors()).toEqual([]);
    });

    it('goes back to the crop and variety before the edit when the name is erased', async () => {
      await install();
      const item = ready('season_crop', {
        variety: {
          source: 'catalog',
          subjectId: 'season_cultivar',
          release: '1.0.0',
          names: { en: 'Season cultivar', fr: 'Season cultivar' },
        },
      });
      await open(item);
      const crop = () => query<HTMLInputElement>('[data-field="crop"] input')!;
      for (const name of ['Season cro', 'S', '']) {
        await type(crop(), name);
      }
      await click(button('Done'));
      expect(text(query('.name'))).toContain('Season crop · Season cultivar');
      await until(async () => (await saved())?.crop.source === 'catalog');
      expect(await saved()).toEqual(item);
    });

    it('leaves nothing of a new crop whose name is erased', async () => {
      await render();
      await click(button('Add a crop'));
      const crop = () => query<HTMLInputElement>('[data-field="crop"] input')!;
      for (const name of ['T', 'Tom', 'T', '']) {
        await type(crop(), name);
      }
      await until(async () => !(await draft()));
      expectActive(crop());
      await type(crop(), 'Leek');
      await until(async () => !!(await saved()));

      await type(crop(), '');
      await click(button('Done'));
      await until(async () => !(await draft()));
      expect(all('.row')).toHaveLength(0);
      expect(snack()).not.toContain('no longer in the draft');
    });

    it('never goes back to a half-typed name', async () => {
      await install();
      const crop = () => query<HTMLInputElement>('[data-field="crop"] input')!;
      const again = async () => {
        crop().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        await stable();
      };
      const item = ready('season_crop');
      await open(item);
      await type(crop(), 'S');
      await again();
      await type(crop(), '');
      await until(async () => (await saved())?.crop.source === 'catalog');
      expect(await saved()).toEqual(item);

      await click(button('Add another'));
      await type(crop(), 'T');
      await again();
      await type(crop(), '');
      await until(async () => (await draft())?.rows.length === 1);
      expect(text(query('h1'))).toBe('New crop');
    });

    it.each<[string, Partial<SeasonRow>, string[]]>([
      [
        'chamber_crop',
        { entry: { kind: 'count', amount: 6 } },
        [
          'Seeds 6 You entered',
          'Area Choose a spacing to estimate this East bed is 14 m²',
          'Harvest The catalog’s harvest figure comes from a growth chamber or soilless culture, so it isn’t used.',
        ],
      ],
      [
        'twin_crop',
        { entry: { kind: 'harvest', kilograms: 5 } },
        [
          'Plants Not estimated',
          'Area The catalog has several yields for Twin crop, so none is used. East bed is 14 m²',
          'Harvest 5 kg You entered Your harvest is kept as a goal.',
        ],
      ],
      [
        'silent_season_crop',
        { entry: { kind: 'area', squareMetres: 2 } },
        [
          'Plants No spacing in the catalog for Silent season crop',
          'Area 2 m² You entered East bed is 14 m²',
          'Harvest No yield in the catalog for Silent season crop',
        ],
      ],
      [
        'gone_crop',
        { entry: { kind: 'area', squareMetres: 2 } },
        [
          'Plants No spacing in the catalog for Gone crop',
          'Area 2 m² You entered East bed is 14 m²',
          'Harvest No yield in the catalog for Gone crop',
        ],
      ],
    ])('says why %s has no figure', async (name, fields, expected) => {
      await install();
      await open(ready(name, fields));
      await until(() => lines().length === 3);
      expect(lines()).toEqual(expected);
    });

    it('needs the size of a whole space taken off the plan', async () => {
      await install();
      await render(ready('season_crop', { entry: { kind: 'whole-space' } }));
      await until(() => text(query('.summary')).includes('14 m²'));
      await TestBed.inject(SpaceService).removeFromPlan(gardenId, bed);
      await until(() => !!query('.needs'));

      expect(text(query('.needs'))).toBe('Still needed: the space’s size on the plan');
      expect(text(query('.summary'))).toBe('Whole space');
      await click(query('.open'));
      expect(lines()[1]).toContain('East bed isn’t on the plan, so its size isn’t known.');
      expect(query('hortinis-project-estimate')).toBeNull();
    });

    it('keeps one number for an own crop and without a catalog', async () => {
      await open(ready('Bean', { entry: { kind: 'harvest', kilograms: 5 } }));
      expect(query('.kinds')).toBeNull();
      expect(text(query('.info'))).toContain('“Bean” is your own name');
      expect(text(query('hortinis-season-amount mat-hint'))).toBe(
        'Goal: 5 kg. A number here replaces it.',
      );
      await type(amount(), '40');
      await until(async () => (await saved())?.entry?.kind === 'count');
      fixture.destroy();

      await service().discard(gardenId);
      await open(ready('season_crop'));
      await until(() => !!query('.info'));
      expect(text(query('.info'))).toContain('No plant catalog is installed');
    });

    it('chooses a spacing, types an own one and goes back to the default', async () => {
      await install();
      await open(ready('season_crop', { entry: { kind: 'count', amount: 60 } }));
      await until(() => !!query('.spacing'));
      const openDialog = async () => {
        query('#season-spacing-button')!.focus();
        await click(query('#season-spacing-button'));
        await until(() => !!dialog()?.querySelector('input[type="radio"]'));
      };
      const radios = () => all('input[type="radio"]', dialog()!) as HTMLInputElement[];
      const choose = async (index: number) => {
        await click(radios()[index]);
        await click(button('Use this spacing', dialog()!));
        await until(() => !dialog());
      };

      await openDialog();
      expect(text(query('h2', dialog()!))).toBe('Spacing for Season crop');
      expect(radios().findIndex(({ checked }) => checked)).toBe(0);
      const cards = all('.card', dialog()!).map(text);
      expect(cards[0]).toMatch(
        /^5 cm apart, rows 30 cm Catalog default 67 plants per m² For 60 seeds: about 0.9 m²/,
      );
      expect(cards.some((card) => card.startsWith('5–7.5 cm apart, rows 15–30 cm'))).toBe(true);
      expect(cards.some((card) => card.includes('Greenhouse'))).toBe(true);
      expect(cards.at(-1)).toBe('My own spacing');

      await choose(1);
      await until(async () => (await saved())?.spacing?.source === 'catalog');
      expectActive(query('#season-spacing-button'));
      expect(query('.spacing__text')?.textContent).not.toContain('default');

      await openDialog();
      expect(radios().findIndex(({ checked }) => checked)).toBe(1);
      await click(radios().at(-1));
      await click(button('Use this spacing', dialog()!));
      const own = all('.own input', dialog()!);
      expectActive(own[0]);
      await type(own[0], '4');
      await type(own[1], '20');
      expect(text(all('.card', dialog()!).at(-1))).toContain('125 plants per m²');
      await click(button('Use this spacing', dialog()!));
      await until(async () => (await saved())?.spacing?.source === 'own');
      expect(text(query('.spacing__text'))).toBe('Spacing 4 cm apart, rows 20 cm Your own spacing');

      await openDialog();
      await choose(0);
      await until(async () => !(await saved())?.spacing);
      expect(text(query('.spacing__text'))).toContain('The catalog’s default spacing when sown');
    });

    it('compares spacings in a table and has none chosen without a default', async () => {
      wide.set(true);
      await install();
      await render(ready('twin_crop', { entry: { kind: 'count', amount: 6 } }));
      await until(() => !!query('.spacing'));
      expect(text(query('.spacing__text'))).toBe('Spacing Not chosen · 1 in the catalog');

      await click(query('#season-spacing-button'));
      await until(() => !!dialog()?.querySelector('table'));
      expect(text(query('.intro', dialog()!))).toContain('The catalog has no default');
      expect(all('th', dialog()!).map(text)).toEqual([
        'Spacing',
        'Per m²',
        'For 6 seeds',
        'Applies to',
        'Source',
      ]);
      expect(button('Use this spacing', dialog()!)!.disabled).toBe(true);
      await click(query('tr.option', dialog()!));
      await click(button('Use this spacing', dialog()!));
      await until(async () => (await saved())?.spacing?.source === 'catalog');
    });

    it('uses a catalog window, then repeats it with the total written out', async () => {
      await install();
      await open(row('season_crop', { spaceId: bed, entry: { kind: 'count', amount: 60 } }));
      await until(() => !!query('hortinis-catalog-windows .toggle'));
      const repeat = () => query<HTMLButtonElement>('mat-slide-toggle button')!;
      expect(repeat().disabled).toBe(true);
      expect(text(query('#season-repeat-text'))).toBe('Enter dates first to repeat it.');

      await click(query('hortinis-catalog-windows .toggle'));
      await click(query('.window__use'));
      await until(async () => !!(await saved())?.dates);
      expect((await saved())?.dates).toEqual({ start: '2027-03-15', end: '2027-05-16' });
      expect(text(query('.window__use'))).toContain('Used: 15 Mar – 16 May 2027');
      expect(text(query('[data-field="dates"] .note'))).toMatch(/^From the catalog window for /);

      await click(repeat());
      await until(() => all('.repeats li').length === 2);
      expect(text(query('#season-amount-heading'))).toBe('How much for each sowing? (optional)');
      expect(text(query('hortinis-season-amount .note'))).toBe('2 × 60 seeds = 120 in total');
      expect(all('.repeats li').map(text)).toEqual([
        'Sowing 1 of 2 15 March – 16 May',
        'Sowing 2 of 2 29 March – 30 May',
      ]);

      await click(query('mat-checkbox input'));
      await until(async () => (await saved())?.dates === 'no-date');
      expect(await saved()).not.toHaveProperty('repeat');
      expect(repeat().disabled).toBe(true);
    });

    it('reads the amount in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await install();
      await open(ready('season_crop'));
      await until(() => !!query('.spacing'));
      await toggle('Récolte');
      await type(amount(), '2,5');

      expect(text(query('#season-amount-heading'))).toBe('Quelle quantité ? (facultatif)');
      expect(lines()).toEqual([
        'Plants Environ 21–33 Estimation Plants laissés en place, pas graines à semer.',
        expect.stringMatching(
          /^Surface Environ 0,3–0,5 m² Estimation Rendement : .+ East bed : 14 m²$/,
        ),
        'Récolte 2,5 kg Votre saisie',
      ]);
    });

    it('follows a change of another tab and closes when the crop leaves the draft', async () => {
      const item = ready('Radish');
      await open(item);
      await service().changeRow(gardenId, { ...item, start: 'planted' });
      await until(() => !!all('mat-button-toggle-group.start .mat-button-toggle-checked').length);
      await until(() =>
        text(query('mat-button-toggle-group.start .mat-button-toggle-checked')).includes('Plant'),
      );

      await service().removeRow(gardenId, item.id);
      await until(() => text(query('h1')) === 'Season draft');
      expect(snack()).toContain('This crop is no longer in the draft.');
    });
  });

  describe('the desktop table', () => {
    beforeEach(() => wide.set(true));
    const rows = () => all('tr[data-row]');
    const name = (index: number) => query('.name', rows()[index])!;

    it('types several crops in a row, from the catalog or an own name', async () => {
      await install();
      await render();
      const line = () => query<HTMLInputElement>('#season-add')!;
      expectActive(line());
      await until(async () => {
        await type(line(), 'season');
        return document.querySelectorAll('mat-option').length === 3;
      });

      await type(line(), 'season CROP');
      await press(line(), 'Enter');
      await type(line(), 'Purple bean');
      await press(line(), 'Enter');

      expectActive(line());
      expect(line().value).toBe('');
      await until(() => text(query('th .sub', rows()[0])) === 'Yours to plan');
      expect(rows().map((element) => text(query('th', element)))).toEqual([
        'Season crop Yours to plan',
        'Purple bean own name',
      ]);
      expect(rows()[1]!.classList).toContain('selected');
      expect(text(query('#season-crop-name'))).toBe('Purple bean');
      await until(async () => (await draft())?.rows.length === 2);
      expect((await saved())?.crop).toMatchObject({ subjectId: 'season_crop' });
      await press(line(), 'Enter');
      expect(rows()).toHaveLength(2);
    });

    it('adds and shows a suggestion once, chosen with the mouse or the keyboard', async () => {
      await install();
      await render(ready('Radish'));
      const line = () => query<HTMLInputElement>('#season-add')!;
      const option = () =>
        Array.from(document.querySelectorAll<HTMLElement>('mat-option')).find(
          (element) => text(element) === 'Season crop',
        );
      const suggest = async () => {
        line().focus();
        await until(async () => {
          await type(line(), 'Season cro');
          return !!option();
        });
      };
      await click(name(0));
      await suggest();
      // Pressing an option can take focus from the line first.
      line().blur();
      await click(option());
      await until(() => rows().length === 2);
      expect(text(query('#season-crop-name'))).toBe('Season crop');
      expect(line().value).toBe('');
      expectActive(line());

      await click(name(0));
      await suggest();
      await press(line(), 'ArrowDown');
      await press(line(), 'Enter');
      await until(() => rows().length === 3);
      expect(line().value).toBe('');
      expectActive(line());
      await until(async () => (await draft())?.rows.length === 3);
      expect((await draft())!.rows.slice(1).map(({ crop }) => crop)).toEqual([
        expect.objectContaining({ subjectId: 'season_crop' }),
        expect.objectContaining({ subjectId: 'season_crop' }),
      ]);
    });

    describe('while the catalog loads', () => {
      const line = () => query<HTMLInputElement>('#season-add')!;
      let finish: () => void;
      /** The page is not stable while the catalog is read: wait without `stable` until then. */
      const pause = () => new Promise((resolve) => setTimeout(resolve, 20));

      /** Opens the draft and holds the read of the catalog until `finish` is called. */
      async function openEarly(fails: boolean, ...items: SeasonRow[]): Promise<void> {
        await install();
        for (const item of items) {
          await service().addRow(gardenId, item);
        }
        const persistence = TestBed.inject(CatalogPersistence);
        const browse = persistence.browse.bind(persistence);
        const held = new Promise<void>((resolve) => (finish = resolve));
        vi.spyOn(persistence, 'browse').mockImplementation(async () => {
          await held;
          if (fails) throw new Error('unreadable');
          return browse();
        });
        fixture = TestBed.createComponent(Season);
        fixture.componentRef.setInput('gardenId', gardenId);
        await vi.waitFor(() => expect(rows()).toHaveLength(items.length));
        await vi.waitFor(() => expect(line()).not.toBeNull());
      }

      async function change(value: string): Promise<void> {
        line().value = value;
        line().dispatchEvent(new Event('input'));
        await pause();
      }

      async function enter(name: string): Promise<void> {
        line().focus();
        await change(name);
        line().dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            keyCode: 13,
            bubbles: true,
            cancelable: true,
          }),
        );
        await pause();
        expect(line().value).toBe('');
      }

      const names = async () =>
        ((await draft())?.rows ?? []).map(({ crop }) =>
          crop.source === 'own' ? crop.name : crop.subjectId,
        );

      it('adds each crop entered, in order, and only those', async () => {
        await openEarly(false);
        await enter('Radish');
        await enter('Season crop');
        // Typed on, without Enter.
        await change('Radish');
        expect(rows()).toHaveLength(0);

        finish();
        await until(async () => (await names()).length === 2);
        expect(await names()).toEqual(['Radish', 'season_crop']);
        expect(rows().map((element) => text(query('.name', element)))).toEqual([
          'Radish',
          'Season crop',
        ]);
        expect(line().value).toBe('Radish');
        expectActive(line());
        expect(text(query('#season-crop-name'))).toBe('Season crop');
      });

      it('adds them once the catalog is read, before a later one, while facts load', async () => {
        let release: () => void = () => undefined;
        const facts = new Promise<void>((resolve) => (release = resolve));
        const persistence = TestBed.inject(CatalogPersistence);
        const withSnapshot = persistence.withSnapshot.bind(persistence);
        vi.spyOn(persistence, 'withSnapshot').mockImplementation(async (...read) => {
          await facts;
          return withSnapshot(...read);
        });
        await openEarly(false, ready('season_crop'));
        await enter('Twin crop');
        finish();
        const { catalog } = fixture.componentInstance as unknown as { catalog: () => unknown };
        await vi.waitFor(() => expect(catalog()).toBeDefined());
        await enter('Chamber crop');

        await vi.waitFor(() => expect(rows()).toHaveLength(3));
        expect(text(query('#season-crop-name'))).toBe('Chamber crop');
        release();
        await until(async () => (await names()).length === 3);
        expect(await names()).toEqual(['season_crop', 'twin_crop', 'chamber_crop']);
        expect(text(query('#season-crop-name'))).toBe('Chamber crop');
      });

      /** Taps Create in the review while a crop entered waits for the catalog. */
      async function createEarly(...others: SeasonRow[]): Promise<void> {
        await openEarly(false, ready('Radish'), ...others);
        await enter('Season crop');
        button('Review and create')!.click();
        await pause();
        query('.create')!.click();
        await pause();
      }

      it('creates once the crops entered are added, and keeps them in the draft', async () => {
        await createEarly();
        expect(await projects()).toHaveLength(0);

        finish();
        await until(() => url() === `/plan/${gardenId}`);
        expect(await projects()).toHaveLength(1);
        expect(await names()).toEqual(['season_crop']);
        expect(snack()).toContain('1 crop stays in the draft.');
      });

      it('creates nothing when the gardener goes back before, and stays there', async () => {
        const leek = row('Leek');
        await createEarly(leek);
        button('Back: Season draft')!.click();
        await pause();
        await service().changeRow(gardenId, { ...leek, spaceId: bed, dates });
        finish();
        await until(async () => (await names()).length === 3);
        expect(await projects()).toHaveLength(0);
        expect(text(query('h1'))).toBe('Season draft');
        expect(url()).toBe('/');
        expect(button('Review and create')!.disabled).toBe(false);
      });

      it('creates once when Create is tapped again after going back', async () => {
        await createEarly();
        const written = vi.spyOn(service(), 'create');
        button('Back: Season draft')!.click();
        await pause();
        button('Review and create')!.click();
        await pause();
        expect(text(query('.create'))).toBe('Create 1 crop project');
        query('.create')!.click();
        await pause();
        finish();
        await until(() => url() === `/plan/${gardenId}`);
        expect(written).toHaveBeenCalledTimes(1);
        expect(await projects()).toHaveLength(1);
        expect(await names()).toEqual(['season_crop']);
      });

      it.each<[string, (bean: SeasonRow) => Promise<unknown>]>([
        ['changed', (bean) => service().changeRow(gardenId, { ...bean, start: 'planted' })],
        [
          'made incomplete',
          ({ id, crop, start }) => service().changeRow(gardenId, { id, crop, start }),
        ],
        ['removed', ({ id }) => service().removeRow(gardenId, id)],
      ])('creates nothing when a crop to create is %s elsewhere before', async (_, change) => {
        const bean = ready('Bean');
        await createEarly(bean);
        await change(bean);
        await pause();
        finish();
        await until(() => !!query('.foot [role="alert"]'));
        expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
        expect(await projects()).toHaveLength(0);
        expect(text(query('h1'))).toBe('Review');
      });

      it('says so when every crop to create is made incomplete elsewhere before', async () => {
        await createEarly();
        const { id, crop, start } = (await saved())!;
        await service().changeRow(gardenId, { id, crop, start });
        await pause();
        finish();
        await until(() => !!query('.foot [role="alert"]'));
        expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
        expect(await projects()).toHaveLength(0);
      });

      it('says nothing was created when the page is left before', async () => {
        await createEarly();
        fixture.destroy();
        await until(async () => (await names()).length === 2);
        expect(await names()).toEqual(['Radish', 'Season crop']);
        expect(await projects()).toHaveLength(0);
        expect(snack()).toContain('Could not create the crop projects.');
        finish();
      });

      it('leaves the review when another tab empties the draft before', async () => {
        await createEarly();
        await service().discard(gardenId);
        await pause();
        finish();
        await until(() => url() === `/plan/${gardenId}`);
        expect(await projects()).toHaveLength(0);
        expect(snack()).toContain(TestBed.inject(AppLanguage).text('cropsGoneElsewhere'));
      });

      it('takes an own name when the catalog cannot be read', async () => {
        await openEarly(true);
        await enter('Season crop');
        finish();
        await until(async () => (await names()).length === 1);
        expect(await names()).toEqual(['Season crop']);
      });

      it('leaves the crop being edited, its focus and what is typed alone', async () => {
        await openEarly(false, ready('Radish'));
        await enter('Season crop');
        amount().focus();
        amount().value = '6.5';
        amount().dispatchEvent(new Event('input'));
        await pause();

        finish();
        await until(async () => (await names()).length === 2);
        expect(text(query('#season-crop-name'))).toBe('Radish');
        expectActive(amount());
        expect(amount().value).toBe('6.5');
      });

      it.each([
        ['the review is open', () => button('Review and create')!.click()],
        ['the screen is narrower', () => wide.set(false)],
      ])('adds the crop also when %s by then', async (_, change) => {
        await openEarly(false, ready('Radish'));
        await enter('Season crop');
        change();
        await pause();
        expect(line()).toBeNull();
        const heading = text(query('h1'));

        finish();
        await until(async () => (await names()).length === 2);
        expect(await names()).toEqual(['Radish', 'season_crop']);
        expect(text(query('h1'))).toBe(heading);
      });

      it('keeps the name when the page is left first', async () => {
        await openEarly(false);
        await enter('Season crop');
        fixture.destroy();
        await until(async () => (await names()).length === 1);
        expect(await names()).toEqual(['Season crop']);
        finish();
      });

      it.each(['before', 'after'])(
        'still adds the crop when the discard fails %s the catalog is read',
        async (when) => {
          await openEarly(false, ready('Radish'));
          await enter('Season crop');
          let fail: () => void = () => undefined;
          vi.spyOn(service(), 'discard').mockReturnValueOnce(
            new Promise((_, reject) => (fail = () => reject(new Error('full')))),
          );
          button('Discard draft')!.click();
          await vi.waitFor(() => expect(button('Discard draft', dialog()!)).toBeDefined());
          button('Discard draft', dialog()!)!.click();
          await vi.waitFor(() => expect(service().discard).toHaveBeenCalled());
          for (const step of when === 'before' ? [fail, finish] : [finish, fail]) {
            step();
            await pause();
          }
          await until(async () => (await names()).length === 2);
          expect(await names()).toEqual(['Radish', 'season_crop']);
          expect(snack()).toContain('Could not discard the draft.');
        },
      );

      it('adds nothing to a draft discarded meanwhile', async () => {
        await openEarly(false, ready('Radish'));
        await enter('Season crop');
        button('Discard draft')!.click();
        await vi.waitFor(() => expect(button('Discard draft', dialog()!)).toBeDefined());
        button('Discard draft', dialog()!)!.click();
        await vi.waitFor(async () => expect(await draft()).toBeUndefined());
        finish();
        await stable();
        expect(await draft()).toBeUndefined();
      });
    });

    it('moves between crops, edits with Enter or a click and returns with Escape', async () => {
      await install();
      await render(
        ready('season_crop', { entry: { kind: 'harvest', kilograms: 10 } }),
        row('Leek', { spaceId: bed }),
        row('Bean'),
      );
      await until(() => !!query('td .estimated'));
      expectActive(query('h1'));
      expect(all('td', rows()[0]).map(text).slice(0, 5)).toEqual([
        'East bed 14 m²',
        '15–28 March Sow',
        'Estimate: 83–133 ≈ 83–133 plants',
        'Estimate: 1.3–2 m² ≈ 1.3–2 m²',
        'You entered: 10 kg 10 kg',
      ]);
      // Before a run, what is missing is only something left to do.
      expect(all('.missing mat-icon')).toHaveLength(0);

      name(0).focus();
      await press(name(0), 'ArrowDown');
      expectActive(name(1));
      expect(name(1).getAttribute('aria-current')).toBe('true');
      await press(name(1), 'ArrowUp');
      await press(name(0), 'ArrowUp');
      expectActive(name(0));

      // Enter on a button is a click: the first missing field takes focus.
      await click(name(1));
      expect(text(query('#season-crop-name'))).toBe('Leek');
      expectActive(query('.window-start input'));
      await press(active()!, 'Escape');
      expectActive(name(1));

      await click(all('td', rows()[0])[4]);
      expectActive(amount());
      expect(text(query('#season-crop-name'))).toBe('Season crop');
      await click(all('td', rows()[2])[0]);
      expectActive(query('[data-field="space"] mat-select'));
    });

    it('puts a removed crop back without leaving the fields or the line in use', async () => {
      await render(ready('Radish'), ready('Leek'), ready('Bean'));
      const undo = async () => {
        const action = button('Undo', document.body)!;
        action.focus();
        await click(action);
      };
      const remove = async (crop: string) => {
        await click(button(`More for ${crop}`, query('table')!));
        await click(button('Remove from the draft', document.body));
        await until(() => rows().length === 2);
      };

      // Straight into the panel, which always shows a crop here.
      await remove('Leek');
      expect(text(query('#season-crop-name'))).toBe('Bean');
      amount().focus();
      await type(amount(), '6.5');
      await undo();
      await until(() => rows().length === 3);
      expect(text(query('#season-crop-name'))).toBe('Bean');
      expect(amount().value).toBe('6.5');

      await remove('Leek');
      const line = query<HTMLInputElement>('#season-add')!;
      line.focus();
      await type(line, 'Tom');
      await undo();
      await until(() => rows().length === 3);
      expect(text(query('#season-crop-name'))).toBe('Bean');
      expect(line.value).toBe('Tom');

      // Nothing in use: the crop is shown again.
      await remove('Leek');
      await undo();
      await until(() => rows().length === 3);
      expect(text(query('#season-crop-name'))).toBe('Leek');
      expectActive(name(1));
    });

    it('keeps the open crop and what is typed when crossing 760 px', async () => {
      await install();
      await render(ready('season_crop'), ready('Leek'));
      await until(() => !!query('.spacing'));
      await click(all('td', rows()[0])[2]);
      await type(amount(), '6.5');

      wide.set(false);
      await stable();
      expect(text(query('h1'))).toBe('Season crop');
      expect(amount().value).toBe('6.5');
      expect(query('hortinis-season-table')).toBeNull();

      wide.set(true);
      await stable();
      expect(amount().value).toBe('6.5');
      expect(rows()).toHaveLength(2);
    });
  });

  describe('review and create', () => {
    const create = () => query<HTMLButtonElement>('.create')!;

    it('creates the ready crops once on a double tap and keeps the others', async () => {
      const repeated = ready('Radish', {
        entry: { kind: 'count', amount: 60 },
        repeat: { count: 2, weeksApart: 3 },
      });
      await render(repeated, row('Leek'), ready('Bean', { dates: 'no-date' }));
      await click(button('Review'));

      expectActive(query('h1'));
      expect(text(query('.sum'))).toBe('3 crop projects ready · 1 crop to finish');
      expect(text(query('.unfinished'))).toContain('1 crop needs something first');
      expect(text(query('.unfinished'))).toContain('Leek Still needed: space, dates');
      expect(all('.month-heading').map(text)).toEqual([
        'March 2027 1',
        'April 2027 1',
        'No date yet 1',
      ]);
      expect(all('.project__text').map(text)).toEqual([
        'Radish Sow · 15–28 March · East bed Sowing 1 of 2 60 seeds',
        'Radish Sow · 5–18 April · East bed Sowing 2 of 2 60 seeds',
        'Bean Sow · No date yet · East bed No amount',
      ]);

      expect(text(create())).toBe('Create the 3 ready');
      create().click();
      create().click();
      await stable();
      await until(() => url() === `/plan/${gardenId}`);
      expect(await projects()).toHaveLength(3);
      expect((await draft())?.rows).toHaveLength(1);
      expect(TestBed.inject(SeasonFollowUp).focus()).toBe('draft');
      expect(snack()).toContain('3 crop projects created. 1 crop stays in the draft.');

      await click(button('Undo', document.body));
      await until(async () => (await draft())?.rows.length === 3);
      expect(await projects()).toHaveLength(0);
      expect(snack()).toContain('3 crop projects removed. Their crops are back in the draft.');
    });

    it('creates them all on desktop, with the calendar', async () => {
      wide.set(true);
      await render(ready('Radish'), ready('Leek', { start: 'planted' }));
      await click(button('Review and create'));

      expect(text(query('.sum'))).toBe('2 crop projects from 2 crops');
      expect(all('.calendar__months span').map(text)).toEqual(['Mar']);
      expect(all('.calendar i')).toHaveLength(2);
      expect(query('.unfinished')).toBeNull();
      expect(text(create())).toBe('Create 2 crop projects');
      await click(create());
      await until(() => url() === `/plan/${gardenId}`);
      expect(TestBed.inject(SeasonFollowUp).focus()).toBe('projects');
      expect(await draft()).toBeUndefined();
    });

    it('has nothing to create before a crop is finished', async () => {
      await render(row('Leek'));
      await click(button('Review'));
      expect(text(create())).toBe('Nothing ready to create');
      expect(create().disabled).toBe(true);
      expect(text(query('.unfinished'))).toContain('Finish at least one');

      await click(button('Finish: Leek'));
      expectActive(query('[data-field="space"] mat-select'));
      await click(button('Done'));
      expect(text(query('h1'))).toBe('Review');
    });

    it('says a creation failed and tries the same one again', async () => {
      await render(ready('Radish'));
      await click(button('Review'));
      const call = vi.spyOn(service(), 'create').mockRejectedValueOnce(new Error('full'));
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));

      expect(text(query('.foot [role="alert"]'))).toContain('None was created');
      expectActive(query('.foot [role="alert"]'));
      expect(text(create())).toBe('Try again');
      expect(await projects()).toHaveLength(0);

      await click(create());
      await until(() => url() === `/plan/${gardenId}`);
      expect(call.mock.calls[1]![1]).toBe(call.mock.calls[0]![1]);
      expect(await projects()).toHaveLength(1);
    });

    it('reports a creation that fails once the review is closed, there and in the review', async () => {
      await render(ready('Radish'));
      await click(button('Review'));
      let fail: (error: Error) => void = () => undefined;
      vi.spyOn(service(), 'create').mockReturnValueOnce(
        new Promise((_resolve, reject) => (fail = reject)),
      );
      await click(create());
      expect(text(create())).toBe('Creating…');
      await click(button('Back: Season draft'));
      fail(new Error('full'));
      await until(() => snack().includes('None was created'));
      expect(text(query('h1'))).toBe('Season draft');

      await click(button('Review'));
      expect(text(query('.foot [role="alert"]'))).toContain('None was created');
      await click(button('Back: Season draft'));
      await click(button('Review'));
      expect(query('.foot [role="alert"]')).toBeNull();
    });

    it('forgets a problem once seen when Finish leaves the review on desktop', async () => {
      wide.set(true);
      await render(ready('Radish'), row('Leek'));
      await click(button('Review and create'));
      vi.spyOn(service(), 'create').mockRejectedValueOnce(new Error('full'));
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));
      await click(button('Finish: Leek'));
      expectActive(query('[data-field="space"] mat-select'));
      await click(button('Review and create'));
      expect(query('.foot [role="alert"]')).toBeNull();
      expect(text(create())).toBe('Create the one ready');
    });

    it('stays when the gardener removed the refused crops', async () => {
      await render(ready('Radish'), row('Leek'));
      await click(button('Review'));
      let refuse: () => void = () => undefined;
      vi.spyOn(service(), 'create').mockReturnValueOnce(
        new Promise((resolve) => (refuse = () => resolve({ ok: false, failure: 'draft-changed' }))),
      );
      await click(create());
      await click(button('Back: Season draft'));
      refuse();
      await until(() => snack().includes('The draft changed in another tab.'));
      await click(button('More for Radish'));
      await click(button('Remove from the draft', document.body));
      await until(() => all('.row').length === 1);

      await click(button('Review'));
      expect(text(query('h1'))).toBe('Review');
      expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
      expect(snack()).not.toContain('already created or removed');
      expect(url()).toBe('/');
    });

    it('shows a draft changed in another tab again, or leaves when its crops are gone', async () => {
      const [radish, leek] = [ready('Radish'), ready('Leek')];
      await render(radish, leek);
      await click(button('Review'));
      vi.spyOn(service(), 'create').mockResolvedValueOnce({ ok: false, failure: 'draft-changed' });
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));
      expect(text(query('.foot [role="alert"]'))).toContain('The draft changed in another tab.');
      expect(text(create())).toBe('Create 2 crop projects');

      // Another tab creates them.
      await service().create(gardenId, service().prepare([radish, leek]));
      await until(() => url() === `/plan/${gardenId}`);
      expect(snack()).toContain('These crops were already created or removed in another tab.');
      expect(await projects()).toHaveLength(2);
    });

    it('stays with a crop being finished when the refused ones leave the draft', async () => {
      const radish = ready('Radish');
      await render(radish, row('Leek'));
      await click(button('Review'));
      vi.spyOn(service(), 'create').mockResolvedValueOnce({ ok: false, failure: 'draft-changed' });
      await click(create());
      await until(() => !!query('.foot [role="alert"]'));
      await click(button('Finish: Leek'));
      await service().removeRow(gardenId, radish.id);
      await stable();
      expect(text(query('h1'))).toBe('Leek');
      expect(url()).toBe('/');
      expect(snack()).not.toContain('already created or removed');
    });

    it('reviews in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await render(ready('Radis', { repeat: { count: 2, weeksApart: 3 } }), row('Poireau'));
      await click(button('Vérifier'));
      expect(text(query('.sum'))).toBe('2 projets de culture prêts · 1 culture à compléter');
      expect(all('.month-heading').map(text)).toEqual(['Mars 2027 1', 'Avril 2027 1']);
      expect(text(query('.project__text'))).toContain('Semis 1 sur 2');
      expect(text(create())).toBe('Créer les 2 prêts');
    });
  });

  describe('leaving', () => {
    it('discards an empty draft at once and asks with crops', async () => {
      await render();
      const discard = async () => {
        await click(button('More for Season draft'));
        await click(button('Discard draft', document.body));
      };
      await discard();
      await until(() => url() === `/plan/${gardenId}`);
      expect(dialog()).toBeNull();
      fixture.destroy();

      await render(ready('Radish'), row('Leek'));
      await discard();
      await until(() => !!dialog());
      expect(text(dialog())).toContain('Its 2 crops are deleted.');
      expectActive(button('Keep draft', dialog()!));
      await click(button('Keep draft', dialog()!));
      await until(() => !dialog());
      expect((await draft())?.rows).toHaveLength(2);

      await discard();
      await until(() => !!dialog());
      await click(button('Discard draft', dialog()!));
      await until(async () => (await draft()) === undefined);
      expect(snack()).toContain('Season draft discarded.');
      expect(TestBed.inject(SeasonFollowUp).focus()).toBe('no-draft');
    });

    it('goes back to the Plan page', async () => {
      await render(ready('Radish'));
      await click(button('Back: Plan'));
      await until(() => url() === `/plan/${gardenId}`);
      expect((await draft())?.rows).toHaveLength(1);
    });

    it('closes only the discard dialog with Back and keeps the draft', async () => {
      const { live, back } = stubBack();
      await render(ready('Radish'));
      await click(button('More for Season draft'));
      await click(button('Discard draft', document.body));
      await until(() => !!dialog());
      expect(live()).toHaveLength(1);

      await back();
      await until(() => !dialog());
      expect(live()).toHaveLength(0);
      expect(text(query('h1'))).toBe('Season draft');
      expect((await draft())?.rows).toHaveLength(1);
    });

    it('can be left again after a navigation that failed', async () => {
      await render(ready('Radish'));
      const navigate = vi
        .spyOn(TestBed.inject(Router), 'navigateByUrl')
        .mockResolvedValueOnce(false);
      await click(button('Back: Plan'));
      expect(url()).toBe('/');

      button('Back: Plan')!.click();
      button('Back: Plan')!.click();
      await until(() => url() === `/plan/${gardenId}`);
      expect(navigate).toHaveBeenCalledTimes(2);
    });

    it('goes back once on a double tap', async () => {
      const router = TestBed.inject(Router);
      // Starts listening to the history, as the application does.
      router.initialNavigation();
      await router.navigateByUrl('/plan');
      await router.navigateByUrl(`/plan/${gardenId}`);
      await router.navigateByUrl(`/plan/${gardenId}/season`);
      await render(ready('Radish'));
      const back = vi.spyOn(TestBed.inject(Location), 'back');

      const arrow = button('Back: Plan')!;
      arrow.click();
      arrow.click();
      await until(() => url() === `/plan/${gardenId}`);
      expect(back).toHaveBeenCalledTimes(1);
    });

    it('goes to the Plan page when the garden is deleted in another tab', async () => {
      await render(ready('Radish'));
      await TestBed.inject(GardenService).deleteGarden(gardenId);
      await until(() => url() === '/plan');
    });
  });
});
