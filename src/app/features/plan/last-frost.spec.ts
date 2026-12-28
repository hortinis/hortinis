import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type CommandResult } from '../../utils/command-result';
import { Device } from '../../utils/device';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type LastFrost as Answer } from '../garden';
import { GardenService } from '../garden/garden-service';
import { FrostLookup, type Town } from './frost-lookup';
import { type FrostResult } from './last-frost.rule';
import { PlanDialogs } from './plan-dialogs';

const gironde: Town = {
  name: 'Mérignac',
  region: 'Gironde, Nouvelle-Aquitaine, France',
  latitude: 44.8,
  longitude: -0.6,
};
const charente: Town = { ...gironde, region: 'Charente, Nouvelle-Aquitaine, France' };

describe('LastFrost', () => {
  const wide = signal(false);
  const setLastFrost = vi.fn<GardenService['setLastFrost']>();
  const towns = vi.fn<FrostLookup['towns']>();
  const lastFrost = vi.fn<FrostLookup['lastFrost']>();
  let result: boolean | 'open';
  let opener: HTMLButtonElement;

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => document.body.querySelector<HTMLElement>('mat-dialog-container')!;
  const title = () => dialog().querySelector<HTMLElement>('h2')!;
  const buttons = () => Array.from(dialog().querySelectorAll<HTMLButtonElement>('button'));
  const button = (name: string) =>
    buttons().find((element) => text(element) === name || element.ariaLabel === name);
  const footer = () => Array.from(dialog().querySelectorAll('.sheet__buttons button'), text);
  const alert = () => text(dialog().querySelector('[role="alert"]'));
  const selects = () => Array.from(dialog().querySelectorAll<HTMLElement>('mat-select'));
  const checkbox = () => dialog().querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  const online = (value: boolean) =>
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);

  async function stable(): Promise<void> {
    for (let index = 0; index < 4; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function open(saved?: Answer): Promise<void> {
    result = 'open';
    opener.focus();
    void TestBed.inject(PlanDialogs)
      .lastFrost({ gardenId: 'garden' as HortinisUuid, lastFrost: saved })
      .then((value) => (result = value));
    for (let index = 0; index < 100 && !dialog(); index++) {
      await stable();
    }
    await stable();
  }

  async function click(name: string): Promise<void> {
    button(name)!.click();
    await stable();
  }

  async function select(index: 0 | 1, option: string): Promise<void> {
    selects()[index]!.click();
    await stable();
    Array.from(document.body.querySelectorAll<HTMLElement>('mat-option'))
      .find((element) => text(element) === option)!
      .click();
    await stable();
  }

  async function typeTown(name: string): Promise<void> {
    const input = dialog().querySelector<HTMLInputElement>('input')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
    await stable();
  }

  async function escape(): Promise<void> {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }),
    );
    await stable();
  }

  /** Replaces the browser's `CloseWatcher`; the function returned is the phone's Back. */
  function stubBack() {
    const watchers = new Set<EventTarget>();
    vi.stubGlobal(
      'CloseWatcher',
      class extends EventTarget {
        constructor() {
          super();
          watchers.add(this);
        }
        destroy() {
          watchers.delete(this);
        }
      },
    );
    const back = async () => {
      const watcher = [...watchers].at(-1)!;
      watchers.delete(watcher);
      watcher.dispatchEvent(new Event('close'));
      await stable();
    };
    return { watchers, back };
  }

  /** Opens the lookup and searches a town. */
  async function search(name = 'Mérignac', saved?: Answer): Promise<void> {
    await open(saved);
    await click('Look it up from a town');
    await typeTown(name);
    await click('Search');
  }

  beforeEach(() => {
    wide.set(false);
    setLastFrost.mockReset().mockResolvedValue({ ok: true });
    towns.mockReset().mockResolvedValue({ ok: true, value: [gironde, charente] });
    lastFrost
      .mockReset()
      .mockResolvedValue({ ok: true, value: { kind: 'date', month: 3, day: 6 } });
    opener = document.body.appendChild(document.createElement('button'));
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: Device, useValue: { wide } },
        { provide: GardenService, useValue: { setLastFrost } },
        { provide: FrostLookup, useValue: { towns, lastFrost } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  afterEach(async () => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
    await stable();
    opener.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('by hand', () => {
    it('saves a day and a month as the gardener’s, and returns focus to its button', async () => {
      await open();

      expect(document.activeElement).toBe(title());
      expect(text(title())).toBe('Last spring frost');
      expect(footer()).toEqual(['Cancel', 'Save']);
      expect(button('Save')!.disabled).toBe(true);

      await select(0, '6');
      expect(button('Save')!.disabled).toBe(true);
      await select(1, 'March');
      await click('Save');

      expect(setLastFrost).toHaveBeenCalledWith('garden', {
        kind: 'date',
        month: 3,
        day: 6,
        origin: 'gardener',
      });
      expect(result).toBe(true);
      expect(document.activeElement).toBe(opener);
    });

    it('offers only days of every year, and clears a day the month does not have', async () => {
      await open({ kind: 'date', month: 1, day: 31, origin: 'gardener' });

      await select(1, 'February');
      expect(text(selects()[0]!.querySelector('.mat-mdc-select-value-text'))).toBe('');
      expect(button('Save')!.disabled).toBe(true);
      selects()[0]!.click();
      await stable();
      expect(document.body.querySelectorAll('mat-option')).toHaveLength(28);
    });

    it('saves "No spring frost here", which excludes a date', async () => {
      await open();
      await select(0, '6');
      await select(1, 'March');

      checkbox().click();
      await stable();
      expect(
        selects().map((element) => element.classList.contains('mat-mdc-select-empty')),
      ).toEqual([true, true]);
      await select(0, '7');
      expect(checkbox().checked).toBe(false);
      checkbox().click();
      await stable();
      await click('Save');

      expect(setLastFrost).toHaveBeenCalledWith('garden', { kind: 'none', origin: 'gardener' });
    });

    it('keeps the origin of an unchanged date, and makes a corrected one the gardener’s', async () => {
      const saved: Answer = { kind: 'date', month: 3, day: 6, origin: 'open-meteo' };
      await open(saved);
      expect(text(dialog().querySelector('.origin'))).toBe(
        'Average last frost, 1991–2020, looked up from a town. This is an average, not a safe date. In some years it freezes later.',
      );
      await click('Save');
      expect(setLastFrost).toHaveBeenLastCalledWith('garden', saved);

      await open(saved);
      await select(1, 'April');
      expect(dialog().querySelector('.origin')).toBeNull();
      await click('Save');
      expect(setLastFrost).toHaveBeenLastCalledWith('garden', {
        kind: 'date',
        month: 4,
        day: 6,
        origin: 'gardener',
      });
    });

    it('says a date typed in is an average too', async () => {
      await open({ kind: 'date', month: 4, day: 10, origin: 'gardener' });
      expect(text(dialog().querySelector('.origin'))).toBe(
        'Entered by you. This is an average, not a safe date. In some years it freezes later.',
      );
    });

    it('removes the answer; a larger screen keeps Cancel beside it', async () => {
      await open({ kind: 'none', origin: 'gardener' });
      expect(checkbox().checked).toBe(true);
      expect(footer()).toEqual(['Remove', 'Save']);
      await click('Remove');
      expect(setLastFrost).toHaveBeenCalledWith('garden', undefined);
      expect(result).toBe(true);

      wide.set(true);
      await open({ kind: 'none', origin: 'gardener' });
      expect(footer()).toEqual(['Remove', 'Cancel', 'Save']);
      expect(button('Close')).toBeUndefined();
      await click('Cancel');
      expect(result).toBe(false);
      expect(setLastFrost).toHaveBeenCalledTimes(1);
    });

    it('keeps the entries when saving fails', async () => {
      setLastFrost.mockRejectedValueOnce(new Error('quota'));
      await open();
      checkbox().click();
      await stable();
      await click('Save');

      expect(alert()).toBe('Could not save the last frost. Try again.');
      expect(checkbox().checked).toBe(true);
      expect(result).toBe('open');
      await click('Save');
      expect(result).toBe(true);
    });
  });

  describe('the lookup', () => {
    it('says what is sent, and sends nothing before Search and before a town is chosen', async () => {
      await open();
      await click('Look it up from a town');

      expect(document.activeElement).toBe(title());
      expect(Array.from(dialog().querySelectorAll('.sent li'), text)).toEqual([
        'When you tap Search: the town name, to Open-Meteo.',
        'When you choose a town: its position, rounded to about 10 km.',
        'Nothing else about you or your garden. Only the date and where it came from are kept.',
      ]);
      expect(button('Search')!.disabled).toBe(true);
      await typeTown('  Mérignac ');
      expect(towns).not.toHaveBeenCalled();

      await click('Search');
      expect(towns).toHaveBeenCalledWith('Mérignac', 'en', expect.any(AbortSignal));
      expect(lastFrost).not.toHaveBeenCalled();
      expect(text(title())).toBe('Which one?');
      expect(document.activeElement).toBe(title());
      expect(Array.from(dialog().querySelectorAll('.town'), text)).toEqual([
        'Mérignac Gironde, Nouvelle-Aquitaine, France',
        'Mérignac Charente, Nouvelle-Aquitaine, France',
      ]);

      dialog().querySelectorAll<HTMLInputElement>('.town input')[1]!.click();
      await stable();
      expect(lastFrost).not.toHaveBeenCalled();
      await click('Get the frost date');
      expect(lastFrost).toHaveBeenCalledWith(charente, expect.any(AbortSignal));
    });

    it('shows the date with its warning and saves it only with Use this date', async () => {
      await search();
      await click('Get the frost date');

      expect(text(title())).toBe('Last spring frost');
      expect(text(dialog().querySelector('.result'))).toBe(
        'Average last frost near Mérignac (Gironde, Nouvelle-Aquitaine, France), 1991–2020 6 March',
      );
      expect(text(dialog().querySelector('.not-safe'))).toBe(
        'This is an average, not a safe date. In some years it freezes later.',
      );
      expect(text(dialog().querySelector('.credit'))).toBe(
        'Data: Open-Meteo, Copernicus/ERA5. Towns: GeoNames.',
      );
      expect(setLastFrost).not.toHaveBeenCalled();

      await click('Use this date');
      expect(setLastFrost).toHaveBeenCalledWith('garden', {
        kind: 'date',
        month: 3,
        day: 6,
        origin: 'open-meteo',
      });
      expect(result).toBe(true);
    });

    it('saves that there is no spring frost there', async () => {
      lastFrost.mockResolvedValue({ ok: true, value: { kind: 'none' } });
      await search('Saint-Denis');
      await click('Get the frost date');

      expect(text(dialog().querySelector('.no-frost'))).toContain(
        'Near Mérignac (Gironde, Nouvelle-Aquitaine, France), the data shows no spring frost in 1991–2020.',
      );
      expect(footer()).toEqual(['Another town', 'Save this answer']);
      await click('Save this answer');
      expect(setLastFrost).toHaveBeenCalledWith('garden', { kind: 'none', origin: 'open-meteo' });
    });

    it('goes back one step at a time, and Another town returns to the town', async () => {
      await search();
      await click('Get the frost date');
      await click('Another town');
      expect(dialog().querySelector<HTMLInputElement>('input')!.value).toBe('Mérignac');

      await click('Search');
      await click('Get the frost date');
      await click('Back');
      expect(text(title())).toBe('Which one?');
      await click('Back');
      expect(text(title())).toBe('Look it up from a town');
      await click('Back');
      expect(text(title())).toBe('Last spring frost');
      expect(document.activeElement).toBe(title());
      expect(button('Back')).toBeUndefined();
      await click('Close');
      expect(result).toBe(false);
      expect(setLastFrost).not.toHaveBeenCalled();
    });

    it.each(['Cancel', 'Back', 'Escape'])(
      '%s stops waiting without closing, and a late answer changes nothing',
      async (way) => {
        let answer!: (value: CommandResult<'no-answer', Town[]>) => void;
        towns.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        await search();
        expect(text(dialog().querySelector('[role="status"]'))).toBe('Searching for the town…');
        expect(document.activeElement).toBe(title());

        await (way === 'Escape' ? escape() : click(way));
        expect(towns.mock.calls[0]![2].aborted).toBe(true);
        expect(dialog().querySelector<HTMLInputElement>('input')!.value).toBe('Mérignac');
        answer({ ok: true, value: [charente] });
        await stable();
        expect(text(title())).toBe('Look it up from a town');
        expect(alert()).toBe('');

        await click('Search');
        expect(text(title())).toBe('Which one?');
      },
    );

    it('returns to the towns when reading the temperatures is cancelled', async () => {
      lastFrost.mockReturnValueOnce(new Promise(() => undefined));
      await search();
      await click('Get the frost date');
      expect(text(dialog().querySelector('[role="status"]'))).toBe(
        'Reading 30 years of temperatures…',
      );
      await click('Cancel');
      expect(lastFrost.mock.calls[0]![1].aborted).toBe(true);
      expect(text(title())).toBe('Which one?');
      await escape();
      expect(result).toBe(false);
    });

    it('stops the request when the page closes the dialog', async () => {
      towns.mockReturnValueOnce(new Promise(() => undefined));
      await search();
      TestBed.inject(MatDialog).closeAll();
      await stable();
      expect(towns.mock.calls[0]![2].aborted).toBe(true);
    });

    it('says no town was found, with its name', async () => {
      towns.mockResolvedValue({ ok: true, value: [] });
      await search('Merinyac');
      expect(alert()).toBe(
        'No town found for “Merinyac”. Check the spelling, or try a larger town nearby.',
      );
      expect(footer()).toEqual(['Cancel', 'Search']);
    });

    it('says Open-Meteo did not answer, with Try again and by hand', async () => {
      towns.mockResolvedValueOnce({ ok: false, failure: 'no-answer' });
      await search();
      expect(alert()).toBe('Open-Meteo didn’t answer. No date was changed.');
      expect(footer()).toEqual(['Enter it by hand', 'Try again']);
      await click('Try again');
      expect(text(title())).toBe('Which one?');
    });

    it.each<[string, CommandResult<'no-answer' | 'southern', FrostResult>, string]>([
      ['no answer', { ok: false, failure: 'no-answer' }, 'Open-Meteo didn’t answer.'],
      ['the south', { ok: false, failure: 'southern' }, 'Places in the southern hemisphere'],
      ['missing days', { ok: true, value: { kind: 'no-result' } }, 'Too many temperatures'],
    ])('explains %s for the chosen town and offers the date by hand', async (_, read, message) => {
      lastFrost.mockResolvedValue(read);
      await search();
      await click('Get the frost date');
      expect(alert()).toContain(message);
      await click('Enter it by hand');
      expect(text(title())).toBe('Last spring frost');
      expect(setLastFrost).not.toHaveBeenCalled();
    });

    it('replaces Search offline, also for Enter, until the connection is back', async () => {
      online(false);
      await open();
      await click('Look it up from a town');
      expect(text(dialog().querySelector('[role="status"]'))).toBe(
        'You’re offline. Looking up a town needs a connection. You can enter the date by hand.',
      );
      expect(footer()).toEqual(['Enter it by hand']);
      await typeTown('Mérignac');
      dialog()
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { cancelable: true }));
      await stable();
      expect(towns).not.toHaveBeenCalled();

      window.dispatchEvent(new Event('online'));
      await stable();
      expect(footer()).toEqual(['Cancel', 'Search']);
      window.dispatchEvent(new Event('offline'));
      await stable();
      expect(footer()).toEqual(['Enter it by hand']);
    });

    it('keeps the result when saving fails', async () => {
      setLastFrost.mockResolvedValueOnce({ ok: false, failure: 'garden-unavailable' });
      await search();
      await click('Get the frost date');
      await click('Use this date');
      expect(alert()).toBe('Could not save the last frost. Try again.');
      expect(text(dialog().querySelector('.result__date'))).toBe('6 March');
      expect(result).toBe('open');
    });

    it('goes back one step with the phone’s Back', async () => {
      const { watchers, back } = stubBack();
      await search();
      expect(watchers.size).toBe(1);
      await back();
      expect(text(title())).toBe('Look it up from a town');
      await back();
      expect(text(title())).toBe('Last spring frost');
      await back();
      expect(result).toBe(false);
      expect(watchers.size).toBe(0);
    });

    it('closes only an open list with the phone’s Back, then the dialog', async () => {
      const { back } = stubBack();
      await open();
      await select(0, '6');
      for (const list of selects()) {
        list.click();
        await stable();
        expect(document.body.querySelector('mat-option')).not.toBeNull();
        await back();
        expect(document.body.querySelector('mat-option')).toBeNull();
        expect(result).toBe('open');
        expect(text(selects()[0]!.querySelector('.mat-mdc-select-value-text'))).toBe('6');
      }
      await back();
      expect(result).toBe(false);
    });

    it('reads the temperatures of the same town again with Try again', async () => {
      lastFrost.mockResolvedValueOnce({ ok: false, failure: 'no-answer' });
      await search();
      dialog().querySelectorAll<HTMLInputElement>('.town input')[1]!.click();
      await stable();
      await click('Get the frost date');
      await click('Try again');

      expect(towns).toHaveBeenCalledTimes(1);
      expect(lastFrost.mock.calls.map(([town]) => town)).toEqual([charente, charente]);
      expect(text(dialog().querySelector('.result__date'))).toBe('6 March');
    });

    it('searches again when another town was typed after a failed reading', async () => {
      lastFrost.mockResolvedValueOnce({ ok: false, failure: 'no-answer' });
      await search();
      await click('Get the frost date');
      await typeTown('Pessac');
      await click('Try again');

      expect(towns).toHaveBeenLastCalledWith('Pessac', 'en', expect.any(AbortSignal));
      expect(lastFrost).toHaveBeenCalledTimes(1);
      expect(text(title())).toBe('Which one?');
    });

    it('works in French', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await open();
      await click('Chercher d’après une ville');
      await typeTown('Mérignac');
      await click('Rechercher');
      expect(towns).toHaveBeenCalledWith('Mérignac', 'fr', expect.any(AbortSignal));
      expect(text(title())).toBe('Laquelle ?');
      await click('Obtenir la date');
      expect(text(dialog().querySelector('.result'))).toBe(
        'Dernière gelée moyenne près de Mérignac (Gironde, Nouvelle-Aquitaine, France), 1991–2020 6 mars',
      );
      expect(footer()).toEqual(['Autre ville', 'Utiliser cette date']);
    });
  });
});
