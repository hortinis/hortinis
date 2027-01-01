import 'fake-indexeddb/auto';
import { LiveAnnouncer } from '@angular/cdk/a11y';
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
import { CatalogDownload } from '../features/catalog-preview/catalog-download';
import { CurrentGarden } from '../features/garden/current-garden';
import { AppLanguage } from '../localization/app-language';
import { CLOCK, systemClock } from '../utils/clock';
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
  let now: number;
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
    now = Date.parse('2027-01-01T10:00:00Z');
    wide.set(false);
    ready.set(false);
    hint.set(false);
    beforeFirstGarden.set(false);
    asksBrowser.set(true);
    variant.set('chromium-phone');
    editing.set(false);
    // No server unless a test sets what it has.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        {
          provide: CurrentGarden,
          useValue: { list: () => [], current: () => null, failed: () => false },
        },
        { provide: Device, useValue: { wide } },
        { provide: CLOCK, useValue: { ...systemClock, now: () => new Date(now) } },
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
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(MatSnackBar).dismiss();
    TestBed.inject(AppLanguage).select('en');
    harness.fixture.destroy();
    vi.unstubAllGlobals();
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

  describe('plant catalog', () => {
    const release = { version: 'r2', dataBytes: 18_180_000, photoBytes: 16_410_000 };
    const download = () => TestBed.inject(CatalogDownload);
    const spoken = () => body().querySelector('.cdk-live-announcer-element');
    const text = (selector: string) =>
      strip()?.querySelector(selector)?.textContent?.replaceAll('\u00a0', ' ').trim();
    const note = () => body().querySelector('.destinations .note')?.textContent ?? null;
    const buttons = () =>
      Array.from(strip()!.querySelectorAll('button'), (button) =>
        (button.getAttribute('aria-label') ?? button.textContent ?? '').trim(),
      );
    const bar = () => strip()!.querySelector('[role="progressbar"]');

    async function onServer(version = release.version): Promise<void> {
      await vi.waitFor(() => expect(download().installed()).toBeDefined());
      download()['server'].set({ ...release, version });
      await stable();
    }

    async function installed(version: string): Promise<void> {
      const active = { id: version, version, installedAt: new Date(0), photos: 'none' as const };
      download()['installedRead'].set({ active, previous: undefined });
      await stable();
    }

    async function state(next: ReturnType<CatalogDownload['state']>): Promise<void> {
      download()['current'].set(next);
      await stable();
    }

    it('offers the catalog after a new version and before installing', async () => {
      hint.set(true);
      await onServer();
      expect(title()).toBe('Plant catalog');
      expect(text('.text span')).toBe('34 MB with photos');
      expect(buttons()).toEqual(['Download', 'Close: Plant catalog']);
      await vi.waitFor(() =>
        expect(spoken()?.textContent?.replaceAll('\u00a0', ' ')).toBe(
          'Plant catalog. 34 MB with photos',
        ),
      );
      ready.set(true);
      await stable();
      expect(title()).toBe('New version ready');
    });

    it('names a newer catalog, in the menu too, and not the one in use', async () => {
      await onServer();
      expect(note()).toBe('Not installed');
      await installed('r1');
      expect(title()).toBe('New plant catalog');
      expect(note()).toBe('New catalog available');
      await installed('r2');
      expect(strip()).toBeNull();
      expect(note()).toBeNull();
    });

    it('closes the offer, keeps the menu line and shows nothing else until the next opening', async () => {
      hint.set(true);
      await onServer();
      stripButton(1).click();
      await stable();
      expect(strip()).toBeNull();
      expect(document.activeElement).toBe(body().querySelector('main h1'));
      expect(note()).toBe('Not installed');
      expect(closeHint).not.toHaveBeenCalled();
      expect(download().offeredInStrip()).toBe(false);
    });

    it('starts at once and shows the progress on every page, before a new version', async () => {
      await onServer();
      const start = vi.spyOn(download(), 'download').mockResolvedValue();
      stripButton(0).focus();
      stripButton(0).click();
      expect(start).toHaveBeenCalledOnce();

      await state({ step: 'data', received: 6_200_000, total: release.dataBytes });
      ready.set(true);
      await go('/tasks');
      expect(title()).toBe('Plant data');
      expect(text('.text span')).toBe('6 MB of 18 MB');
      expect(buttons()).toEqual(['Details']);
      expect(bar()?.getAttribute('aria-label')).toBe('Plant data');
      expect(bar()?.getAttribute('aria-valuenow')).toBe('34');
      expect(bar()?.getAttribute('aria-valuetext')).toBe('6\u00a0MB of 18\u00a0MB');
      expect(menuRestart()).toBeNull();

      await state({ step: 'checking' });
      expect(text('.text span')).toBe('Checking…');
      await state({ step: 'photos', received: 9_000_000, total: release.photoBytes });
      expect(title()).toBe('Photos');

      stripButton(0).click();
      await stable();
      expect(body().querySelector('[aria-current="page"]')?.textContent).toContain('Plant catalog');
      // The page says the same.
      expect(strip()).toBeNull();
    });

    it('tells that it ended before a new version, which comes at the next page after closing', async () => {
      await onServer();
      await state({ step: 'photos', received: 1, total: 2 });
      stripButton(0).focus();
      ready.set(true);
      await state({ step: 'done' });
      expect(title()).toBe('Plant catalog ready');
      expect(text('.text span')).toBe('Plant data and photos are on this device.');
      expect(buttons()).toEqual(['Close: Plant catalog ready']);
      // Details had focus and is gone.
      expect(document.activeElement).toBe(body().querySelector('main h1'));

      stripButton(0).click();
      await stable();
      expect(strip()).toBeNull();
      expect(menuRestart()).not.toBeNull();
    });

    it.each<[string, ReturnType<CatalogDownload['state']>]>([
      ['Download', { step: 'idle' }],
      ['Try again', { step: 'failed', failure: 'server' }],
      ['Download photos', { step: 'failed', failure: 'photos' }],
    ])('ignores the second tap of a double tap on %s', async (action, before) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => new Promise(() => undefined)),
      );
      await onServer();
      await state(before);
      expect(buttons()[0]).toBe(action);
      stripButton(0).click();
      await stable();
      expect(buttons()).toEqual(['Details']);
      now += 200;
      stripButton(0).click();
      await stable();
      expect(title()).toBe('Plant data');

      now += 500;
      stripButton(0).click();
      await stable();
      expect(body().querySelector('[aria-current="page"]')?.textContent).toContain('Plant catalog');
    });

    it('does not start again in a double tap when the download fails at once', async () => {
      await onServer();
      const start = vi.spyOn(download(), 'download');
      stripButton(0).click();
      await stable();
      expect(buttons()[0]).toBe('Try again');
      stripButton(0).click();
      await stable();
      expect(start).toHaveBeenCalledOnce();
    });

    it('keeps a closed version strip closed after a download', async () => {
      await onServer();
      ready.set(true);
      await stable();
      stripButton(1).click();
      await stable();
      expect(menuRestart()).not.toBeNull();
      await go('/catalog-preview');
      await state({ step: 'data', received: 0, total: 1 });
      expect(menuRestart()).toBeNull();
      await state({ step: 'stopped' });
      expect(strip()).toBeNull();
      await go('/tasks');
      expect(strip()).toBeNull();
      expect(menuRestart()).not.toBeNull();
    });

    it('brings back a version strip that was not closed at the next page, not under a finger', async () => {
      await onServer();
      ready.set(true);
      await go('/catalog-preview');
      expect(title()).toBe('New version ready');
      touch();
      await state({ step: 'data', received: 0, total: 1 });
      expect(strip()).toBeNull();
      await state({ step: 'stopped' });
      expect(strip()).toBeNull();
      await go('/tasks');
      expect(title()).toBe('New version ready');
    });

    it('shows a download started after another notice was closed', async () => {
      hint.set(true);
      await stable();
      stripButton(1).click();
      await stable();
      touch();
      await state({ step: 'data', received: 0, total: 1 });
      await go('/tasks');
      expect(title()).toBe('Plant data');
    });

    it.each([
      ['server', 'Could not reach the server.', 'Try again'],
      [
        'files',
        'A downloaded file is damaged or incomplete, so Hortinis did not use it.',
        'Try again',
      ],
      ['space', 'There isn’t enough space on this device.', 'Try again'],
      [
        'version',
        'This catalog needs a newer version of Hortinis, which isn’t ready yet.',
        'Try again',
      ],
      ['photos', 'The plant catalog works without them.', 'Download photos'],
      ['photos-space', 'There isn’t enough space on this device.', 'Download photos'],
      ['other', 'No catalog was installed.', 'Details'],
    ] as const)('tells why a download failed: %s', async (failure, reason, action) => {
      await onServer();
      const start = vi.spyOn(download(), 'download').mockResolvedValue();
      await state({ step: 'failed', failure });
      expect(title()).toBe(
        failure.startsWith('photos') ? 'Photos not downloaded' : 'Catalog not downloaded',
      );
      expect(text('.text span')).toBe(reason);
      expect(buttons()[0]).toBe(action);
      stripButton(0).click();
      await stable();
      expect(start).toHaveBeenCalledTimes(failure === 'other' ? 0 : 1);
    });

    it('restarts for a catalog that needs the version that is ready', async () => {
      await onServer();
      ready.set(true);
      await state({ step: 'failed', failure: 'version' });
      expect(text('.text span')).toBe('This catalog needs a newer version of Hortinis.');
      expect(buttons()[0]).toBe('Restart');
      stripButton(0).click();
      expect(restart).toHaveBeenCalledOnce();
    });

    it('offers no restart on Tasks from 760 px, where it would drop the open form', async () => {
      wide.set(true);
      await onServer();
      ready.set(true);
      await go('/tasks');
      await state({ step: 'failed', failure: 'version' });
      expect(text('.text span')).toBe('This catalog needs a newer version of Hortinis.');
      expect(buttons()).toEqual(['Close: Catalog not downloaded']);
      await go('/walk');
      expect(buttons()[0]).toBe('Restart');
    });

    it('leaves the focus alone when a download ends and its button did not have it', async () => {
      await onServer();
      await state({ step: 'photos', received: 0, total: 2 });
      (document.activeElement as HTMLElement | null)?.blur();
      await state({ step: 'photos', received: 1, total: 2 });
      await state({ step: 'done' });
      expect(title()).toBe('Plant catalog ready');
      expect(document.activeElement).toBe(body());
    });

    it('speaks at the start, when the catalog can be used and at the end, never in between', async () => {
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
      await onServer();
      announce.mockClear();
      await state({ step: 'data', received: 0, total: 10 });
      await state({ step: 'data', received: 5, total: 10 });
      await state({ step: 'checking' });
      await go('/tasks');
      await state({ step: 'photos', received: 0, total: 10 });
      await state({ step: 'photos', received: 5, total: 10 });
      await state({ step: 'done' });
      await go('/walk');
      expect(announce.mock.calls).toEqual([
        ['Downloading the plant catalog', 'polite'],
        ['The plant catalog is ready. Photos are still downloading.', 'polite'],
        ['Plant catalog ready. Plant data and photos are on this device.', 'polite'],
      ]);

      announce.mockClear();
      await state({ step: 'data', received: 0, total: 10 });
      await state({ step: 'failed', failure: 'server' });
      expect(announce.mock.calls.at(-1)).toEqual([
        'Catalog not downloaded. Could not reach the server. Check your connection, then try again.',
        'assertive',
      ]);
    });

    it('stays out of the season draft and tells the result after it', async () => {
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
      await onServer();
      await go('/plan/g1/season');
      announce.mockClear();
      await state({ step: 'photos', received: 0, total: 10 });
      await state({ step: 'done' });
      expect(strip()).toBeNull();
      expect(announce).not.toHaveBeenCalled();
      await go('/walk');
      expect(title()).toBe('Plant catalog ready');
      expect(announce).toHaveBeenCalledOnce();
    });

    it('waits while an iPhone is asked to install first', async () => {
      beforeFirstGarden.set(true);
      await onServer();
      expect(strip()).toBeNull();
    });

    it('speaks French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await onServer();
      expect(title()).toBe('Catalogue de plantes');
      expect(text('.text span')).toBe('34 Mo avec photos');
      expect(note()).toBe('Non installé');
      await state({ step: 'data', received: 6_200_000, total: release.dataBytes });
      expect(text('.text span')).toBe('6 Mo sur 18 Mo');
      expect(buttons()).toEqual(['Détails']);
    });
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
