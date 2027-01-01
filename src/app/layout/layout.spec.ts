import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatSidenav } from '@angular/material/sidenav';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { type Garden } from '../features/garden';
import { CreateGardenHandler } from '../features/garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../features/garden/current-garden';
import { GardenSwitcher } from '../features/garden/garden-switcher/garden-switcher';
import { type HortinisUuid } from '../utils/uuid-v7';
import { Device } from '../utils/device';
import { Layout } from './layout';

@Component({ template: '<h1>Page</h1>' })
class Page {}

describe('Layout', () => {
  let harness: RouterTestingHarness;
  const wide = signal(false);
  let gardenList: Garden[] = [];
  const created: Garden = { id: 'g3' as HortinisUuid, name: 'New plot', enabled: true };

  const root = () => harness.routeNativeElement!.ownerDocument.body;
  const query = <T extends Element = HTMLElement>(selector: string) =>
    root().querySelector<T & Element>(selector);
  const queryAll = (selector: string) => Array.from(root().querySelectorAll<HTMLElement>(selector));
  const text = (element: Element | null | undefined) => element?.textContent?.trim() ?? '';
  const sidenav = () => query('mat-sidenav')!;
  const menuButton = () => query<HTMLButtonElement>('.bar button')!;

  async function stable(): Promise<void> {
    for (let index = 0; index < 3; index++) {
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  beforeEach(async () => {
    wide.set(false);
    gardenList = [];
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        {
          provide: CurrentGarden,
          useValue: {
            list: () => gardenList,
            current: () => gardenList[1] ?? null,
            failed: () => false,
          },
        },
        { provide: Device, useValue: { wide } },
        { provide: CreateGardenHandler, useValue: { createGarden: async () => created } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([
          {
            path: '',
            component: Layout,
            children: [
              { path: 'walk', component: Page },
              { path: 'walk/:gardenId', component: Page },
              { path: 'tasks', component: Page },
              { path: 'tasks/:gardenId', component: Page },
              { path: 'plan', component: Page },
              { path: 'plan/:gardenId', component: Page },
              { path: 'plan/:gardenId/season', component: Page },
              { path: 'history', component: Page },
              { path: 'history/:gardenId', component: Page },
              { path: 'gardens', component: Page },
              { path: 'catalog-preview', component: Page },
            ],
          },
        ]),
      ],
    });
    harness = await RouterTestingHarness.create('/walk');
    await stable();
  });

  afterEach(() => {
    harness.fixture.destroy();
  });

  it('shows the same destinations in the drawer and the sidebar and marks the current page', async () => {
    // Without a catalog, its entry has a second line.
    const labels = () =>
      queryAll('.destinations a').map((link) => text(link).replace(/ Not installed$/, ''));
    const current = () => queryAll('[aria-current="page"]').map(text);

    const all = ['Garden walk', 'Tasks', 'Plan', 'Activity history', 'Gardens', 'Plant catalog'];
    expect(labels()).toEqual(all);
    expect(queryAll('.bar > *').map(text)).toEqual(['Menu', 'Garden walk', 'Tasks']);
    expect(query('.bar')?.getAttribute('aria-label')).toBe('Shortcuts');
    expect(query('mat-sidenav nav')?.getAttribute('aria-label')).toBe('Main navigation');
    expect(current()).toEqual(['Garden walk', 'Garden walk']);

    wide.set(true);
    await harness.navigateByUrl('/gardens');
    await stable();

    expect(labels()).toEqual(all);
    expect(query('.bar')).toBeNull();
    expect(query('.close')).toBeNull();
    expect(current()).toEqual(['Gardens']);
  });

  it('marks Tasks, Plan and Activity history as the current page with a garden in the URL', async () => {
    const current = () => queryAll('[aria-current="page"]').map(text);

    await harness.navigateByUrl('/tasks/g1');
    await stable();
    expect(current()).toEqual(['Tasks', 'Tasks']);

    // Plan is in the drawer and the sidebar only, not in the bottom bar.
    await harness.navigateByUrl('/plan/g1');
    await stable();
    expect(current()).toEqual(['Plan']);

    await harness.navigateByUrl('/history/g1');
    await stable();
    expect(current()).toEqual(['Activity history']);
  });

  it('names the URL garden in the switcher on the walk, Tasks, Plan and History', async () => {
    gardenList = [
      { id: 'g1' as HortinisUuid, name: 'Riverside allotment', enabled: true },
      { id: 'g2' as HortinisUuid, name: 'Balcony pots', enabled: true },
    ];
    const shown = () => text(query('mat-sidenav hortinis-garden-switcher .name'));

    for (const url of ['/walk/g1', '/tasks/g1', '/plan/g1', '/history/g1']) {
      await harness.navigateByUrl(url);
      await stable();
      expect(shown(), url).toBe('Riverside allotment');
    }

    await harness.navigateByUrl('/gardens');
    await stable();
    expect(shown()).toBe('Balcony pots');
  });

  it.each([
    ['/tasks/g1', '/tasks/g2', '/tasks/g3'],
    ['/plan/g1', '/plan/g2', '/plan/g3'],
    ['/history/g1', '/history/g2', '/history/g3'],
    ['/gardens', '/walk/g2', '/walk/g3'],
  ])('switching or creating a garden on %s opens %s and %s', async (from, switched, made) => {
    gardenList = [
      { id: 'g1' as HortinisUuid, name: 'Riverside allotment', enabled: true },
      { id: 'g2' as HortinisUuid, name: 'Balcony pots', enabled: true },
    ];
    const switcher = () =>
      harness.fixture.debugElement.query(By.directive(GardenSwitcher))
        .componentInstance as GardenSwitcher;
    await harness.navigateByUrl(from);
    await stable();

    switcher().selectGarden.emit(gardenList[1]!);
    await stable();
    expect(TestBed.inject(Router).url).toBe(switched);

    await harness.navigateByUrl(from);
    await stable();
    switcher().createGarden.emit();
    await stable();
    expect(TestBed.inject(Router).url).toBe(made);
  });

  it('keeps Garden walk current on walk URLs with a garden', async () => {
    await harness.navigateByUrl('/walk/some-garden');
    await stable();

    expect(query('.bar a')?.getAttribute('aria-current')).toBe('page');
  });

  it('opens the drawer from Menu and returns focus to Menu on Escape', async () => {
    menuButton().focus();
    menuButton().click();
    await stable();

    expect(sidenav().classList).toContain('mat-drawer-opened');
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    expect(sidenav().getAttribute('role')).toBe('dialog');

    sidenav().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
    );
    await stable();

    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menuButton());
  });

  it('closes the drawer with Close', async () => {
    menuButton().focus();
    menuButton().click();
    await stable();
    query<HTMLButtonElement>('.close')!.click();
    await stable();

    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    expect(document.activeElement).toBe(menuButton());
  });

  it('closes the drawer with a tap outside', async () => {
    menuButton().click();
    await stable();
    query('.mat-drawer-backdrop')!.click();
    await stable();

    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the closing drawer with a tap on the backdrop at the place of Menu only', async () => {
    const tap = async (clientX: number) => {
      query('.mat-drawer-backdrop')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, clientX, clientY: 740 }),
      );
      await stable();
    };
    vi.spyOn(menuButton(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 700, 120, 80));
    menuButton().click();
    await stable();

    // The tap that closes the drawer does not open it again.
    await tap(60);
    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    await tap(345);
    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    await tap(60);
    expect(sidenav().classList).toContain('mat-drawer-opened');
  });

  describe('when the end of an animation is reported late', () => {
    /** Delivers what Material read when an animation ended, before the tap that followed. */
    async function reportLate(opened: boolean): Promise<void> {
      const drawer = harness.fixture.debugElement.query(By.directive(MatSidenav))
        .componentInstance as MatSidenav;
      drawer.openedChange.emit(opened);
      await stable();
    }

    it('opens the drawer from Menu before it has finished closing', async () => {
      menuButton().click();
      await stable();
      query<HTMLButtonElement>('.close')!.click();
      await stable();
      menuButton().click();
      await reportLate(false);

      expect(sidenav().classList).toContain('mat-drawer-opened');
      expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    });

    it('keeps the drawer closed when it was closed before it had finished opening', async () => {
      menuButton().click();
      await stable();
      query<HTMLButtonElement>('.close')!.click();
      await reportLate(true);

      expect(sidenav().classList).not.toContain('mat-drawer-opened');
      expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('returns focus to Menu when Material gives it back to the drawer', async () => {
    menuButton().click();
    await stable();
    // A second report of the opening makes Material remember Close as the element to return to.
    query<HTMLButtonElement>('.close')!.focus();
    const drawer = harness.fixture.debugElement.query(By.directive(MatSidenav))
      .componentInstance as MatSidenav;
    drawer.openedChange.emit(true);
    await stable();
    query<HTMLButtonElement>('.close')!.click();
    await stable();

    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    expect(document.activeElement).toBe(menuButton());
  });

  it('closes the drawer on a destination and focuses the page heading', async () => {
    menuButton().focus();
    menuButton().click();
    await stable();
    queryAll('.destinations a')[1]!.click();
    await stable();

    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    expect(document.activeElement).toBe(query('main h1'));
    expect(query('main h1')?.tabIndex).toBe(-1);
  });

  it('keeps the desktop sidebar open on Escape', async () => {
    wide.set(true);
    await stable();
    queryAll('.destinations a')[1]!.focus();

    sidenav().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
    );
    await stable();

    expect(sidenav().classList).toContain('mat-drawer-opened');
  });

  it('leaves a usable sidebar when widened with the drawer open', async () => {
    menuButton().focus();
    menuButton().click();
    await stable();
    query<HTMLButtonElement>('.close')!.focus();

    wide.set(true);
    await stable();

    expect(sidenav().classList).toContain('mat-drawer-side');
    expect(sidenav().getAttribute('role')).toBeNull();
    expect(query('.mat-drawer-backdrop.mat-drawer-shown')).toBeNull();
    expect(document.activeElement).toBe(query('.destinations [aria-current="page"]'));

    wide.set(false);
    await stable();

    expect(sidenav().classList).not.toContain('mat-drawer-opened');
    expect(document.activeElement).toBe(menuButton());
  });

  it('gives the season draft the whole screen, then comes back with Plan current', async () => {
    await harness.navigateByUrl('/plan/g1/season');
    await stable();
    expect(query('.bar')).toBeNull();
    expect(sidenav().classList).not.toContain('mat-drawer-opened');

    wide.set(true);
    await stable();
    expect(sidenav().classList).not.toContain('mat-drawer-opened');

    await harness.navigateByUrl('/plan/g1');
    await stable();
    expect(sidenav().classList).toContain('mat-drawer-opened');
    expect(queryAll('[aria-current="page"]').map(text)).toEqual(['Plan']);

    wide.set(false);
    await stable();
    expect(query('.bar')).not.toBeNull();
    expect(sidenav().classList).not.toContain('mat-drawer-opened');
  });
});
