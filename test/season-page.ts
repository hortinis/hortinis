import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { type FixtureOptions, previewFixture } from './catalog-preview-fixture';
import { AppLanguage } from '../src/app/localization/app-language';
import { HortinisDatabase } from '../src/app/persistence/hortinis-database';
import { CLOCK, fixedClock } from '../src/app/utils/clock';
import { Device } from '../src/app/utils/device';
import { type LocalDate } from '../src/app/utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../src/app/utils/uuid-v7';
import { CatalogPreviewService } from '../src/app/features/catalog-preview/catalog-preview-service';
import { GardenService } from '../src/app/features/garden/garden-service';
import { type PlantName } from '../src/app/features/planting';
import { type SeasonDraft, type SeasonRow } from '../src/app/features/season-draft';
import { SpaceService } from '../src/app/features/space/space-service';
import { Season } from '../src/app/features/season/season';
import { SeasonService } from '../src/app/features/season/season-service';

export const day = (value: string) => value as LocalDate;
export const dates = { start: day('2027-03-15'), end: day('2027-03-28') };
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

/**
 * The season page of a garden with one placed space, for its specs: opens it on stored rows, reads
 * it and drives it. It registers its own setup and cleanup, so call it inside `describe`. Read
 * `gardenId`, `bed`, `fixture` and `database` from the result: each test sets them anew.
 */
export function seasonPage() {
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

  /** Opens the page without waiting for it. */
  function createPage(): void {
    fixture = TestBed.createComponent(Season);
    fixture.componentRef.setInput('gardenId', gardenId);
  }

  /** Stores the rows, then opens the page. */
  async function render(...rows: SeasonRow[]): Promise<void> {
    for (const item of rows) {
      expect(await service().addRow(gardenId, item)).toEqual({ ok: true });
    }
    createPage();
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

  async function setUp(): Promise<void> {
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
  }

  async function cleanUp(): Promise<void> {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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
    await install();
    await render();
    await cleanUp();
    TestBed.resetTestingModule();
  });
  beforeEach(setUp);
  afterEach(cleanUp);

  return {
    get gardenId() {
      return gardenId;
    },
    get bed() {
      return bed;
    },
    get fixture() {
      return fixture;
    },
    get database() {
      return database;
    },
    wide,
    text,
    page,
    query,
    all,
    button,
    dialog,
    snack,
    service,
    draft,
    projects,
    active,
    expectActive,
    url,
    stable,
    until,
    row,
    ready,
    createPage,
    render,
    type,
    click,
    press,
    toggle,
    install,
    pickDay,
    stubBack,
    amount,
    lines,
    saved,
  };
}
