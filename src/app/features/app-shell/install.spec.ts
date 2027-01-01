import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type Garden } from '../garden';
import { CurrentGarden } from '../garden/current-garden';
import { Install } from './install';

// Loaded on demand. Loading it here keeps that time out of the first test.
import './install-dialog';

const android = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/148.0.0.0 Mobile Safari/537.36';
const firefox = 'Mozilla/5.0 (Android 16; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0';
const safari = 'Mozilla/5.0 (iPhone) Version/26.1 Mobile/15E148 Safari/604.1';

describe('Install', () => {
  const gardens = signal<Garden[] | undefined>([]);
  const stored = new Map<string, string>();
  let storageBlocked = false;

  function start(userAgent: string): Install {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    return TestBed.inject(Install);
  }

  function offerPrompt(): ReturnType<typeof vi.fn> {
    const prompt = vi.fn(async () => ({ outcome: 'dismissed' }));
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt }),
    );
    return prompt;
  }

  const dialogText = () =>
    document.querySelector('hortinis-install-dialog')?.textContent?.replace(/\s+/g, ' ').trim() ??
    '';

  async function openSteps(install: Install): Promise<void> {
    void install.open();
    await vi.waitFor(() => expect(dialogText()).not.toBe(''));
  }

  beforeEach(() => {
    gardens.set([]);
    stored.clear();
    storageBlocked = false;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => {
        if (storageBlocked) throw new Error('blocked');
        return stored.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storageBlocked) throw new Error('blocked');
        stored.set(key, value);
      },
    });
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: CurrentGarden, useValue: { list: gardens } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('suggests installing in Chrome only while the browser has its question ready', async () => {
    const install = start(android);
    expect(install.hint()).toBe(false);
    expect(install.variant()).toBe('chromium-phone');

    const prompt = offerPrompt();
    expect(install.hint()).toBe(true);
    await install.open();
    expect(prompt).toHaveBeenCalledOnce();
    expect(install.hint()).toBe(false);
    // Refused: the menu entry stays and now opens the steps.
    expect(install.variant()).toBe('chromium-phone');
    await openSteps(install);
    expect(prompt).toHaveBeenCalledOnce();
    expect(dialogText()).toContain('Install from the browser menu');
    expect(dialogText()).toContain('Choose “Install” or “Add to Home screen”.');
  });

  it('opens the steps when the browser refuses to ask', async () => {
    const install = start(android);
    offerPrompt().mockRejectedValue(new Error('NotAllowedError'));
    await openSteps(install);
    expect(dialogText()).toContain('Install from the browser menu');
    expect(install.hint()).toBe(false);
  });

  it('gives a computer its own steps', async () => {
    await openSteps(start('Mozilla/5.0 (X11; Linux x86_64) Chrome/148.0.0.0 Safari/537.36'));
    expect(dialogText()).toContain('Hortinis then opens in its own window.');
    expect(dialogText()).not.toContain('home screen');
  });

  it('offers nothing once installed', () => {
    const install = start(android);
    offerPrompt();
    window.dispatchEvent(new Event('appinstalled'));
    expect(install.variant()).toBe('none');
    expect(install.hint()).toBe(false);
  });

  it('remembers a closed hint and keeps the menu entry', () => {
    const install = start(firefox);
    expect(install.hint()).toBe(true);
    install.closeHint();
    expect(install.hint()).toBe(false);
    expect(install.variant()).toBe('firefox-android');
    expect(stored.get('hortinis.installHintClosed')).toBe('true');
  });

  it('starts with the hint closed when it was closed before', () => {
    stored.set('hortinis.installHintClosed', 'true');
    expect(start(firefox).hint()).toBe(false);
  });

  it('closes the hint for the session when local storage is blocked', () => {
    storageBlocked = true;
    const install = start(firefox);
    expect(install.hint()).toBe(true);
    install.closeHint();
    expect(install.hint()).toBe(false);
  });

  it('puts installing before the first garden on an iPhone, then suggests it', () => {
    gardens.set(undefined);
    const install = start(safari);
    expect([install.beforeFirstGarden(), install.hint()]).toEqual([false, false]);
    gardens.set([]);
    expect([install.beforeFirstGarden(), install.hint()]).toEqual([true, false]);
    gardens.set([{ name: 'Home' } as Garden]);
    expect([install.beforeFirstGarden(), install.hint()]).toEqual([false, true]);
    gardens.set([]);
    install.closeHint();
    expect([install.beforeFirstGarden(), install.hint()]).toEqual([false, false]);
  });

  it('warns on an iPhone with a garden that the installed app starts empty', async () => {
    gardens.set([{ name: 'Home' } as Garden]);
    await openSteps(start(safari));
    expect(dialogText()).toContain('The gardens you created in Safari stay in Safari');
    expect(dialogText()).toContain('If you don’t see it, tap');
    expect(document.querySelectorAll('hortinis-install-dialog li mat-icon')).toHaveLength(3);
    expect(dialogText()).not.toMatch(/[{}]/);
  });

  it('names no browser in other iPhone browsers, in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await openSteps(start('Mozilla/5.0 (iPhone) CriOS/148.0 Mobile/15E148 Safari/604.1'));
    expect(dialogText()).toContain('Ce navigateur peut supprimer vos jardins');
    expect(dialogText()).not.toContain('Safari');
  });
});
