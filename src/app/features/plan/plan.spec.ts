import 'fake-indexeddb/auto';
import { ApplicationRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { provideRouter, Router } from '@angular/router';
import { AppLanguage } from '../../localization/app-language';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { Notices } from '../app-shell/notices';
import { type LastFrost } from '../garden';
import { GardenService } from '../garden/garden-service';
import { GuideDialogs } from '../guide/guide-dialogs';
import { type Rectangle, type Space } from '../space';
import { PlantingService } from '../planting/planting-service';
import { type SeasonRow } from '../season-draft';
import { SeasonFollowUp } from '../season/season-follow-up';
import { SeasonService } from '../season/season-service';
import { SpaceService } from '../space/space-service';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { type CropProjectInput } from '../crop-project';
import { CropProjectService } from './crop-project-service';
import { ProjectDialogs } from './project-dialogs';
import { Plan } from './plan';

describe('Plan', () => {
  let database: HortinisDatabase;
  let fixture: ComponentFixture<Plan>;
  let gardenId: HortinisUuid;
  const ids = new Map<string, HortinisUuid>();
  const wide = signal(false);

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const page = () => fixture.nativeElement as HTMLElement;
  const query = <T extends Element = HTMLElement>(selector: string) =>
    page().querySelector<T>(selector);
  const all = (selector: string) => Array.from(page().querySelectorAll<HTMLElement>(selector));
  const button = (name: string, root: ParentNode = page()) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (element) => text(element) === name,
    );
  const rows = () => all('[data-space-row]');
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container');

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** Waits for a condition that depends on a lazy dialog or an IndexedDB write. */
  async function until(condition: () => boolean | Promise<boolean>): Promise<void> {
    for (let index = 0; index < 50 && !(await condition()); index++) {
      await stable();
    }
  }

  /** `null` opens the page without a garden in its URL. */
  async function render(id: HortinisUuid | null = gardenId): Promise<void> {
    fixture = TestBed.createComponent(Plan);
    fixture.componentRef.setInput('gardenId', id ?? undefined);
    await stable();
  }

  async function addSpaces(...names: string[]): Promise<void> {
    for (const name of names) {
      const created = await TestBed.inject(SpaceService).createSpace(gardenId, { name });
      if (!created.ok) throw new Error(created.failure);
      ids.set(name, created.value.id);
    }
  }

  async function place(name: string, rectangle: Rectangle): Promise<void> {
    const result = await TestBed.inject(SpaceService).placeSpace(
      gardenId,
      ids.get(name)!,
      rectangle,
    );
    if (!result.ok) throw new Error(result.failure);
  }

  async function type(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  function key(target: Element, key: string, options: KeyboardEventInit = {}): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...options }));
  }

  beforeEach(async () => {
    wide.set(false);
    ids.clear();
    database = new HortinisDatabase(`hortinis-plan-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 4, 12, 10)) },
        { provide: Device, useValue: { wide } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([
          { path: 'plan', children: [] },
          { path: 'plan/:gardenId/season', children: [] },
          { path: 'walk/:gardenId/:spaceId', children: [] },
        ]),
      ],
    });
    gardenId = (await TestBed.inject(GardenService).createGarden({ name: 'Home' })).id;
    await TestBed.inject(SpaceService).setCurrentGarden(gardenId);
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
    fixture?.destroy();
    database.close();
    await database.delete();
  });

  describe('empty states', () => {
    it('asks for the garden size, refuses an empty one and saves a French decimal comma', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await addSpaces('Carré nord');
      await render();

      expect(text(query('h1'))).toBe('Plan');
      expect(text(query('.size-empty h2'))).toBe('Quelle taille fait le jardin ?');
      expect(query('hortinis-garden-plan')).toBeNull();
      // Without a size, the spaces are listed but cannot be put on the plan yet.
      expect(rows().map((row) => text(row.querySelector('.row__name')))).toEqual(['Carré nord']);
      expect(button('Placer sur le plan')).toBeUndefined();

      button('Enregistrer la taille')!.click();
      await stable();
      expect(all('mat-error').map(text)).toEqual([
        'Saisissez une largeur supérieure à 0, par exemple 12,5.',
        'Saisissez une longueur supérieure à 0, par exemple 8.',
      ]);
      const [width, length] = all('.size-form input') as HTMLInputElement[];
      expect(document.activeElement).toBe(width);

      await type(width!, '12,5');
      await type(length!, '8');
      button('Enregistrer la taille')!.click();
      await stable();

      expect((await database.garden.get(gardenId))?.size).toEqual({ width: 12.5, length: 8 });
      expect(text(query('.plan-top__size'))).toBe('12,5 × 8 m');
      expect(button('Placer sur le plan')).toBeDefined();
    });

    it('offers to add the first space', async () => {
      await TestBed.inject(GardenService).setSize(gardenId, { width: 10, length: 6 });
      await render();

      expect(query('hortinis-garden-plan svg .ground')).not.toBeNull();
      expect(text(query('.no-spaces h2'))).toBe('Add a space first');
      expect(rows()).toEqual([]);
      expect(button('Add a space')).toBeDefined();
    });

    it('says no space is on the plan yet and lists every space with Put on plan', async () => {
      await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
      await addSpaces('East bed', 'Herb spiral');
      await render();

      expect(text(query('.empty-text'))).toBe('No space on the plan yet');
      expect(text(query('.plan-note'))).toBe(
        'Put a space on the plan to see where things grow. Spaces not on the plan still work in the walk.',
      );
      expect(rows().map((row) => text(row))).toEqual([
        '1 East bed Not on the plan · Sun: not known Empty Put on plan',
        '2 Herb spiral Not on the plan · Sun: not known Empty Put on plan',
      ]);
      expect(query('.undrawn-bar')).toBeNull();
    });

    it('asks to create a garden when there is none', async () => {
      await TestBed.inject(GardenService).deleteGarden(gardenId);
      await render(null);

      expect(text(query('.empty h2'))).toBe('Create your first garden');
    });
  });

  describe('the last spring frost', () => {
    const frost = () => query('.frost');
    const set = (lastFrost: LastFrost) =>
      TestBed.inject(GardenService).setLastFrost(gardenId, lastFrost);

    it('is offered under the size form of a garden without a size, and set from there', async () => {
      await render();
      expect(text(frost())).toBe('Last frost not set Set');
      const action = frost()!.querySelector('button')!;
      expect(action.ariaLabel).toBe('Set: Last spring frost');

      action.focus();
      action.click();
      await until(() => !!dialog()?.querySelector('input[type="checkbox"]'));
      dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
      await stable();
      button('Save', dialog()!)!.click();
      await until(() => !dialog() && text(frost()).startsWith('No'));

      expect((await database.garden.get(gardenId))?.lastFrost).toEqual({
        kind: 'none',
        origin: 'gardener',
      });
      expect(text(frost())).toBe('No spring frost here Change');
      expect(document.activeElement).toBe(frost()!.querySelector('button'));
    });

    it.each([false, true])('shows the date as an average under the plan, wide: %s', async (is) => {
      wide.set(is);
      await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
      await set({ kind: 'date', month: 3, day: 6, origin: 'open-meteo' });
      await render();
      expect(all('.frost').map(text)).toEqual([
        'Last frost 6 March An average, not a safe date Change',
      ]);
      expect(query('.plan-card .frost')).not.toBeNull();
    });

    it('reads in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await set({ kind: 'date', month: 3, day: 6, origin: 'gardener' });
      await render();
      expect(text(frost())).toBe(
        'Dernière gelée : 6 mars Une moyenne, pas une date sans risque Modifier',
      );
      expect(frost()!.querySelector('button')!.ariaLabel).toBe(
        'Modifier : Dernière gelée de printemps',
      );
    });
  });

  describe('the sun of the spaces', () => {
    beforeEach(async () => {
      await addSpaces('East bed', 'North bed');
      await TestBed.inject(SpaceService).setSun(gardenId, ids.get('East bed')!, 'full-sun');
    });

    it('shows in the phone rows and opens for all spaces', async () => {
      await render();
      expect(rows().map((row) => text(row.querySelector('.row__sub')))).toEqual([
        'Not on the plan · Full sun',
        'Not on the plan · Sun: not known',
      ]);
      const all = button('Sun')!;
      expect(all.ariaLabel).toBe('Sun of all spaces');
      all.focus();
      all.click();
      await until(() => dialog()?.querySelectorAll('hortinis-sun-field').length === 2);
      expect(text(dialog()!.querySelector('h2'))).toBe('Sun of your spaces');
      button('Done', dialog()!)!.click();
      await until(() => !dialog());
      expect(document.activeElement).toBe(all);
    });

    it('is set and cleared in the desktop side panel, and shows in the table', async () => {
      wide.set(true);
      await render();
      const suns = () => rows().map((row) => text(row.querySelectorAll('td')[1]));
      expect(suns()).toEqual(['Full sun', 'Not known']);
      expect(button('Sun of all spaces')).toBeDefined();

      rows()[1]!.querySelector<HTMLElement>('.row__open')!.click();
      await stable();
      const panel = query('.panel')!;
      Array.from(panel.querySelectorAll<HTMLElement>('[role="radio"]'))
        .find((radio) => text(radio) === 'Partial shade')!
        .click();
      await stable();
      expect((await database.space.get(ids.get('North bed')!))?.sun).toBe('partial-shade');
      expect(suns()).toEqual(['Full sun', 'Partial shade']);

      panel.querySelector<HTMLElement>('[aria-label="Clear the sun: North bed"]')!.click();
      await stable();
      expect((await database.space.get(ids.get('North bed')!))?.sun).toBeUndefined();
      expect(suns()).toEqual(['Full sun', 'Not known']);
    });
  });

  it('drops the failed save of a space’s sun once all spaces’ dialog saves it', async () => {
    wide.set(true);
    await addSpaces('East bed');
    const setSun = vi.spyOn(TestBed.inject(SpaceService), 'setSun');
    setSun.mockRejectedValueOnce(new Error('quota'));
    await render();
    rows()[0]!.querySelector<HTMLElement>('.row__open')!.click();
    await stable();
    const shade = (root: Element) =>
      Array.from(root.querySelectorAll<HTMLElement>('[role="radio"]')).find(
        (radio) => text(radio) === 'Shade',
      )!;
    const panel = query('.panel')!;
    shade(panel).click();
    await stable();
    expect(text(panel.querySelector('[role="alert"]'))).toBe('Could not save the sun. Try again.');

    button('Sun of all spaces')!.click();
    await until(() => !!dialog()?.querySelector('hortinis-sun-field'));
    shade(dialog()!).click();
    await stable();
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(shade(panel).ariaChecked).toBe('true');

    // A failure is not shown again on the next visit.
    setSun.mockRejectedValueOnce(new Error('quota'));
    dialog()!.querySelector<HTMLElement>('.head button')!.click();
    await stable();
    expect(panel.querySelector('[role="alert"]')).not.toBeNull();
    TestBed.inject(MatDialog).closeAll();
    fixture.destroy();
    await render();
    rows()[0]!.querySelector<HTMLElement>('.row__open')!.click();
    await stable();
    expect(query('.panel [role="alert"]')).toBeNull();
  });

  describe('with spaces on the plan', () => {
    beforeEach(async () => {
      await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
      await addSpaces('East bed', 'Patio container', 'Herb spiral', 'North bed', 'Raspberry row');
      await place('East bed', { x: 9.5, y: 0.5, width: 2, length: 7 });
      await place('Patio container', { x: 0.5, y: 6.6, width: 1.2, length: 0.8 });
      await place('North bed', { x: 0.5, y: 0.5, width: 6, length: 1.2 });
    });

    it('names the spaces not on the plan and Show moves to the first', async () => {
      await render();

      expect(all('hortinis-garden-plan g.space').map((g) => g.getAttribute('aria-label'))).toEqual([
        'Space 1: East bed, Empty',
        'Space 2: Patio container, Empty',
        'Space 4: North bed, Empty',
      ]);
      expect(text(query('.undrawn-bar__text'))).toBe(
        '2 spaces aren’t on the plan: Herb spiral and Raspberry row',
      );
      expect(text(rows()[0])).toBe('1 East bed 2 × 7 m · Sun: not known Empty Move or resize');

      button('Show')!.click();
      await stable();
      expect(document.activeElement).toBe(rows()[2]!.querySelector('.row__open'));
    });

    it('puts a space on the plan from the phone at the first free spot', async () => {
      await render();

      button('Put on plan', rows()[2]!)!.click();
      await until(() => !!dialog()?.querySelector('input'));
      const inputs = Array.from(dialog()!.querySelectorAll<HTMLInputElement>('input'));
      expect(inputs.map((input) => input.value)).toEqual(['6.5', '0', '2', '1']);

      button('Save', dialog()!)!.click();
      await until(
        () => !dialog() && document.activeElement === rows()[2]!.querySelector('.row__open'),
      );

      expect((await database.space.get(ids.get('Herb spiral')!))?.rectangle).toEqual({
        x: 6.5,
        y: 0,
        width: 2,
        length: 1,
      });
      expect(text(document.body.querySelector('.mat-mdc-snack-bar-label'))).toBe(
        'Herb spiral is on the plan.',
      );
      expect(text(query('.undrawn-bar__text'))).toBe('1 space isn’t on the plan: Raspberry row');
      expect(document.activeElement).toBe(rows()[2]!.querySelector('.row__open'));
    });

    it('opens a space in the desktop side panel', async () => {
      wide.set(true);
      await render();

      expect(text(query('.panel h2'))).toBe('Crop projects');
      query('hortinis-garden-plan g[data-space="' + ids.get('North bed') + '"]')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await stable();

      expect(text(query('.panel h2'))).toBe('North bed');
      expect(text(query('.panel .subtitle'))).toBe('On the plan · 6 × 1.2 m');
      expect(query('tr.selected th')?.textContent).toContain('North bed');

      button('Open in the walk', query('.panel')!)!.click();
      await stable();
      expect(TestBed.inject(Router).url).toBe(`/walk/${gardenId}/${ids.get('North bed')}`);
    });

    it('tells the layout while a garden size is typed, until it is emptied or saved', async () => {
      const empty = await TestBed.inject(GardenService).createGarden({ name: 'Plot' });
      await render(empty.id);
      const { planEditing } = TestBed.inject(Notices);
      const [width, length] = all('.size-form input') as HTMLInputElement[];
      expect(planEditing()?.()).toBe(false);
      await type(width!, '6');
      expect(planEditing()?.()).toBe(true);
      await type(width!, '');
      expect(planEditing()?.()).toBe(false);

      await type(width!, '6');
      await type(length!, '4');
      button('Save size')!.click();
      await until(() => !query('.size-form'));
      expect(planEditing()?.()).toBe(false);
    });

    it('tells the layout while the plan is being edited, until the page is left', async () => {
      wide.set(true);
      await render();
      const { planEditing } = TestBed.inject(Notices);
      expect(planEditing()?.()).toBe(false);
      button('Edit plan')!.click();
      await stable();
      expect(planEditing()?.()).toBe(true);
      // A phone has no Edit plan: it shows the plan again.
      wide.set(false);
      await stable();
      expect(planEditing()?.()).toBe(false);
      wide.set(true);
      fixture.destroy();
      expect(planEditing()).toBeNull();
    });

    it('moves a space with the keyboard in desktop Edit plan, and Escape cancels, then leaves', async () => {
      wide.set(true);
      await render();
      const north = ids.get('North bed')!;
      const shape = () => query<SVGGElement>(`hortinis-plan-editor g[data-space="${north}"]`)!;

      button('Edit plan')!.click();
      await stable();
      expect(text(query('.edit-bar__title'))).toBe('Edit plan · 12 × 8 m');
      expect(text(query('.inspector .panel__title'))).toBe('Not on the plan');

      // Tab reaches the space, which selects it; arrows move it and Escape drops the change.
      shape().dispatchEvent(new FocusEvent('focus'));
      await stable();
      expect(text(query('.selected__name'))).toBe('North bed');
      key(shape(), 'ArrowDown', { shiftKey: true });
      await stable();
      const fields = () => all('.selected input').map((input) => (input as HTMLInputElement).value);
      expect(fields()).toEqual(['0.5', '1.5', '6', '1.2']);

      key(shape(), 'Escape');
      await stable();
      expect(query('.selected')).toBeNull();
      expect(query('hortinis-plan-editor')).not.toBeNull();
      expect((await database.space.get(north))?.rectangle?.y).toBe(0.5);

      key(shape(), 'Escape');
      await stable();
      expect(query('hortinis-plan-editor')).toBeNull();
      expect(document.activeElement).toBe(query('[data-focus="edit-plan"]'));
    });

    it('saves a desktop change with Enter, and refuses an overlap naming the space', async () => {
      wide.set(true);
      await render();
      const north = ids.get('North bed')!;
      const shape = () => query<SVGGElement>(`hortinis-plan-editor g[data-space="${north}"]`)!;

      button('Edit plan')!.click();
      await stable();
      shape().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await stable();
      // 4 m right overlaps East bed at 9.5 m; 3 m right only touches it.
      for (let index = 0; index < 4; index++) {
        key(shape(), 'ArrowRight', { shiftKey: true });
      }
      await stable();
      expect(text(query('.selected .alert'))).toBe(
        'Overlaps East bed. Move it or make it smaller.',
      );

      key(shape(), 'Enter');
      await stable();
      expect(document.activeElement).toBe(query('.selected .alert'));
      expect((await database.space.get(north))?.rectangle?.x).toBe(0.5);

      key(shape(), 'ArrowLeft', { shiftKey: true });
      key(shape(), 'ArrowDown', { altKey: true });
      await stable();
      key(shape(), 'Enter');
      await stable();

      expect((await database.space.get(north))?.rectangle).toEqual({
        x: 3.5,
        y: 0.5,
        width: 6,
        length: 1.3,
      });
      expect(query('.selected')).toBeNull();
      expect(document.activeElement).toBe(shape());
    });

    it('draws a space not on the plan on desktop and takes another off it', async () => {
      wide.set(true);
      await render();

      button('Edit plan')!.click();
      await stable();
      const row = all('.undrawn__row').find((element) => text(element).startsWith('Raspberry'))!;
      button('Draw', row)!.click();
      await stable();
      expect(text(row.querySelector('.drawing-chip'))).toBe('Drawing Raspberry row');

      const svg = query('hortinis-plan-editor svg')!;
      // Desktop Edit plan draws the 12 m garden 282 px wide from x = 28, under a 20 px ruler.
      const metre = 282 / 12;
      const at = (type: string, x: number, y: number) =>
        svg.dispatchEvent(
          new PointerEvent(type, {
            clientX: 28 + x * metre,
            clientY: 20 + y * metre,
            bubbles: true,
            pointerId: 1,
            isPrimary: true,
          }),
        );
      at('pointerdown', 1, 3);
      at('pointermove', 5, 3.5);
      at('pointerup', 5, 3.5);
      await stable();
      expect(all('.selected input').map((input) => (input as HTMLInputElement).value)).toEqual([
        '1',
        '3',
        '4',
        '0.5',
      ]);
      button('Save', query('.selected')!)!.click();
      await stable();
      expect((await database.space.get(ids.get('Raspberry row')!))?.rectangle).toEqual({
        x: 1,
        y: 3,
        width: 4,
        length: 0.5,
      });

      query(`hortinis-plan-editor g[data-space="${ids.get('Patio container')}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await stable();
      button('Remove from plan')!.click();
      await stable();
      expect((await database.space.get(ids.get('Patio container')!))?.rectangle).toBeUndefined();
      expect(text(document.body.querySelector('.mat-mdc-snack-bar-label'))).toBe(
        'Patio container removed from the plan. It stays in the walk. Undo',
      );
    });

    it('focuses Edit plan when it opens, so Escape leaves it at once', async () => {
      wide.set(true);
      await render();

      button('Edit plan')!.click();
      await stable();
      expect(document.activeElement).toBe(query('.edit'));

      key(query('.edit')!, 'Escape');
      await stable();
      expect(query('hortinis-plan-editor')).toBeNull();
      expect(document.activeElement).toBe(query('[data-focus="edit-plan"]'));
    });

    it('focuses the space when Put on plan opens desktop Edit plan', async () => {
      wide.set(true);
      await render();
      const herb = ids.get('Herb spiral')!;

      button('Put on plan', query(`[data-space-row="${herb}"]`)!)!.click();
      await stable();

      const shape = query(`hortinis-plan-editor g[data-space="${herb}"]`);
      expect(shape).not.toBeNull();
      expect(document.activeElement).toBe(shape);
      expect(text(query('.selected__name'))).toBe('Herb spiral');
    });

    it('focuses the space back on the plan after Undo on desktop', async () => {
      wide.set(true);
      await render();
      const patio = ids.get('Patio container')!;
      const shape = () => query(`hortinis-plan-editor g[data-space="${patio}"]`);

      button('Edit plan')!.click();
      await stable();
      shape()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await stable();
      button('Remove from plan')!.click();
      await until(() => !shape());

      button('Undo', document.body)!.click();
      await until(() => !!shape() && document.activeElement === shape());

      expect((await database.space.get(patio))?.rectangle).toEqual({
        x: 0.5,
        y: 6.6,
        width: 1.2,
        length: 0.8,
      });
      expect(document.activeElement).toBe(shape());
    });

    it('drops the edit state of the previous garden when the garden changes', async () => {
      wide.set(true);
      const other = await TestBed.inject(GardenService).createGarden({ name: 'Allotment' });
      await TestBed.inject(GardenService).setSize(other.id, { width: 6, length: 4 });
      await TestBed.inject(SpaceService).createSpace(other.id, { name: 'Greenhouse' });
      await render();
      const north = ids.get('North bed')!;

      button('Edit plan')!.click();
      await stable();
      query(`hortinis-plan-editor g[data-space="${north}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await stable();
      expect(query('.selected')).not.toBeNull();

      fixture.componentRef.setInput('gardenId', other.id);
      await stable();
      button('Edit plan')!.click();
      await stable();

      expect(query('.selected')).toBeNull();
      expect(all('hortinis-plan-editor g.handle')).toEqual([]);
      expect(all('hortinis-plan-editor .space--error')).toEqual([]);
    });

    /** Holds the next write until `finish` is called, with `ok` or a failure. */
    function holdWrite(method: 'placeSpace' | 'removeFromPlan') {
      let finish: (ok: boolean) => void = () => undefined;
      const service = TestBed.inject(SpaceService) as unknown as Record<
        typeof method,
        (...args: unknown[]) => Promise<unknown>
      >;
      vi.spyOn(service, method).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = (ok) =>
              resolve(ok ? { ok: true, value: {} } : { ok: false, failure: 'space-unavailable' });
          }),
      );
      return (ok: boolean) => finish(ok);
    }

    async function editShape(id: string): Promise<SVGGElement> {
      const shape = query<SVGGElement>(`hortinis-plan-editor g[data-space="${id}"]`)!;
      shape.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await stable();
      return shape;
    }

    it('blocks the editor while a save runs, so no other space can be chosen', async () => {
      wide.set(true);
      await render();
      const north = ids.get('North bed')!;
      const finish = holdWrite('placeSpace');

      button('Edit plan')!.click();
      await stable();
      key(await editShape(north), 'Enter');
      await stable();

      expect(button('Saving…', query('.selected')!)!.disabled).toBe(true);
      expect(button('Done')!.disabled).toBe(true);
      expect(button('Draw')!.disabled).toBe(true);
      expect(all('.selected fieldset').every((set) => (set as HTMLFieldSetElement).disabled)).toBe(
        true,
      );
      await editShape(ids.get('East bed')!);
      key(query('.edit')!, 'Escape');
      await stable();
      expect(text(query('.selected__name'))).toBe('North bed');

      finish(false);
      await stable();
      expect(text(query('.selected .alert'))).toBe(
        'Could not save the position. Your measurements are kept.',
      );
      expect(button('Try again', query('.selected')!)!.disabled).toBe(false);
    });

    it('keeps a save that ends after a garden switch away from the garden shown', async () => {
      wide.set(true);
      const other = await TestBed.inject(GardenService).createGarden({ name: 'Allotment' });
      await TestBed.inject(GardenService).setSize(other.id, { width: 6, length: 4 });
      await render();
      const north = ids.get('North bed')!;
      const finish = holdWrite('placeSpace');

      button('Edit plan')!.click();
      await stable();
      key(await editShape(north), 'Enter');
      await stable();
      // Home, then Allotment, then Home again while the write runs.
      fixture.componentRef.setInput('gardenId', other.id);
      await stable();
      fixture.componentRef.setInput('gardenId', gardenId);
      await stable();
      button('Edit plan')!.click();
      await stable();
      expect(query('.selected')).toBeNull();
      // The editor stays blocked until the first write ends.
      await editShape(north);
      expect(query('.selected')).toBeNull();

      finish(true);
      await stable();
      expect(text(document.body.querySelector('.mat-mdc-snack-bar-label'))).toBe(
        'North bed is on the plan.',
      );
      expect(query('.selected')).toBeNull();
      await editShape(north);
      expect(text(query('.selected__name'))).toBe('North bed');
    });

    it('still offers Undo for a removal that ends after a garden switch', async () => {
      wide.set(true);
      const other = await TestBed.inject(GardenService).createGarden({ name: 'Allotment' });
      await TestBed.inject(GardenService).setSize(other.id, { width: 6, length: 4 });
      await render();
      const patio = ids.get('Patio container')!;
      const finish = holdWrite('removeFromPlan');

      button('Edit plan')!.click();
      await stable();
      await editShape(patio);
      button('Remove from plan')!.click();
      await stable();
      fixture.componentRef.setInput('gardenId', other.id);
      await stable();
      finish(true);
      await stable();

      expect(text(document.body.querySelector('.mat-mdc-snack-bar-label'))).toBe(
        'Patio container removed from the plan. It stays in the walk. Undo',
      );
      expect(query('.selected')).toBeNull();
    });

    it('changes nothing on a page left during a save', async () => {
      wide.set(true);
      await render();
      const finish = holdWrite('placeSpace');

      button('Edit plan')!.click();
      await stable();
      key(await editShape(ids.get('North bed')!), 'Enter');
      await stable();
      fixture.destroy();
      finish(true);
      await stable();

      expect(text(document.body.querySelector('.mat-mdc-snack-bar-label'))).toBe(
        'North bed is on the plan.',
      );
    });

    it('keeps focus the gardener moved during a removal, and stops waiting after one update', async () => {
      wide.set(true);
      await render();
      const north = ids.get('North bed')!;
      const finish = holdWrite('removeFromPlan');

      button('Edit plan')!.click();
      await stable();
      await editShape(north);
      button('Remove from plan')!.click();
      await stable();
      // Focus moves to Garden size while the write runs: it stays there.
      const size = button('Garden size', query('.edit-bar')!)!;
      size.focus();
      finish(true);
      await until(() => !!query(`[data-draw="${north}"]`));
      await stable();
      expect(document.activeElement).toBe(size);

      // Leaving Edit plan and coming back later does not pull focus to its Draw button.
      button('Done')!.click();
      await stable();
      button('Edit plan')!.click();
      await stable();
      expect(document.activeElement).toBe(query('.edit'));
    });

    it('says Undo failed when putting the space back throws', async () => {
      wide.set(true);
      await render();
      const patio = ids.get('Patio container')!;

      button('Edit plan')!.click();
      await stable();
      await editShape(patio);
      button('Remove from plan')!.click();
      await until(() => !query(`hortinis-plan-editor g[data-space="${patio}"]`));
      vi.spyOn(TestBed.inject(SpaceService), 'placeSpace').mockRejectedValueOnce(
        new Error('quota'),
      );
      button('Undo', document.body)!.click();
      await stable();

      expect(text(document.body.querySelector('.mat-mdc-snack-bar-label'))).toBe('Could not undo.');
    });

    it('moves no focus when Undo fails or once the gardener has moved on', async () => {
      wide.set(true);
      await render();
      const patio = ids.get('Patio container')!;
      const shape = () => query(`hortinis-plan-editor g[data-space="${patio}"]`);
      const done = () => query<HTMLButtonElement>('[data-focus="done"]')!;

      button('Edit plan')!.click();
      await stable();
      shape()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await stable();
      button('Remove from plan')!.click();
      await until(() => !shape());

      // Undo fails: the space stays off the plan and focus stays where it was.
      done().focus();
      vi.spyOn(TestBed.inject(SpaceService), 'placeSpace').mockResolvedValueOnce({
        ok: false,
        failure: 'overlap',
      });
      button('Undo', document.body)!.click();
      await stable();
      expect(text(document.body.querySelector('.mat-mdc-snack-bar-label'))).toBe('Could not undo.');
      expect(shape()).toBeNull();
      expect(document.activeElement).toBe(done());

      // Undo works, but the gardener moves to Done before the space shows: focus stays there.
      const north = ids.get('North bed')!;
      const northShape = () => query(`hortinis-plan-editor g[data-space="${north}"]`);
      northShape()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await stable();
      button('Remove from plan')!.click();
      await until(() => !northShape());
      await stable();
      expect(document.activeElement).toBe(query(`[data-draw="${north}"]`));
      button('Undo', document.body)!.click();
      done().focus();
      await until(() => !!northShape());
      await stable();
      expect(document.activeElement).toBe(done());
    });

    it('moves no focus after Undo once the page is gone', async () => {
      wide.set(true);
      await render();
      const patio = ids.get('Patio container')!;

      button('Edit plan')!.click();
      await stable();
      query(`hortinis-plan-editor g[data-space="${patio}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await stable();
      button('Remove from plan')!.click();
      await until(() => !query(`hortinis-plan-editor g[data-space="${patio}"]`));
      const undo = button('Undo', document.body)!;
      fixture.destroy();
      undo.click();
      await stable();

      expect((await database.space.get(patio))?.rectangle).toEqual({
        x: 0.5,
        y: 6.6,
        width: 1.2,
        length: 0.8,
      });
    });

    it('focuses a space new to the plan once the live read draws it after Save', async () => {
      wide.set(true);
      await render();
      const herb = ids.get('Herb spiral')!;
      const shape = () => query(`hortinis-plan-editor g[data-space="${herb}"]`);
      const service = TestBed.inject(SpaceService);
      const placeSpace = service.placeSpace.bind(service);
      // The write is reported done, but the space table changes only later.
      vi.spyOn(service, 'placeSpace').mockResolvedValueOnce({ ok: true, value: {} as Space });

      button('Put on plan', query(`[data-space-row="${herb}"]`)!)!.click();
      await stable();
      button('Save', query('.selected')!)!.click();
      await stable();
      expect(query('.selected')).toBeNull();
      expect(shape()).toBeNull();

      await placeSpace(gardenId, herb, { x: 0.5, y: 3, width: 2, length: 1 });
      await until(() => document.activeElement === shape());
      expect(document.activeElement).toBe(shape());

      key(shape()!, 'Escape');
      await stable();
      expect(query('hortinis-plan-editor')).toBeNull();
    });

    it('waits for the space itself to leave the plan before focusing its Draw button', async () => {
      wide.set(true);
      await render();
      const north = ids.get('North bed')!;
      const service = TestBed.inject(SpaceService);
      const remove = service.removeFromPlan.bind(service);
      // The write is reported done, but the space table changes only later.
      vi.spyOn(service, 'removeFromPlan').mockResolvedValueOnce({ ok: true });

      button('Edit plan')!.click();
      await stable();
      query(`hortinis-plan-editor g[data-space="${north}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await stable();
      button('Remove from plan')!.click();
      await stable();
      expect(query(`[data-draw="${north}"]`)).toBeNull();

      // Another live update comes first: a planting in East bed changes the spaces listed.
      await TestBed.inject(PlantingService).add(gardenId, generateUuidV7(), {
        spaceId: ids.get('East bed')!,
        crop: { source: 'own', name: 'Leek' },
        start: 'sown',
        date: '2026-05-01' as LocalDate,
      });
      const east = () =>
        query(`hortinis-plan-editor g[data-space="${ids.get('East bed')}"]`)?.getAttribute(
          'aria-label',
        );
      await until(() => east() === 'Space 1: East bed, 1 growing');
      expect(east()).toBe('Space 1: East bed, 1 growing');

      await remove(gardenId, north);
      await until(() => document.activeElement === query(`[data-draw="${north}"]`));
      expect(document.activeElement).toBe(query(`[data-draw="${north}"]`));
    });
  });
  describe('crop projects', () => {
    async function project(
      space: string,
      name: string,
      window?: [string, string],
      extra: Partial<CropProjectInput> = {},
    ): Promise<HortinisUuid> {
      const id = generateUuidV7();
      const result = await TestBed.inject(CropProjectService).create(gardenId, id, {
        spaceId: ids.get(space)!,
        crop: { source: 'own', name },
        start: 'sown',
        ...(window
          ? { window: { start: window[0] as LocalDate, end: window[1] as LocalDate } }
          : {}),
        wait: false,
        ...extra,
      });
      if (!result.ok) throw new Error(result.failure);
      return id;
    }

    const groups = () =>
      all('hortinis-project-list .group').map((group) => ({
        heading: text(group.querySelector('h3')),
        rows: Array.from(group.querySelectorAll('.row__open'), text),
      }));

    beforeEach(async () => {
      await TestBed.inject(GardenService).setSize(gardenId, { width: 12, length: 8 });
      await addSpaces('East bed', 'West bed');
      await place('East bed', { x: 9.5, y: 0.5, width: 2, length: 7 });
      await place('West bed', { x: 0.5, y: 2.5, width: 4, length: 3 });
    });

    it('says there is no project yet, and Plan a crop opens the form', async () => {
      await render();

      expect(text(query('#projects-heading'))).toBe('Crop projects');
      expect(text(query('.quiet'))).toBe(
        'No crop projects yet. Plan a crop to see it here, then on the walk and on Tasks once its window starts.',
      );
      button('Plan a crop', query('.fab-bar')!)!.click();
      await until(() => text(dialog()?.querySelector('h2')) === 'Plan a crop');
    });

    it('lists projects by group with Done, and marks them on the plan', async () => {
      await project('West bed', 'Beetroot', ['2026-04-20', '2026-05-05']);
      await project('West bed', 'Cucumber', ['2026-05-01', '2026-05-20'], {
        point: { across: 0.3, down: 0.5 },
        start: 'planted',
      });
      await project('East bed', 'Lamb’s lettuce', ['2026-09-01', '2026-09-30']);
      await project('East bed', 'Garlic');
      const done = await project('East bed', 'Courgette', ['2026-04-25', '2026-05-10']);
      await TestBed.inject(CropProjectService).record(
        gardenId,
        done,
        generateUuidV7(),
        '2026-04-28' as LocalDate,
      );
      await render();
      await until(() => groups().length === 5);

      expect(text(query('#projects-heading'))).toBe('Crop projects 5');
      expect(groups()).toEqual([
        {
          heading: 'Overdue 1',
          rows: ['Beetroot Sow · 20 April – 5 May · West bed Window ended Tue 5 May'],
        },
        {
          heading: 'Window open 1',
          rows: ['Cucumber Plant · 1–20 May · West bed Open until Wed 20 May'],
        },
        {
          heading: 'Coming up 1',
          rows: ['Lamb’s lettuce Sow · 1–30 September · East bed Starts Tue 1 Sept'],
        },
        { heading: 'No date 1', rows: ['Garlic Sow · no date · East bed'] },
        {
          heading: 'Done 1',
          rows: ['Courgette Planned 25 April – 10 May · East bed Sown Tue 28 Apr'],
        },
      ]);
      expect(
        all('hortinis-garden-plan g.marker-button').map((g) => g.getAttribute('aria-label')),
      ).toEqual(['Cucumber, Plant · 1–20 May, Open until Wed 20 May']);
      expect(all('hortinis-garden-plan circle.marker--corner')).toHaveLength(3);
      expect(text(query(`[data-space-row="${ids.get('West bed')}"]`))).toContain(
        'Empty · 2 planned',
      );
    });

    it('opens a project full screen on a phone from its row', async () => {
      await project('West bed', 'Cucumber', ['2026-05-01', '2026-05-20']);
      await render();
      await until(() => !!query('[data-project]'));

      query('[data-project]')!.click();
      await until(() => text(dialog()?.querySelector('.head__name')) === 'Cucumber');
    });

    it('shows projects in the desktop side panel and a project with its actions', async () => {
      wide.set(true);
      const id = await project('West bed', 'Cucumber', ['2026-05-01', '2026-05-20']);
      await render();
      await until(() => !!query('.panel [data-project]'));

      expect(text(query('#projects-panel-heading'))).toBe('Crop projects 1');
      query(`.panel [data-project="${id}"]`)!.click();
      await until(() => text(query('#project-panel-name')) === 'Cucumber');
      expect(document.activeElement).toBe(query('#project-panel-name'));
      expect(button('Record sowing', query('.panel')!)).toBeDefined();
      expect(button('Reschedule', query('.panel')!)).toBeDefined();

      query<HTMLElement>('.panel button[aria-label="More for this crop project"]')!.click();
      await stable();
      Array.from(document.body.querySelectorAll<HTMLElement>('[mat-menu-item]'))
        .find((element) => text(element) === 'Delete')!
        .click();
      await until(() => document.activeElement === query('#projects-panel-heading'));
      expect(text(query('.panel .quiet'))).toContain('No crop projects yet.');
    });

    it('opens the growing guide of a project from the desktop side panel', async () => {
      wide.set(true);
      TestBed.inject(CatalogEvidenceService).windows = () =>
        ({
          value: signal({ status: 'no-windows', release: '1.0.0' }),
          hasValue: () => true,
          error: signal(undefined),
        }) as unknown as ReturnType<CatalogEvidenceService['windows']>;
      const guide = vi.spyOn(TestBed.inject(GuideDialogs), 'open').mockResolvedValue();
      const id = await project('West bed', 'Bean', undefined, {
        crop: {
          source: 'catalog',
          subjectId: 'bean',
          release: '1.0.0',
          names: { en: 'Bush bean', fr: 'Haricot nain' },
        },
      });
      await render();
      await until(() => !!query('.panel [data-project]'));
      query(`.panel [data-project="${id}"]`)!.click();
      await until(() => !!query('.panel hortinis-guide-link'));

      expect(text(query('.panel hortinis-guide-link'))).toBe('Growing guide Bush bean');
      query('.panel hortinis-guide-link button')!.click();
      expect(guide.mock.calls[0]?.[0]).toMatchObject({ crop: { subjectId: 'bean' } });
    });

    it('offers no Delete for a done project in the desktop panel', async () => {
      wide.set(true);
      const id = await project('West bed', 'Cucumber', ['2026-05-01', '2026-05-20']);
      await TestBed.inject(CropProjectService).record(
        gardenId,
        id,
        generateUuidV7(),
        '2026-05-11' as LocalDate,
      );
      await render();
      await until(() => !!query('.panel [data-project]'));

      query(`.panel [data-project="${id}"]`)!.click();
      await until(() => text(query('#project-panel-name')) === 'Cucumber');
      expect(query('.panel button[aria-label="More for this crop project"]')).toBeNull();
      expect(button('Open the planting', query('.panel')!)).toBeDefined();
    });

    it('shows amounts, goals and repeats on the rows', async () => {
      const lettuce = await project('West bed', 'Lettuce', ['2026-05-01', '2026-05-20'], {
        start: 'planted',
        amount: 60,
      });
      const radish = await project('West bed', 'Radish', ['2026-09-01', '2026-09-30'], {
        amount: 60,
      });
      const carrot = await project('West bed', 'Carrot');
      await database.table('cropProject').update(radish, { repeat: { index: 2, count: 4 } });
      await database
        .table('cropProject')
        .update(carrot, { goal: { kind: 'harvest', kilograms: 10 } });
      await render();
      await until(() => all('[data-project]').length === 3);
      const line = (id: string) => text(query(`[data-project="${id}"] .row__line`));
      expect(line(lettuce)).toBe('Plant · 1–20 May · West bed · 60 plants');
      expect(line(radish)).toBe('Sow · 1–30 September · West bed · 60 seeds · Sowing 2 of 4');
      expect(line(carrot)).toBe('Sow · no date · West bed · 10 kg wanted');

      await TestBed.inject(CropProjectService).record(
        gardenId,
        lettuce,
        generateUuidV7(),
        '2026-05-12' as LocalDate,
        40,
      );
      await until(() => line(lettuce).includes('40 of 60'));
      expect(line(lettuce)).toBe('Planned 1–20 May · West bed · 40 of 60 plants planted');
    });

    it('tells the real amount of a done project from its planned one, in both languages', async () => {
      const record = async (name: string, extra: Partial<CropProjectInput>, real?: number) => {
        const id = await project('West bed', name, ['2026-05-01', '2026-05-20'], extra);
        const day = '2026-05-12' as LocalDate;
        await TestBed.inject(CropProjectService).record(gardenId, id, generateUuidV7(), day, real);
        return id;
      };
      const more = await record('Lettuce', { start: 'planted', amount: 60 }, 80);
      const unknown = await record('Chard', { start: 'planted', amount: 60 });
      const single = await record('Radish', {}, 1);
      const goal = await record('Carrot', {});
      const open = await project('West bed', 'Bean');
      const table = database.table('cropProject');
      await table.update(goal, { goal: { kind: 'area', squareMetres: 2 } });
      await table.update(open, { goal: { kind: 'harvest', kilograms: 1 } });
      await render();
      await until(() => all('[data-project]').length === 5);
      const amounts = () =>
        [more, unknown, single, goal, open].map((id) =>
          text(query(`[data-project="${id}"] .row__line`)).replace(/^.*West bed · /, ''),
        );
      expect(amounts()).toEqual([
        '80 plants planted',
        'Planned: 60 plants',
        '1 seed sown',
        'Planned: 2 m²',
        '1 kg wanted',
      ]);
      TestBed.inject(AppLanguage).select('fr');
      await stable();
      expect(amounts()).toEqual([
        '80 plants mis en place',
        'Prévu : 60 plants',
        '1 graine semée',
        'Prévu : 2 m²',
        'Objectif : 1 kg',
      ]);
    });

    it.each(['same', 'other'])(
      'focuses the right place after planning the rest from the message, with the %s project shown',
      async (shown) => {
        wide.set(true);
        const id = await project('West bed', 'Lettuce', ['2026-05-01', '2026-05-20'], {
          amount: 60,
        });
        const other = await project('West bed', 'Garlic');
        await render();
        // The page heading takes focus from the layout after a route change.
        query('h1')!.tabIndex = -1;
        await until(() => !!query(`.panel [data-project="${id}"]`));
        query(`.panel [data-project="${id}"]`)!.click();
        await until(() => !!button('Record sowing', query('.panel')!));
        button('Record sowing', query('.panel')!)!.click();
        const amount = () => document.body.querySelector<HTMLInputElement>('.amount input');
        // Typed before the form fills the field in from the plan, 40 would be lost.
        await until(() => amount()?.value === '60');
        await type(amount()!, '40');
        document.body
          .querySelector<HTMLElement>('hortinis-record-project button[type="submit"]')!
          .click();
        const plan = () =>
          document.body.querySelector<HTMLElement>('hortinis-recorded-message button');
        await until(() => !!plan() && !!query(`[data-remaining="${id}"]`));
        if (shown === 'other') {
          button('Crop projects', query('.panel')!)!.click();
          await until(() => !!query(`.panel [data-project="${other}"]`));
          query(`.panel [data-project="${other}"]`)!.click();
          await until(() => text(query('#project-panel-name')) === 'Garlic');
        }

        plan()!.click();
        await until(() => !!button('Save project', document.body));
        button('Save project', document.body)!.click();
        const target = () => query(shown === 'same' ? '#project-panel-name' : 'h1');
        await until(() => !dialog() && document.activeElement === target());
        expect(document.activeElement).toBe(target());
        expect(await database.table('cropProject').count()).toBe(3);
      },
    );

    it('plans the rest of a done project from the desktop panel', async () => {
      wide.set(true);
      const id = await project('West bed', 'Lettuce', ['2026-05-01', '2026-05-20'], {
        amount: 60,
      });
      await TestBed.inject(CropProjectService).record(
        gardenId,
        id,
        generateUuidV7(),
        '2026-05-12' as LocalDate,
        40,
      );
      await render();
      await until(() => !!query('.panel [data-project]'));
      query(`.panel [data-project="${id}"]`)!.click();
      await until(() => !!query(`[data-remaining="${id}"]`));

      query(`[data-remaining="${id}"]`)!.click();
      await until(() => !!document.body.querySelector('hortinis-project-form'));
      button('Save project', document.body)!.click();
      await until(() => !query(`[data-remaining="${id}"]`));
      await until(() => document.activeElement === query('#project-panel-name'));
      expect(await database.table('cropProject').count()).toBe(2);
    });

    it('plans a crop in the space shown in the desktop panel', async () => {
      wide.set(true);
      await render();

      query(`hortinis-garden-plan g[data-space="${ids.get('West bed')}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await stable();
      button('Plan a crop here', query('.panel')!)!.click();
      await until(() => text(dialog()?.querySelector('h2')) === 'Plan a crop');
      expect(text(dialog()!.querySelector('mat-select'))).toBe('West bed');
    });

    async function deleteShownProject(): Promise<void> {
      query<HTMLElement>('.panel button[aria-label="More for this crop project"]')!.click();
      await stable();
      Array.from(document.body.querySelectorAll<HTMLElement>('[mat-menu-item]'))
        .find((element) => text(element) === 'Delete')!
        .click();
    }

    it('focuses the next project the space panel lists after deleting one opened there', async () => {
      wide.set(true);
      await project('East bed', 'Garlic');
      const cucumber = await project('West bed', 'Cucumber', ['2026-05-01', '2026-05-20']);
      const beet = await project('West bed', 'Beetroot', ['2026-05-02', '2026-05-21']);
      await render();

      query(`hortinis-garden-plan g[data-space="${ids.get('West bed')}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await until(() => !!query(`.panel [data-project="${cucumber}"]`));
      query(`.panel [data-project="${cucumber}"]`)!.click();
      await until(() => text(query('#project-panel-name')) === 'Cucumber');
      await deleteShownProject();
      await until(() => document.activeElement === query(`.panel [data-project="${beet}"]`));

      // The last one left: focus goes to the space panel's heading.
      query(`.panel [data-project="${beet}"]`)!.click();
      await until(() => text(query('#project-panel-name')) === 'Beetroot');
      await deleteShownProject();
      await until(() => document.activeElement === query('#space-panel-heading'));
    });

    it('focuses the space panel heading when a crop is planned in another space', async () => {
      wide.set(true);
      await render();
      vi.spyOn(TestBed.inject(ProjectDialogs), 'form').mockImplementation(async () => {
        const id = await project('East bed', 'Garlic');
        return {
          id,
          gardenId,
          spaceId: ids.get('East bed')!,
          crop: { source: 'own', name: 'Garlic' },
          start: 'sown',
          earlierWindows: [],
        };
      });
      query(`hortinis-garden-plan g[data-space="${ids.get('West bed')}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await stable();

      const planHere = button('Plan a crop here', query('.panel')!)!;
      planHere.focus();
      planHere.click();
      await until(() => document.activeElement === query('#space-panel-heading'));
      // Nothing keeps waiting to move focus later.
      query<HTMLElement>('h1')!.focus();
      await project('West bed', 'Onion');
      await stable();
      expect(document.activeElement).toBe(query('h1'));
    });

    it('focuses the next project row after deleting from the phone project screen', async () => {
      const cucumber = await project('West bed', 'Cucumber', ['2026-05-01', '2026-05-20']);
      const garlic = await project('East bed', 'Garlic');
      await render();
      await until(() => !!query(`[data-project="${cucumber}"]`));

      query(`[data-project="${cucumber}"]`)!.click();
      await until(() => text(dialog()?.querySelector('.head__name')) === 'Cucumber');
      dialog()!
        .querySelector<HTMLElement>('button[aria-label="More for this crop project"]')!
        .click();
      await stable();
      Array.from(document.body.querySelectorAll<HTMLElement>('[mat-menu-item]'))
        .find((element) => text(element) === 'Delete')!
        .click();
      await until(() => document.activeElement === query(`[data-project="${garlic}"]`));
    });

    it('returns to Crop projects after deleting a project opened from a marker of another space', async () => {
      wide.set(true);
      const garlic = await project('West bed', 'Garlic');
      await project('East bed', 'Cucumber', ['2026-05-01', '2026-05-20'], {
        point: { across: 0.5, down: 0.5 },
      });
      await render();

      // West bed's panel is open; a marker in East bed opens its project.
      query(`hortinis-garden-plan g[data-space="${ids.get('West bed')}"]`)!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await until(() => text(query('#space-panel-heading')) === 'West bed');
      query('hortinis-garden-plan g.marker-button')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await until(() => text(query('#project-panel-name')) === 'Cucumber');
      await deleteShownProject();

      await until(() => document.activeElement === query(`.panel [data-project="${garlic}"]`));
      expect(text(query('#projects-panel-heading'))).toBe('Crop projects 1');
    });

    it('names projects in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await project('West bed', 'Cucumber', ['2026-05-01', '2026-05-20']);
      await render();
      await until(() => groups().length === 1);

      expect(text(query('#projects-heading'))).toBe('Projets de culture 1');
      expect(groups()[0]!.heading).toBe('Période en cours 1');
      expect(groups()[0]!.rows[0]).toBe(
        'Cucumber Semer · 1–20 mai · West bed Jusqu’au mer. 20 mai',
      );
    });
  });

  describe('the season draft', () => {
    const entry = () => query<HTMLButtonElement>('#season-entry');
    const draft = async (...names: string[]) => {
      const rows = names.map((name): SeasonRow => ({
        id: generateUuidV7(),
        crop: { source: 'own', name },
        start: 'sown',
      }));
      for (const row of rows) {
        await TestBed.inject(SeasonService).addRow(gardenId, row);
      }
      return rows;
    };

    it.each([false, true])(
      'offers to draft a season, also without spaces (wide: %s)',
      async (w) => {
        wide.set(w);
        await render();

        expect(text(entry())).toBe(
          'Draft a season List the crops you want, then create their projects together.',
        );
        expect(all('#season-entry')).toHaveLength(1);
        entry()!.click();
        await stable();
        expect(TestBed.inject(Router).url).toBe(`/plan/${gardenId}/season`);
      },
    );

    it('offers to resume a draft, first on a phone, and follows its crops', async () => {
      const [first] = await draft('Radish');
      await render();
      expect(text(entry())).toBe('Season draft 1 crop · changed Tue 12 May Resume');
      expect(entry()!.previousElementSibling).toBe(query('h1'));

      await draft('Leek');
      await until(() => text(entry()).includes('2 crops'));
      TestBed.inject(AppLanguage).select('fr');
      await stable();
      expect(text(entry())).toContain('Brouillon de saison 2 cultures · modifié');

      expect(first).toBeDefined();
      await TestBed.inject(SeasonService).discard(gardenId);
      await until(() => text(entry()).startsWith('Préparer une saison'));
      expect(entry()!.previousElementSibling?.id).toBe('projects-heading');
    });

    it.each([false, true])(
      'takes focus after a creation, its Undo and a discard (wide: %s)',
      async (w) => {
        wide.set(w);
        await addSpaces('East bed');
        const season = TestBed.inject(SeasonService);
        const followUp = TestBed.inject(SeasonFollowUp);
        const [radish] = await draft('Radish', 'Leek');
        const row: SeasonRow = { ...radish!, spaceId: ids.get('East bed'), dates: 'no-date' };
        await season.changeRow(gardenId, row);
        const creation = season.prepare([row]);
        await season.create(gardenId, creation);

        followUp.created(gardenId, creation, 1);
        await render();
        expect(document.activeElement).toBe(entry());
        expect(text(document.querySelector('mat-snack-bar-container'))).toContain(
          '1 crop project created. 1 crop stays in the draft.',
        );

        followUp.focus.set('projects');
        await stable();
        expect(document.activeElement?.id).toBe(w ? 'projects-panel-heading' : 'projects-heading');

        vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(`/plan/${gardenId}`);
        document.querySelector<HTMLElement>('mat-snack-bar-container button')!.click();
        await until(() => text(entry()).includes('2 crops'));
        expect(document.activeElement).toBe(entry());

        await season.discard(gardenId);
        followUp.discarded();
        await until(() => followUp.focus() === null);
        expect(text(document.activeElement)).toContain('Draft a season');
      },
    );

    it('follows a garden switch, and a late Undo brings back the first garden’s draft', async () => {
      await addSpaces('East bed');
      const season = TestBed.inject(SeasonService);
      const [radish] = await draft('Radish', 'Leek');
      const row: SeasonRow = { ...radish!, spaceId: ids.get('East bed'), dates: 'no-date' };
      await season.changeRow(gardenId, row);
      const creation = season.prepare([row]);
      await season.create(gardenId, creation);
      TestBed.inject(SeasonFollowUp).created(gardenId, creation, 1);
      const other = await TestBed.inject(GardenService).createGarden({ name: 'Allotment' });
      await render();
      await until(() => text(entry()).includes('1 crop '));

      fixture.componentRef.setInput('gardenId', other.id);
      await until(() => text(entry()).startsWith('Draft a season'));
      expect(text(entry())).toMatch(/^Draft a season/);

      vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(`/plan/${other.id}`);
      document.querySelector<HTMLElement>('mat-snack-bar-container button')!.click();
      const rows = async () =>
        ((await database.table('seasonDraft').get(gardenId)) as { rows: SeasonRow[] }).rows;
      await until(async () => (await rows()).length === 2);
      await stable();
      expect((await rows()).map(({ crop }) => crop)).toEqual([
        { source: 'own', name: 'Radish' },
        { source: 'own', name: 'Leek' },
      ]);
      expect(await database.table('cropProject').count()).toBe(0);
      expect(await database.table('seasonDraft').count()).toBe(1);
      // The garden shown keeps its own entry, and focus stays where it was.
      expect(text(entry())).toMatch(/^Draft a season/);
      expect(TestBed.inject(SeasonFollowUp).focus()).toBeNull();
      expect(document.activeElement).not.toBe(entry());
    });

    it('says why an Undo is refused and changes nothing', async () => {
      await addSpaces('East bed');
      const season = TestBed.inject(SeasonService);
      const [radish] = await draft('Radish');
      const row: SeasonRow = { ...radish!, spaceId: ids.get('East bed'), dates: 'no-date' };
      await season.changeRow(gardenId, row);
      const creation = season.prepare([row]);
      await season.create(gardenId, creation);
      await TestBed.inject(CropProjectService).delete(gardenId, creation.rows[0]!.projectIds[0]!);
      TestBed.inject(SeasonFollowUp).created(gardenId, creation, 0);
      await render();

      document.querySelector<HTMLElement>('mat-snack-bar-container button')!.click();
      const message = () =>
        text(Array.from(document.querySelectorAll('mat-snack-bar-container')).at(-1));
      await until(() => message().includes('undo:'));
      expect(message()).toContain(
        'Can’t undo: one of these projects was already recorded or deleted. Nothing was changed.',
      );
      expect(await database.table('seasonDraft').count()).toBe(0);
    });
  });
});
