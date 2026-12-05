import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { type Garden } from '../features/garden';
import { CurrentGarden } from '../features/garden/current-garden';
import { type HortinisUuid } from '../utils/uuid-v7';
import { Device } from '../utils/device';
import { Layout } from './layout';

@Component({ template: '<h1>Page</h1>' })
class Page {}

describe('Layout', () => {
  let harness: RouterTestingHarness;
  const wide = signal(false);
  let gardenList: Garden[] = [];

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
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([
          {
            path: '',
            component: Layout,
            children: [
              { path: 'walk', component: Page },
              { path: 'walk/:gardenId', component: Page },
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
    const labels = () => queryAll('.destinations a').map(text);
    const current = () => queryAll('[aria-current="page"]').map(text);

    expect(labels()).toEqual(['Garden walk', 'Gardens', 'Internal catalog preview']);
    expect(queryAll('.bar > *').map(text)).toEqual(['Menu', 'Garden walk']);
    expect(query('.bar')?.getAttribute('aria-label')).toBe('Shortcuts');
    expect(query('mat-sidenav nav')?.getAttribute('aria-label')).toBe('Main navigation');
    expect(current()).toEqual(['Garden walk', 'Garden walk']);

    wide.set(true);
    await harness.navigateByUrl('/gardens');
    await stable();

    expect(labels()).toEqual(['Garden walk', 'Gardens', 'Internal catalog preview']);
    expect(query('.bar')).toBeNull();
    expect(query('.close')).toBeNull();
    expect(current()).toEqual(['Gardens']);
  });

  it('names the walk URL garden in the switcher and the stored garden elsewhere', async () => {
    gardenList = [
      { id: 'g1' as HortinisUuid, name: 'Riverside allotment', enabled: true },
      { id: 'g2' as HortinisUuid, name: 'Balcony pots', enabled: true },
    ];
    const shown = () => text(query('mat-sidenav hortinis-garden-switcher .name'));

    await harness.navigateByUrl('/walk/g1');
    await stable();
    expect(shown()).toBe('Riverside allotment');

    await harness.navigateByUrl('/gardens');
    await stable();
    expect(shown()).toBe('Balcony pots');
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
});
