import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { type FixtureOptions, previewFixture } from '../../../../test/catalog-preview-fixture';
import { AppLanguage } from '../../localization/app-language';
import { TaskPersistence } from '../../persistence/features/task-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { CatalogPreviewService } from '../catalog-preview/catalog-preview-service';
import { type LastFrost } from '../garden';
import { GardenService } from '../garden/garden-service';
import { type PlantName } from '../planting';
import { type SeasonDraft, type SeasonRow } from '../season-draft';
import { type SpaceSun } from '../space';
import { SpaceService } from '../space/space-service';
import { Season } from './season';
import { SeasonService } from './season-service';

const day = (value: string) => value as LocalDate;
const march: LastFrost = { kind: 'date', month: 3, day: 6, origin: 'gardener' };
const april: LastFrost = { kind: 'date', month: 4, day: 10, origin: 'gardener' };
const names: Record<string, [string, string]> = {
  tomato: ['Planning tomato', 'Tomate planifiée'],
  carrot: ['Planning carrot', 'Carotte planifiée'],
  onion: ['Planning onion', 'Oignon planifié'],
  lettuce: ['Planning lettuce', 'Laitue planifiée'],
  courgette: ['Planning courgette', 'Courgette planifiée'],
  bean: ['Planning bean', 'Haricot planifié'],
  asparagus: ['Planning asparagus', 'Asperge planifiée'],
  rye: ['Planning rye', 'Seigle planifié'],
};
const crop = (key: string): PlantName => ({
  source: 'catalog',
  subjectId: `planning_${key}`,
  release: '1.0.0',
  names: { en: names[key]![0], fr: names[key]![1] },
});

