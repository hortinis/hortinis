import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AppUpdate } from '../features/app-shell/app-update';
import { Install } from '../features/app-shell/install';
import { type InstallVariant } from '../features/app-shell/install-variant.rule';
import { Notices } from '../features/app-shell/notices';
import { StorageProtection } from '../features/app-shell/storage-protection';
import { CurrentGarden } from '../features/garden/current-garden';
import { AppLanguage } from '../localization/app-language';
import { Device } from '../utils/device';
import { Layout } from './layout';

const editing = signal(false);

@Component({ template: '<h1>Page</h1>' })
class Page {}

@Component({ template: '<h1>Plan</h1>' })
class PlanPage {
  constructor() {
    inject(Notices).planEditing.set(editing);
  }
}

@Component({ template: '<h2>Dialog</h2>' })
class SomeDialog {}

describe('Layout notices', () => {
  let harness: RouterTestingHarness;
  const wide = signal(false);
  const ready = signal(false);
  const restart = vi.fn();
  const check = vi.fn(async () => undefined);
  const hint = signal(false);
  const beforeFirstGarden = signal(false);
  const asksBrowser = signal(true);
  const variant = signal<InstallVariant>('chromium-phone');
  const closeHint = vi.fn(() => hint.set(false));
  const openInstall = vi.fn(async () => undefined);

  const body = () => document.body;
  const strip = () => body().querySelector<HTMLElement>('hortinis-notice-strip');
  const title = () => strip()?.querySelector('strong')?.textContent ?? null;
  const stripButton = (index: number) => strip()!.querySelectorAll('button')[index]!;
  const menuRestart = () => body().querySelector<HTMLButtonElement>('.version button');

  async function stable(): Promise<void> {
    for (let index = 0; index < 3; index++) {
      await harness.fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  async function go(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await stable();
  }

  const touch = () => document.dispatchEvent(new Event('pointerdown', { bubbles: true }));

  async function comeBack(): Promise<void> {
    document.dispatchEvent(new Event('visibilitychange'));
    await stable();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    wide.set(false);
    ready.set(false);
    hint.set(false);
    beforeFirstGarden.set(false);
    asksBrowser.set(true);
    variant.set('chromium-phone');
    editing.set(false);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        {
          provide: CurrentGarden,
          useValue: { list: () => [], current: () => null, failed: () => false },
        },
        { provide: Device, useValue: { wide } },
        { provide: AppUpdate, useValue: { ready, restart, check } },
        {
          provide: Install,
          useValue: { hint, beforeFirstGarden, asksBrowser, variant, closeHint, open: openInstall },
        },
        { provide: StorageProtection, useValue: { protectOnOpening: () => undefined } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideRouter([
          {
            path: '',
            component: Layout,
            children: [
              { path: 'walk', component: Page },
              { path: 'tasks', component: Page },
              { path: 'plan/:gardenId', component: PlanPage },
              { path: 'plan/:gardenId/season', component: Page },
            ],
          },
        ]),
      ],
    });
    harness = await RouterTestingHarness.create('/walk');
    await stable();
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(MatSnackBar).dismiss();
    TestBed.inject(AppLanguage).select('en');
    harness.fixture.destroy();
  });

  it('shows a new version before the install hint, and announces it once', async () => {
    hint.set(true);
    await stable();
    expect(title()).toBe('Install Hortinis');
    ready.set(true);
    await stable();
    expect(body().querySelectorAll('hortinis-notice-strip')).toHaveLength(1);
    expect(title()).toBe('New version ready');
    expect(strip()?.getAttribute('aria-label')).toBe('Notice');
    // Before the page in the reading order, without taking focus.
    expect(
      strip()!.compareDocumentPosition(body().querySelector('main')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(strip()!.contains(document.activeElement)).toBe(false);
    await vi.waitFor(() =>
      expect(body().querySelector('.cdk-live-announcer-element')?.textContent).toBe(
        'New version ready. Restart Hortinis to use it.',
      ),
    );

    stripButton(0).click();
    expect(restart).toHaveBeenCalledOnce();
  });

  it('checks for a version on opening and on each return', async () => {
    expect(check).toHaveBeenCalledOnce();
    await comeBack();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('does not appear once the gardener touches the page, until a return or a page change', async () => {
    touch();
    ready.set(true);
    await stable();
    expect(strip()).toBeNull();
    await comeBack();
    expect(title()).toBe('New version ready');

    // It stays while the gardener works.
    touch();
    await stable();
    expect(title()).toBe('New version ready');
  });

  it('appears on a page change', async () => {
    touch();
    ready.set(true);
    await stable();
    await go('/tasks');
    expect(title()).toBe('New version ready');
  });

  it('does not appear over a dialog', async () => {
    TestBed.inject(MatDialog).open(SomeDialog);
    ready.set(true);
    await comeBack();
    expect(strip()).toBeNull();
    TestBed.inject(MatDialog).closeAll();
    await stable();
    await comeBack();
    expect(strip()).not.toBeNull();
  });

  it('does not appear over the drawer', async () => {
    body().querySelector<HTMLButtonElement>('.bar button')!.click();
    await stable();
    ready.set(true);
    await comeBack();
    expect(strip()).toBeNull();
  });

  it('does not appear over an Undo message', async () => {
    TestBed.inject(MatSnackBar).open('Done', 'Undo');
    ready.set(true);
    await go('/tasks');
    expect(strip()).toBeNull();
    TestBed.inject(MatSnackBar).dismiss();
    await stable();
    await go('/walk');
    expect(strip()).not.toBeNull();
  });

  it('leaves the season draft and plan editing alone, then comes back', async () => {
    ready.set(true);
    await stable();
    await go('/plan/g1/season');
    expect(strip()).toBeNull();
    await go('/plan/g1');
    expect(strip()).not.toBeNull();

    editing.set(true);
    await stable();
    expect(strip()).toBeNull();
    editing.set(false);
    await stable();
    expect(strip()).not.toBeNull();

    stripButton(1).click();
    await stable();
    expect(menuRestart()).not.toBeNull();
    editing.set(true);
    await stable();
    expect(menuRestart()).toBeNull();
  });

  it('leaves the version out on Tasks from 760 px, where other notices show', async () => {
    wide.set(true);
    ready.set(true);
    await stable();
    expect(title()).toBe('New version ready');
    await go('/tasks');
    expect(strip()).toBeNull();
    hint.set(true);
    await stable();
    expect(title()).toBe('Install Hortinis');
    await go('/walk');
    expect(title()).toBe('New version ready');

    stripButton(1).click();
    await stable();
    expect(menuRestart()).not.toBeNull();
    await go('/tasks');
    expect(menuRestart()).toBeNull();
    await go('/walk');
    expect(menuRestart()).not.toBeNull();
    wide.set(false);
    await go('/tasks');
    expect(menuRestart()).not.toBeNull();
  });

  it('closes for this opening, moves focus to the heading and leaves Restart in the menu', async () => {
    ready.set(true);
    hint.set(true);
    await stable();
    expect(menuRestart()).toBeNull();
    expect(stripButton(1).getAttribute('aria-label')).toBe('Close: New version ready');

    stripButton(1).click();
    await stable();
    expect(strip()).toBeNull();
    expect(document.activeElement).toBe(body().querySelector('main h1'));
    expect(closeHint).not.toHaveBeenCalled();
    // The install hint does not follow at once.
    await comeBack();
    await go('/tasks');
    expect(strip()).toBeNull();

    expect(menuRestart()?.getAttribute('aria-label')).toBe('Restart. New version ready');
    menuRestart()!.click();
    expect(restart).toHaveBeenCalledOnce();
  });

  it('closes the install hint for good', async () => {
    hint.set(true);
    await stable();
    stripButton(1).click();
    expect(closeHint).toHaveBeenCalledOnce();
  });

  it('leaves the strip after the browser asked, and keeps it after the steps', async () => {
    hint.set(true);
    asksBrowser.set(false);
    await stable();
    expect(stripButton(0).textContent?.trim()).toBe('Show how');
    stripButton(0).click();
    await stable();
    expect(strip()).not.toBeNull();

    asksBrowser.set(true);
    await stable();
    expect(stripButton(0).textContent?.trim()).toBe('Install');
    stripButton(0).click();
    await stable();
    expect(openInstall).toHaveBeenCalledTimes(2);
    expect(strip()).toBeNull();
    expect(document.activeElement).toBe(body().querySelector('main h1'));
  });

  it('holds everything back while an iPhone is asked to install first', async () => {
    beforeFirstGarden.set(true);
    ready.set(true);
    await stable();
    expect(strip()).toBeNull();
  });

  it('offers Install in the menu unless there is nothing to offer', async () => {
    const entry = () => body().querySelector<HTMLButtonElement>('.destinations button');
    expect(entry()?.textContent?.trim()).toBe('Install Hortinis');
    entry()!.click();
    await stable();
    expect(openInstall).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(body().querySelector('.bar button'));

    variant.set('none');
    await stable();
    expect(entry()).toBeNull();
  });

  it('focuses the heading when the sidebar entry goes after installing', async () => {
    wide.set(true);
    await stable();
    const entry = body().querySelector<HTMLButtonElement>('.destinations button')!;
    entry.focus();
    entry.click();
    await stable();
    expect(document.activeElement).toBe(entry);
    // The browser reports the installation after its question has closed.
    variant.set('none');
    await stable();
    expect(document.activeElement).toBe(body().querySelector('main h1'));
  });

  it('speaks French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    ready.set(true);
    await stable();
    expect(title()).toBe('Nouvelle version prête');
    expect(strip()!.textContent).toContain('Redémarrez Hortinis pour l’utiliser.');
    expect(stripButton(1).getAttribute('aria-label')).toBe('Fermer : Nouvelle version prête');
    expect(body().querySelector('.version')?.textContent?.trim()).toBe('Version de développement');
    stripButton(1).click();
    await stable();
    expect(menuRestart()?.textContent?.trim()).toBe('Redémarrer');
  });
});