describe('Filling in a season draft', () => {
  let database: HortinisDatabase;
  let fixture: ComponentFixture<Season>;
  let gardenId: HortinisUuid;
  let west: HortinisUuid;
  const wide = signal(false);

  const text = (element: Element | null | undefined) =>
    element?.textContent
      ?.replace(/⁠/g, '')
      .replace(/\s+/g, ' ')
      .replace(/ ([.,])/g, '$1')
      .trim() ?? '';
  const page = () => fixture.nativeElement as HTMLElement;
  const query = <T extends Element = HTMLElement>(selector: string, root: ParentNode = page()) =>
    root.querySelector<T>(selector);
  const all = (selector: string, root: ParentNode = page()) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector));
  const button = (name: string, root: ParentNode = page()) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name || element.getAttribute('aria-label') === name,
    );
  const dialog = () => all('mat-dialog-container', document.body).at(-1);
  const snack = () => text(all('mat-snack-bar-container', document.body).at(-1));
  const service = () => TestBed.inject(SeasonService);
  const draft = async () =>
    (await database.table('seasonDraft').get(gardenId)) as SeasonDraft | undefined;
  const saved = async (index = 0) => (await draft())?.rows[index];
  const url = () => TestBed.inject(Router).url;
  const expectActive = (element: Element | null | undefined) => {
    const name = (item: Element | null | undefined) => item?.outerHTML.slice(0, 160);
    expect(name(document.activeElement)).toBe(name(element));
  };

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

  async function click(element: HTMLElement | null | undefined): Promise<void> {
    expect(element).toBeTruthy();
    element!.click();
    await stable();
  }

  async function type(input: Element | null | undefined, value: string): Promise<void> {
    const field = input as HTMLInputElement;
    field.dispatchEvent(new FocusEvent('focusin'));
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await stable();
  }

  async function menu(item: string): Promise<void> {
    await click(button('More for Season draft'));
    await click(button(item, document.body));
  }

  const row = (key: string, fields: Partial<SeasonRow> = {}): SeasonRow => ({
    id: generateUuidV7(),
    crop: names[key] ? crop(key) : { source: 'own', name: key },
    ...fields,
  });

  async function addSpace(
    name: string,
    sun: SpaceSun | undefined,
    place?: { x: number; width: number; length: number },
  ): Promise<HortinisUuid> {
    const spaces = TestBed.inject(SpaceService);
    const created = await spaces.createSpace(gardenId, { name });
    if (!created.ok) throw new Error(created.failure);
    const { id } = created.value;
    if (place) await spaces.placeSpace(gardenId, id, { y: 0, ...place });
    if (sun) await spaces.setSun(gardenId, id, sun);
    return id;
  }

  const setFrost = (frost: LastFrost | undefined) =>
    TestBed.inject(GardenService).setLastFrost(gardenId, frost);

  async function install(options: FixtureOptions = { gardenPlanning: true }): Promise<void> {
    await TestBed.inject(CatalogPreviewService).import(
      [...previewFixture(options)].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
      })),
      new AbortController().signal,
    );
  }

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(Season);
    fixture.componentRef.setInput('gardenId', gardenId);
    await stable();
  }

  async function render(...rows: SeasonRow[]): Promise<void> {
    await install();
    if (rows.length) {
      expect(await service().addRows(gardenId, rows)).toEqual({ ok: true });
    }
    await open();
  }

  /** Fills in, going past the sheet of a first run. */
  async function fill(): Promise<void> {
    const filled = () => !query('.spin') && (!!query('.outcome') || !!snack());
    await click(query('.fill-in'));
    await until(() => !!dialog() || filled());
    const now = dialog() && button('Fill in', dialog()!);
    if (now) await click(now);
    await until(filled);
  }

  /** Clicks what opens a dialog and waits for it: Season loads its dialogs on demand. */
  async function openDialog(element: HTMLElement | null | undefined): Promise<void> {
    await click(element);
    await until(() => !!dialog());
  }

  async function openCrop(index = 0): Promise<void> {
    await click(all('.row .open')[index]);
    await stable();
  }

  const reason = (line: string) => query(`#season-${line}-line`);
  /** Opens the reason under a value and returns what it says. */
  async function why(line: string): Promise<string> {
    const head = reason(line)!;
    if (head.getAttribute('aria-expanded') === 'false') await click(head);
    return text(reason(line)!.closest('hortinis-value-reason'));
  }

  async function setUp(): Promise<void> {
    wide.set(false);
    database = new HortinisDatabase(`hortinis-season-filling-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2027, 0, 19, 9)) },
        { provide: Device, useValue: { wide } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([
          { path: 'plan/:gardenId', children: [] },
          { path: 'walk/:gardenId/:spaceId', children: [] },
          { path: 'catalog-preview', children: [] },
        ]),
      ],
    });
    gardenId = (await TestBed.inject(GardenService).createGarden({ name: 'Home' })).id;
    await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
    west = await addSpace('West bed', 'full-sun', { x: 0, width: 2, length: 4 });
    await setFrost(march);
  }

  async function cleanUp(): Promise<void> {
    vi.restoreAllMocks();
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(MatSnackBar).dismiss();
    TestBed.inject(AppLanguage).select('en');
    fixture?.destroy();
    await new Promise((resolve) => setTimeout(resolve, 10));
    database.close();
    await database.delete();
  }

  // The first page of a file takes seconds to load and compile, more on a busy machine. It is
  // opened here once, so that this time does not count for the first test.
  beforeAll(async () => {
    await setUp();
    await render();
    await cleanUp();
    TestBed.resetTestingModule();
  });
  beforeEach(setUp);
  afterEach(cleanUp);

  describe('choosing crops', () => {
    const labels = () => all('mat-checkbox', dialog()).map(text);
    const box = (name: string) =>
      all('mat-checkbox', dialog()).find((element) => text(element).startsWith(name));
    const tick = (name: string) => click(query('input', box(name)!));
    const ready = () => until(() => labels().some((label) => label.includes('Yours to plan')));

    it('adds several at once, keeps ticks through a search and marks what differs', async () => {
      await render(row('carrot'));
      button('Choose crops')!.focus();
      await click(button('Choose crops'));
      await ready();
      expectActive(query('#crop-picker-search', document.body));
      expect(labels()).toContain('Planning carrot In the draft');
      expect(labels()).toContain('Planning asparagus Yours to plan');
      expect(labels().join()).not.toContain('Planning rye');

      await tick('Planning tomato');
      await type(query('#crop-picker-search', document.body), 'RYE');
      expect(labels()).toEqual(['Planning rye Green manure']);
      await tick('Planning rye');
      expect(text(query('.chosen', dialog()))).toBe('2 chosen');
      await click(button('Clear the search', dialog()));
      expect(query<HTMLInputElement>('input', box('Planning tomato')!)!.checked).toBe(true);

      await click(button('Add 2 crops', dialog()));
      await until(async () => (await draft())?.rows.length === 3);
      const [, tomato, rye] = (await draft())!.rows;
      // Only a green manure has its method: it is always sown.
      expect(tomato).toEqual({ id: expect.any(String) as string, crop: crop('tomato') });
      expect(rye).toMatchObject({ crop: crop('rye'), start: 'sown' });
      expectActive(button('Choose crops'));
    });

    it('has the green manures in their own tab, which the arrow keys reach', async () => {
      await render();
      await click(button('Choose crops'));
      await until(() => !!button('Green manures · 2', dialog()));
      const [crops, green] = all('[role="tab"]', dialog());
      crops!.focus();
      crops!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await stable();
      expectActive(green);
      expect(green!.getAttribute('aria-selected')).toBe('true');
      expect(labels()).toEqual(['Planning clover', 'Planning rye']);
    });

    it('offers what is not in the catalog as an own name', async () => {
      await render();
      await click(button('Choose crops'));
      await ready();
      await type(query('#crop-picker-search', document.body), 'Purple pod');
      expect(text(dialog())).toContain('No crop in the catalog matches “Purple pod”.');
      await click(button('Add “Purple pod” as your own name', dialog()));
      await until(async () => !!(await saved()));
      expect((await saved())?.crop).toEqual({ source: 'own', name: 'Purple pod' });
    });

    it('adds nothing when it is closed, and says when adding fails', async () => {
      await render();
      await click(button('Choose crops'));
      await ready();
      await tick('Planning bean');
      await click(button('Close', dialog()));
      expect(await draft()).toBeUndefined();

      await click(button('Choose crops'));
      await ready();
      await tick('Planning bean');
      vi.spyOn(service(), 'addRows').mockRejectedValueOnce(new Error('full'));
      await click(button('Add 1 crop', dialog()));
      expect(snack()).toContain('Could not add the crops.');
    });

    it('goes on to add one crop by its name', async () => {
      await render();
      await click(button('Add one crop by name'));
      expect(text(query('h1'))).toBe('New crop');
      expect(all('[data-field="start"] [aria-checked="true"]')).toEqual([]);
    });

    it('reads in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await render(row('carrot'));
      await click(button('Choisir des cultures'));
      await until(() => labels().includes('Asperge planifiée À vous de planifier'));
      expect(labels()).toContain('Carotte planifiée Dans le brouillon');
      await tick('Tomate planifiée');
      expect(button('Ajouter 1 culture', dialog())).toBeDefined();
      await type(query('#crop-picker-search', document.body), 'Pois bleu');
      expect(text(dialog())).toContain(
        'Aucune culture du catalogue ne correspond à « Pois bleu ».',
      );
    });
  });

  describe('before the first run', () => {
    it('says what is missing once, and never requires it', async () => {
      await setFrost(undefined);
      await addSpace('Patio', undefined, { x: 3, width: 1, length: 1 });
      await addSpace('Herbs', undefined);
      await render(row('bean'));
      await openDialog(query('.fill-in'));
      expect(text(dialog())).toContain('Last spring frost Not set.');
      expect(text(dialog())).toContain('Not known for 1 of 2 spaces on the plan.');
      expect(text(dialog())).toContain('2 of 3. The others won’t be chosen');
      await click(button('Cancel', dialog()));
      expect((await saved())?.filled).toBeUndefined();

      await fill();
      expect((await saved())?.filled).toBeDefined();
      await click(query('.fill-in'));
      expect(dialog()).toBeUndefined();
    });

    it('takes the frost date from the sheet, which stays open', async () => {
      await setFrost(undefined);
      await render(row('bean'));
      await openDialog(query('.fill-in'));
      await setFrost(march);
      await until(() => !text(dialog()).includes('Last spring frost'));
      await click(button('Fill in', dialog()));
      await until(async () => (await saved())?.filled?.dates?.rule === 'shared');
    });

    it('starts at once when nothing is missing, and shows empty values quietly before', async () => {
      await render(row('bean'));
      expect(text(query('.needs--quiet'))).toBe('Still needed: space, Sow or Plant, dates');
      expect(query('.fill-in')!.getAttribute('aria-label')).toBe('Fill in the draft');
      await click(query('.fill-in'));
      expect(dialog()).toBeUndefined();
      await until(() => !!query('.outcome'));
    });

    it('goes to the Plan page to place spaces', async () => {
      await setFrost(undefined);
      await addSpace('Herbs', undefined);
      await render(row('bean'));
      await openDialog(query('.fill-in'));
      await click(button('Open: Spaces on the plan', dialog()));
      await until(() => url() === `/plan/${gardenId}`);
    });
  });

  describe('a run', () => {
    it('fills in what is empty, sums it up and is undone', async () => {
      await render(
        row('tomato', { entry: { kind: 'count', amount: 4 } }),
        row('asparagus'),
        row('Purple pod', { entry: { kind: 'count', amount: 40 } }),
        row('onion'),
      );
      await fill();

      expectActive(query('.outcome'));
      expect(text(query('.outcome'))).toContain('1 of 4 crops are ready to review');
      expect(text(query('.outcome'))).toContain(
        '3 empty values filled in. 3 crops still need you.',
      );
      expect(all('.row .text').map(text)).toEqual([
        'Planning tomato Plant · 15–29 May · West bed 4 plants about 2 m² Filled in: space, Sow or Plant, dates',
        expect.stringContaining('Not planned automatically: yours to place') as string,
        expect.stringContaining('Your own name: not in the catalog') as string,
        expect.stringContaining('Sown or planted: yours to choose') as string,
      ]);
      expect(query('.needs--quiet')).toBeNull();

      await click(button('Undo filling in'));
      await until(() => !query('.outcome'));
      expect(snack()).toContain('Filling in undone.');
      expect(await saved()).toMatchObject({ entry: { kind: 'count', amount: 4 } });
      expect((await saved())?.dates).toBeUndefined();
      expectActive(query('.fill-in'));
    });

    it('keeps a value edited since when it is undone', async () => {
      await render(row('bean'));
      await fill();
      await openCrop();
      expect(text(reason('amount'))).toContain('Filled in');
      await type(query('[data-field="amount"] input[inputmode="decimal"]'), '3');
      await until(async () => !(await saved())?.filled?.entry);
      expect(text(reason('amount'))).toBe('You entered. Filling in again keeps it.');
      await click(button('Done'));
      await click(button('Undo filling in'));
      await until(async () => !(await saved())?.filled);
      expect(await saved()).toMatchObject({ entry: { kind: 'area', squareMetres: 3 } });
      expect((await saved())?.spaceId).toBeUndefined();
    });

    it('saves what is waiting first', async () => {
      await render(row('bean'));
      wide.set(true);
      await stable();
      await until(() => !!query('[data-field="amount"] input'));
      const field = query<HTMLInputElement>('[data-field="amount"] input')!;
      field.value = '30';
      field.dispatchEvent(new Event('input'));
      query('.fill-in')!.click();
      await until(() => !!query('.outcome'));
      expect((await saved())?.entry).toEqual({ kind: 'count', amount: 30 });
      expect((await saved())?.filled).toMatchObject({ space: {}, dates: {} });
    });

    it('says when there is nothing new', async () => {
      await render(row('asparagus'));
      await fill();
      TestBed.inject(MatSnackBar).dismiss();
      await fill();
      expect(snack()).toContain('Nothing new to fill in. 1 crop still needs you.');
    });

    it('says it failed, changes nothing and tries again', async () => {
      await render(row('bean'));
      vi.spyOn(service(), 'fill').mockRejectedValueOnce(new Error('full'));
      await fill();
      expect(query('.outcome')!.getAttribute('role')).toBe('alert');
      expect(text(query('.outcome'))).toContain('Nothing was changed.');
      expect((await saved())?.filled).toBeUndefined();
      await click(button('Try again'));
      await until(async () => !!(await saved())?.filled);
    });

    it('says when another tab changed the draft', async () => {
      await render(row('bean'));
      vi.spyOn(service(), 'fill').mockResolvedValueOnce({ ok: false, failure: 'draft-changed' });
      await fill();
      expect(text(query('.outcome'))).toContain('changed in another tab');
    });

    it('takes Undo away once another tab filled in or cleared since', async () => {
      await render(row('bean'));
      await fill();
      await service().clearFilled(gardenId);
      await stable();
      await click(button('Undo filling in'));
      await until(() => text(query('.outcome')).includes('can’t be undone any more'));
      expect(button('Undo filling in')).toBeUndefined();
      expectActive(query('.outcome'));
    });

    it('cannot run without a catalog, and leads to the plant catalog page', async () => {
      await service().addRow(gardenId, row('Purple pod'));
      await open();
      expect(query('.fill-in')!.getAttribute('aria-disabled')).toBe('true');
      expect(text(query('.no-catalog'))).toContain('No plant catalog is installed');
      await click(button('Open the plant catalog'));
      await until(() => url() === '/catalog-preview');
    });

    it('does nothing when Fill in is tapped without a catalog', async () => {
      await setFrost(undefined);
      await service().addRow(gardenId, row('Purple pod'));
      const run = vi.spyOn(service(), 'fill');
      for (const wider of [false, true]) {
        wide.set(wider);
        await open();
        await click(query('.fill-in'));
        expect(dialog()).toBeUndefined();
        fixture.destroy();
      }
      expect(run).not.toHaveBeenCalled();
    });

    it('is a first run although it changes the numbers a repeat starts with', async () => {
      const dates = { start: day('2027-04-15'), end: day('2027-05-05') };
      await render(row('bean', { dates }));
      await openCrop();
      await click(query('#season-repeat-label')!.closest('.repeat')!.querySelector('button'));
      await until(async () => !!(await saved())?.repeat);
      await click(button('Done'));
      await fill();
      expect((await saved())?.repeat).toEqual({ count: 2, weeksApart: 3 });
      expect(text(query('.outcome'))).toContain('1 of 1 crop is ready to review');
      expect(query('.mark--moved')).toBeNull();
    });

    it.each([false, true])(
      'has no summary for an empty draft, and again once its crop is back (desktop: %s)',
      async (wider) => {
        wide.set(wider);
        await render(row('bean'));
        await fill();
        await click(button('More for Planning bean'));
        await click(button('Remove from the draft', document.body));
        await until(() => all('[data-row]').length === 0);
        expect(query('.outcome')).toBeNull();
        await click(button('Undo', document.body));
        await until(() => text(query('.outcome')).startsWith('1 of 1 crop'));
      },
    );

    it('removes every filled value from the menu, with Undo', async () => {
      await render(row('bean'), row('carrot', { entry: { kind: 'area', squareMetres: 1 } }));
      await fill();
      const filled = await draft();
      await menu('Remove filled-in values');
      await until(async () => !(await saved())?.dates);
      expect(snack()).toMatch(/^7 filled-in values removed\. Your own values are still here\./);
      expect(await saved(1)).toMatchObject({ entry: { kind: 'area', squareMetres: 1 } });
      expect(query('.outcome')).toBeNull();
      await click(button('Undo', document.body));
      await until(async () => !!(await saved())?.dates);
      expect((await draft())?.rows).toEqual(filled?.rows);
    });
  });

  describe('why', () => {
    it('explains dates with both windows, one sentence and the catalog sources', async () => {
      await render(row('tomato'));
      await fill();
      await openCrop();
      expect(reason('dates')!.getAttribute('aria-expanded')).toBe('false');
      expect(text(reason('dates'))).toBe(
        'Dates: Filled in · Frost date, Catalog, Hortinis’s own rule',
      );
      const dates = await why('dates');
      expect(query('.bars')!.getAttribute('aria-label')).toBe(
        'Counted from your last frost, 13 March – 29 May. Catalog calendar, 15 May – 15 June. ' +
          'Both agree: filled in, 15–29 May.',
      );
      expect(dates).toContain('7 to 84 days after 6 March.');
      expect(dates).toContain('6 March is an average last frost, not a safe date.');
      expect(dates).toContain('Bordeaux, France');
      expect(dates).toContain('Catalog 1.0.0');
      expect(query('[data-field="dates"] [role="group"]')!.getAttribute('aria-describedby')).toBe(
        'season-dates-line',
      );
      expect(await why('start')).toContain('The catalog’s usual way for this crop is planting');
      expect(await why('space')).toContain(
        'West bed: full sun. West bed has 8 m² free from 15 May.',
      );
      expect(await why('amount')).toContain('No other crop shares it.');
    });

    it('says when only the calendar or only the frost dates are used', async () => {
      await setFrost({ kind: 'none', origin: 'gardener' });
      await render(row('bean'));
      await fill();
      await openCrop();
      expect(await why('dates')).toContain('There is no spring frost here');
      fixture.destroy();
      await setFrost(march);
      await service().addRow(gardenId, row('lettuce'));
      await open();
      await fill();
      await openCrop(1);
      expect(await why('dates')).toContain(
        'The catalog has no planting calendar for Planning lettuce, so the frost dates are used alone.',
      );
    });

    it('offers to set the frost date when dates went without one', async () => {
      await setFrost(undefined);
      await render(row('bean'));
      await fill();
      await openCrop();
      expect(await why('dates')).toContain('No frost date is set');
      await click(button('Set', reason('dates')!.closest('.why')!));
      await until(() => text(dialog()).includes('Last spring frost'));
    });

    it('keeps filled values of a changed crop without their reasons', async () => {
      await render(row('tomato'));
      await fill();
      const { ...first } = (await saved())!;
      await service().changeRow(gardenId, {
        ...first,
        crop: crop('bean'),
        reasonsFor: { crop: crop('tomato') },
      });
      await until(() => text(query('.row .name')).startsWith('Planning bean'));
      await openCrop();
      expect(await why('dates')).toContain('Filled in for Planning tomato. Fill in again');
      expect(query('.bars')).toBeNull();
    });

    it('reads in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await render(row('tomato'), row('onion'));
      await click(query('.fill-in'));
      await until(() => !!query('.outcome'));
      expect(text(query('.outcome h2'))).toBe('Cultures prêtes à vérifier : 1 sur 2');
      expect(text(query('.row .text'))).toContain(
        'Rempli : espace, Semer ou Planter, dates, surface',
      );
      await openCrop();
      expect(await why('dates')).toContain('7 à 84 jours après le 6 mars.');
      expect(await why('space')).toContain('West bed : plein soleil.');
    });

    it('follows a language switch and changes no value', async () => {
      await render(row('tomato'));
      await fill();
      const before = await draft();
      await openCrop();
      expect(await why('dates')).toContain('7 to 84 days after 6 March.');
      TestBed.inject(AppLanguage).select('fr');
      await stable();
      expect(await why('dates')).toContain('7 à 84 jours après le 6 mars.');
      expect(text(reason('space'))).toContain('Rempli');
      expect(await draft()).toEqual(before);
    });

    it('keeps the values of a replaced catalog, whose reasons return with it', async () => {
      const gone = 'The installed catalog no longer has the source of this value.';
      await render(row('tomato'));
      await fill();
      const before = await draft();
      await openCrop();
      await install({ version: '2.0.0' });
      await until(async () => (await why('dates')).includes(gone));
      expect(await why('start')).toContain(gone);
      expect(await draft()).toEqual(before);

      await TestBed.inject(CatalogPreviewService).rollback();
      await until(async () => (await why('dates')).includes('7 to 84 days after 6 March.'));
      expect(await why('start')).not.toContain(gone);
    });
  });

  describe('Sow or Plant', () => {
    it('is not chosen for a new crop, and names the usual way', async () => {
      await render(row('tomato'), row('onion'));
      await openCrop();
      expect(all('[data-field="start"] [aria-checked="true"]')).toEqual([]);
      await until(() => text(query('.usual')) === 'Usually planted · Catalog');
      await click(button('Done'));
      await openCrop(1);
      await until(() => text(query('.usual')).startsWith('The catalog has both ways'));
    });
  });

  describe('a crop that fits nowhere', () => {
    const big = () => row('tomato', { entry: { kind: 'count', amount: 40 } });

    it('stays empty with every space’s problem, then takes the one chosen anyway', async () => {
      const north = await addSpace('North bed', 'partial-shade', { x: 3, width: 2, length: 3 });
      await addSpace('Herbs', undefined);
      await render(big());
      await fill();
      expect(text(query('.row .text'))).toContain('No sunny space has 20 m² free from 15 May.');
      await openCrop();
      const empty = await why('space');
      expect(empty).toContain('Left empty · No sunny space has 20 m² free from 15 May.');
      expect(empty).toContain('West bed At most 8 m² free, needs 20 m²');
      expect(empty).toContain(
        'North bed Partial shade, needs full sun. At most 6 m² free, needs 20 m²',
      );
      expect(empty).toContain('Herbs Not on the plan, size not known. Sun not known');

      await openDialog(button('Choose a space anyway'));
      expect(text(dialog())).toContain(
        'Planning tomato needs 20 m² in full sun from 15 May to about',
      );
      await click(all('.space', dialog()).find((item) => text(item).startsWith('North')));
      await until(async () => (await saved())?.spaceId === north);
      expect((await saved())?.filled).not.toHaveProperty('space');
      expect(text(reason('space'))).toContain('You entered');
      expect(text(query('hortinis-season-crop'))).toContain(
        'North bed: partial shade, needs full sun, at most 6 m² free, needs 20 m². Your choice.',
      );
      expectActive(query('[data-field="space"] mat-select'));

      await click(button('Done'));
      expect(query('.needs')).toBeNull();
      await click(query('.fill-in'));
      await stable();
      expect((await saved())?.spaceId).toBe(north);
    });

    it('drops the reason the space was empty once one is chosen anyway', async () => {
      await render(big());
      await fill();
      expect((await saved())?.left).toHaveProperty('space', 'none-fits');
      await openCrop();
      await openDialog(button('Choose a space anyway'));
      await click(query('.space', dialog()));
      await until(async () => (await saved())?.spaceId === west);
      expect((await saved())?.left ?? {}).not.toHaveProperty('space');
    });

    it('leaves the amount empty where nothing is left to share', async () => {
      await render(
        row('tomato', { spaceId: west, entry: { kind: 'whole-space' } }),
        row('courgette', { dates: { start: day('2027-06-01'), end: day('2027-06-10') } }),
      );
      await fill();
      await openCrop(1);
      expect(await why('space')).toContain(
        'Hortinis’s own rule Planning tomato: planted by 29 May',
      );
      await openDialog(button('Choose a space anyway'));
      await click(query('.space', dialog()));
      await until(async () => (await saved(1))?.spaceId === west);
      expect(text(query('[data-field="amount"]'))).toContain(
        'West bed has no free area left to share',
      );
      expect((await saved(1))?.entry).toBeUndefined();
    });

    it('reviews and creates a crop placed anyway', async () => {
      await render(big());
      await fill();
      await openCrop();
      await openDialog(button('Choose a space anyway'));
      await click(query('.space', dialog()));
      await click(button('Done'));
      await click(button('Review'));
      expect(text(query('.project__text'))).toContain('West bed: at most 8 m² free, needs 20 m²');
      await click(button('Create 1 crop project'));
      await until(() => url() === `/plan/${gardenId}`);
    });
  });

  describe('a second run', () => {
    it('shows what changed, with the old area', async () => {
      await render(row('bean'));
      await fill();
      expect((await saved())?.entry).toEqual({ kind: 'area', squareMetres: 8 });
      await service().addRow(
        gardenId,
        row('carrot', { spaceId: west, entry: { kind: 'area', squareMetres: 5 } }),
      );
      await until(() => all('.row').length === 2);
      await fill();
      await until(() => text(query('.outcome')).startsWith('Filled in again'));
      expect(text(query('.mark--moved'))).toBe('Changed just now: area 8 m² → 3 m²');

      wide.set(true);
      await stable();
      expect(text(query('tbody tr'))).toContain('was 8 m²');
    });

    it('names a corrected frost date, and keeps the dates or fills in again', async () => {
      await render(row('bean'), row('Purple pod'));
      await fill();
      await setFrost(april);
      await until(() => !!query('.outcome--frost'));
      expect(text(query('.outcome--frost'))).toContain('Your last frost date is now 10 April');
      expect(text(query('.outcome--frost'))).toContain('1 crop has dates filled in with 6 March.');
      expect(text(query('.mark--moved'))).toBe('Dates from the old frost date');
      const before = (await saved())?.dates;
      await click(button('Keep as they are'));
      expect(query('.outcome--frost')).toBeNull();
      expect((await saved())?.dates).toEqual(before);
      expectActive(query('.fill-in'));

      await setFrost({ kind: 'none', origin: 'gardener' });
      await until(() => text(query('.outcome--frost')).startsWith('Your garden now has no spring'));
      await click(button('Fill in again'));
      await until(async () => (await saved())?.filled?.dates?.rule === 'calendar');
      await until(() => !query('.outcome--frost'));
    });
  });

  describe('repeats, green manures and crops left to the gardener', () => {
    it('starts a repeat with its numbers, which a run then works out', async () => {
      await render(row('bean'));
      await fill();
      await openCrop();
      await click(query('#season-repeat-label')!.closest('.repeat')!.querySelector('button'));
      await until(async () => !!(await saved())?.repeat);
      expect(await why('repeat')).toContain('Starting numbers.');
      await click(button('Done'));
      await fill();
      await openCrop();
      const repeat = await why('repeat');
      expect(repeat).toContain(
        'Suggested: 3 weeks apart, because one sowing is picked for 2–3 weeks.',
      );
      expect(repeat).toContain('2 sowings fit between 15 April and 26 May.');
      expect(await why('dates')).toContain('These days are split between the sowings.');
      expect(await why('amount')).toContain('8 m² free, shared equally by 2 crops.');
    });

    it('places a green manure between two crops, by area only', async () => {
      const dates = { start: day('2028-06-01'), end: day('2028-06-15') };
      await render(
        row('bean', { spaceId: west }),
        row('tomato', { spaceId: west, start: 'planted', dates }),
        row('rye'),
      );
      await until(async () => (await saved(2))?.start === 'sown');
      await fill();
      expect(text(all('.row .text')[2])).toContain('Must be free again by 31 May 2028');
      await openCrop(2);
      const between = text(query('[data-field="between"]'));
      expect(between).toContain('Before Planning bean Finished by about');
      expect(between).toContain('Dig in before heading, by 30 April 2028');
      expect(between).toContain('Then Planning tomato Planned from 1 June 2028');
      expect(query('[data-field="start"]')).toBeNull();
      expect(query('#season-repeat-label')).toBeNull();
      expect(text(query('[data-field="amount"]'))).toContain('planned by area only');
      expect(await why('dates')).toContain('Sowing dates: 1 September – 15 November.');
    });

    it('drops the repeat of a crop that becomes a green manure', async () => {
      const dates = { start: day('2027-04-15'), end: day('2027-04-30') };
      await render(
        row('bean', { spaceId: west, start: 'sown', dates, repeat: { count: 3, weeksApart: 2 } }),
      );
      const { repeat, ...once } = (await saved())!;
      expect(repeat).toBeDefined();
      await service().changeRow(gardenId, { ...once, repeat, crop: crop('rye') });
      await until(async () => !(await saved())?.repeat);
      expect(await saved()).toMatchObject({ dates, start: 'sown' });
    });

    it('leaves no reason of what a crop lost when it became a green manure', async () => {
      const dates = { start: day('2027-05-15'), end: day('2027-05-29') };
      await render(row('tomato', { dates, repeat: { count: 2, weeksApart: 2 } }));
      const typed = (await saved())!;
      const filled: SeasonRow = {
        ...typed,
        start: 'planted',
        filled: {
          start: { factId: 'planning_tomato_default_spacing_4' },
          repeat: { factId: 'picking' },
        },
        left: { repeat: 'too-short' },
      };
      await service().changeRow(gardenId, {
        ...filled,
        crop: crop('rye'),
        reasonsFor: { crop: crop('tomato') },
      });
      await until(async () => (await saved())?.start === 'sown');
      expect(await saved()).toEqual({ id: typed.id, crop: crop('rye'), start: 'sown', dates });
      expect(text(query('.row .text'))).not.toContain('Filled in');
    });

    it.each([
      ['bean', { count: 5, weeksApart: 2 }, '5 sowings, 2 weeks apart, don’t fit in these dates.'],
      [
        'tomato',
        { count: 4, weeksApart: 2 },
        '4 plantings, 2 weeks apart, don’t fit in these dates.',
      ],
      ['bean', { count: 2, weeksApart: 12 }, 'Fewer than two sowings fit in these dates.'],
    ])('says which numbers of the gardener do not fit, for %s: %o', async (key, repeat, wanted) => {
      await render(row(key));
      await fill();
      // The gardener's own numbers, for dates that stay filled in.
      await service().changeRow(gardenId, { ...(await saved())!, repeat });
      await fill();
      await openCrop();
      expect((await saved())?.left).toEqual({ repeat: 'too-short' });
      const box = () => text(query('#season-repeat-label')!.closest('section'));
      expect(box()).toContain(wanted);
      expect(box()).toContain('You entered');
      expect(box()).not.toContain('Left empty');
    });

    it('says the same in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      const repeat = { count: 5, weeksApart: 2 };
      await render(row('bean'));
      await click(query('.fill-in'));
      await until(() => !!query('.outcome'));
      await service().changeRow(gardenId, { ...(await saved())!, repeat });
      await click(query('.fill-in'));
      await until(async () => (await saved())?.left?.repeat === 'too-short');
      await openCrop();
      expect(text(query('#season-repeat-label')!.closest('section'))).toContain(
        '5 semis, à 2 semaines d’intervalle : trop long pour ces dates.',
      );
    });

    it('says why perennials and own names are not filled in', async () => {
      await render(row('asparagus'), row('Purple pod'));
      await openCrop();
      await until(() => text(query('.info')).startsWith('Perennials, fruit trees and flowers'));
      await click(button('Done'));
      await openCrop(1);
      await until(() => text(query('.info')).startsWith('“Purple pod” is your own name.'));
    });
  });

  describe('own seedlings', () => {
    const tasks = () => database.table('task').toArray();

    async function reviewed(): Promise<void> {
      await render(row('tomato', { spaceId: west }));
      await fill();
      await openCrop();
      await click(query('[data-field="seedlings"] button[role="switch"]'));
      await until(async () => !!(await saved())?.seedlings);
      expect(text(query('[data-field="seedlings"]'))).toContain(
        'Sow Planning tomato indoors Due 1 March · until 15 April',
      );
      expect(await why('seedlings')).toContain('They never agree, so the later one is filled in');
      await click(button('Done'));
      expect(text(query('.row .text'))).toContain('Own seedlings: sow indoors 1 March – 15 April');
      await click(button('Review'));
    }

    it('adds one task with the projects and takes it back with Undo', async () => {
      await reviewed();
      expect(text(query('.sum'))).toBe('1 crop project from 1 crop · 1 task');
      expect(text(query('.tasks'))).toBe(
        '1 task will be added Sow Planning tomato indoors Due 1 March · until 15 April',
      );
      expect(text(query('.check--filled'))).toContain('1 crop has values Hortinis filled in.');
      await click(query('.create'));
      await until(() => url() === `/plan/${gardenId}`);
      expect(snack()).toContain('1 crop project and 1 task created.');
      expect(await tasks()).toMatchObject([
        { title: 'Sow Planning tomato indoors', due: '2027-03-01', until: '2027-04-15' },
      ]);

      await click(button('Undo', document.body));
      await until(async () => !!(await saved()));
      expect(await tasks()).toEqual([]);
      expect(snack()).toContain('1 crop project and 1 task removed.');
      expect((await saved())?.filled).toBeDefined();
    });

    it('keeps the task once it is done', async () => {
      await reviewed();
      await click(query('.create'));
      await until(() => url() === `/plan/${gardenId}`);
      const [task] = (await tasks()) as { id: HortinisUuid }[];
      await TestBed.inject(TaskPersistence).complete(gardenId, task!.id, day('2027-01-19'));
      await click(button('Undo', document.body));
      await until(async () => !!(await saved()));
      expect(snack()).toContain('The task you marked done stays.');
      expect(await tasks()).toHaveLength(1);
    });

    it('adds none once the indoor dates are over, and says so', async () => {
      await render(
        row('tomato', {
          spaceId: west,
          start: 'planted',
          dates: { start: day('2027-01-20'), end: day('2027-01-25') },
          seedlings: true,
        }),
      );
      await click(button('Review'));
      await until(() => text(query('.body')).includes('indoor sowing dates are over'));
      expect(query('.tasks')).toBeNull();
      await click(query('.create'));
      await until(() => url() === `/plan/${gardenId}`);
      expect(await tasks()).toEqual([]);
    });

    it('reviews in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await render(
        row('tomato', {
          spaceId: west,
          start: 'planted',
          dates: { start: day('2027-05-15'), end: day('2027-05-29') },
          seedlings: true,
        }),
        row('onion'),
      );
      await click(button('Vérifier'));
      await until(() => !!query('.tasks'));
      expect(text(query('.sum'))).toBe(
        '1 projet de culture prêt · 1 tâche · 1 culture à compléter',
      );
      expect(text(query('.tasks'))).toContain('Semer à l’abri : Tomate planifiée');
    });
  });

  it('marks filled, entered and estimated values apart in the table, and crosses 760 px', async () => {
    wide.set(true);
    await render(row('tomato', { entry: { kind: 'count', amount: 4 } }), row('bean'));
    await fill();
    const cells = () => all('td', all('tbody tr')[0]).map(text);
    expect(cells().slice(0, 4)).toEqual([
      'Filled in: West bed 8 m²',
      'Filled in: 15–29 May Plant',
      'You entered: 4 4 plants',
      'Estimate: 2 m² ≈ 2 m²',
    ]);
    expect(text(all('td', all('tbody tr')[1])[3])).toMatch(/^Filled in: /);

    await click(all('td', all('tbody tr')[0])[1]);
    const dates = await why('dates');
    wide.set(false);
    await stable();
    expect(text(query('h1'))).toBe('Planning tomato');
    expect(text(reason('dates')!.closest('hortinis-value-reason'))).toBe(dates);
    wide.set(true);
    await stable();
    expect(all('tr[data-row]')).toHaveLength(2);
    expect(query('.outcome')).not.toBeNull();
  });
});
