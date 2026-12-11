import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type CommandResult } from '../../utils/command-result';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Forecast, type ForecastInput } from '../forecast';
import { ForecastForm, type ForecastFormData, type ForecastFormResult } from './forecast-form';
import { type ForecastFailure, ForecastService } from './forecast-service';

const gardenId = 'garden' as HortinisUuid;

describe('ForecastForm', () => {
  let saveForecast: ReturnType<
    typeof vi.fn<(...args: unknown[]) => Promise<CommandResult<ForecastFailure>>>
  >;
  let ref: MatDialogRef<ForecastForm, ForecastFormResult>;
  let result: ForecastFormResult | 'open';

  const body = () => document.body;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const dialog = () => body().querySelector<HTMLElement>('mat-dialog-container')!;
  const all = (selector: string) => Array.from(dialog().querySelectorAll<HTMLElement>(selector));
  const button = (name: string) =>
    all('button').find((element) => text(element) === name) as HTMLButtonElement | undefined;
  const days = () => all('.day');
  const input = (label: string) =>
    all('mat-form-field')
      .find((field) => text(field.querySelector('mat-label')) === label)!
      .querySelector('input')!;
  const errors = () => all('mat-error, .error').map(text);

  async function stable(): Promise<void> {
    for (let index = 0; index < 3; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function open(data: Partial<ForecastFormData> = {}): Promise<void> {
    result = 'open';
    ref = TestBed.inject(MatDialog).open<ForecastForm, ForecastFormData, ForecastFormResult>(
      ForecastForm,
      { data: { gardenId, gardenName: 'Home', ...data } },
    );
    ref.afterClosed().subscribe((value) => (result = value));
    await stable();
  }

  async function type(label: string, value: string): Promise<void> {
    const field = input(label);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await stable();
  }

  async function click(element: HTMLElement | undefined): Promise<void> {
    element!.click();
    await stable();
  }

  const saved = (): ForecastInput | undefined =>
    saveForecast.mock.calls.at(-1)?.[1] as ForecastInput;

  beforeEach(() => {
    saveForecast = vi.fn(() => Promise.resolve({ ok: true }));
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: ForecastService, useValue: { saveForecast } },
        { provide: Today, useValue: { date: signal('2026-05-05' as LocalDate) } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
  });

  it('offers the eight days from today and saves the chosen day, low and high', async () => {
    await open();

    expect(text(dialog().querySelector('h2'))).toBe('Enter your forecast');
    expect(text(dialog().querySelector('.intro'))).toBe(
      'For Home. Copy the low and high from the weather source you trust.',
    );
    expect(days().map(text)).toEqual([
      'Today 5 May',
      'Tomorrow 6 May',
      'Thu 7 May',
      'Fri 8 May',
      'Sat 9 May',
      'Sun 10 May',
      'Mon 11 May',
      'Tue 12 May',
    ]);
    expect(days().map((day) => day.getAttribute('aria-checked'))).toEqual(Array(8).fill('false'));
    expect(days()[0]!.tabIndex).toBe(0);

    await click(days()[1]);
    expect(days()[1]!.getAttribute('aria-checked')).toBe('true');
    expect(days()[1]!.tabIndex).toBe(0);
    await type('Low °C', '2');
    await click(all('.sign')[0]);
    expect(input('Low °C').value).toBe('−2');
    await type('High °C', '13.5');
    await click(button('Save forecast'));

    expect(saveForecast).toHaveBeenCalledWith(gardenId, {
      date: '2026-05-06',
      low: -2,
      high: 13.5,
    });
    expect(result).toBe('saved');
  });

  it('moves between days with the arrow keys', async () => {
    await open();
    await click(days()[0]);
    days()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await stable();
    expect(days()[1]!.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(days()[1]);
    days()[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await stable();
    expect(days()[7]!.getAttribute('aria-checked')).toBe('true');
  });

  it('shows both missing values beside their fields and focuses the low', async () => {
    await open();
    await click(days()[1]);
    await click(button('Save forecast'));

    expect(errors()).toEqual(['Enter the low.', 'Enter the high.']);
    expect(document.activeElement).toBe(input('Low °C'));
    expect(saveForecast).not.toHaveBeenCalled();
  });

  it('refuses a value that is not a number and a high below the low', async () => {
    await open();
    await click(days()[1]);
    await type('Low °C', '4,5x');
    await type('High °C', '3');
    await click(button('Save forecast'));
    expect(errors()).toEqual(['Enter a number, like −2 or 0.5.']);
    expect(document.activeElement).toBe(input('Low °C'));

    await type('Low °C', '4,5');
    await click(button('Save forecast'));
    expect(errors()).toEqual(['Enter a number, like −2 or 0.5.']);

    await type('Low °C', '4');
    await click(button('Save forecast'));
    expect(errors()).toEqual(['The high must be at least the low.']);
    expect(document.activeElement).toBe(input('High °C'));
    expect(saveForecast).not.toHaveBeenCalled();
  });

  it('accepts a decimal comma or point in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await open();

    expect(text(dialog().querySelector('h2'))).toBe('Saisir votre prévision');
    expect(days().map(text).slice(0, 3)).toEqual(['Auj. 5 mai', 'Demain 6 mai', 'Jeu. 7 mai']);
    expect(days()[0]!.getAttribute('aria-label')).toBe('Aujourd’hui 5 mai');
    await click(days()[2]);
    await type('Min. °C', '0,5');
    await click(button('Enregistrer la prévision'));
    expect(errors()).toEqual(['Saisissez la maximale.']);

    await type('Max. °C', '12.5');
    await click(button('Enregistrer la prévision'));
    expect(saved()).toEqual({ date: '2026-05-07', low: 0.5, high: 12.5 });
  });

  it('edits a forecast prefilled, with what replacing it means', async () => {
    const forecast: Forecast = {
      gardenId,
      date: '2026-05-06' as LocalDate,
      low: -2,
      high: 13,
      enteredOn: '2026-05-05' as LocalDate,
      source: 'gardener',
    };
    await open({ forecast });

    expect(text(dialog().querySelector('h2'))).toBe('Edit forecast');
    expect(button('See an example')).toBeUndefined();
    expect(days()[1]!.getAttribute('aria-checked')).toBe('true');
    expect(input('Low °C').value).toBe('−2');
    expect(input('High °C').value).toBe('13');
    expect(text(dialog().querySelector('.replaces')).replace(/\u00a0/g, ' ')).toBe(
      'Replaces your forecast for Wed 6 May. Tasks already added stay.',
    );
  });

  it('asks for another day when the edited forecast’s day has passed', async () => {
    await open({
      forecast: {
        gardenId,
        date: '2026-05-04' as LocalDate,
        low: 3,
        high: -1,
        enteredOn: '2026-05-02' as LocalDate,
        source: 'gardener',
      },
    });
    expect(days().some((day) => day.getAttribute('aria-checked') === 'true')).toBe(false);

    await click(button('Save forecast'));
    expect(errors().map((error) => error.replace(/\u00a0/g, ' '))).toEqual([
      'Choose a day from today to Tue 12 May.',
      'The high must be at least the low.',
    ]);
    expect(document.activeElement).toBe(days()[0]);
    expect(dialog().querySelector('.days')!.getAttribute('aria-describedby')).toBe(
      'forecast-day-error',
    );
  });

  it('keeps the entries when saving fails, then tries again', async () => {
    saveForecast.mockResolvedValueOnce({ ok: false, failure: 'garden-unavailable' });
    await open();
    await click(days()[0]);
    await type('Low °C', '1');
    await type('High °C', '9');
    await click(button('Save forecast'));

    expect(text(dialog().querySelector('[role="alert"]'))).toBe(
      'Could not save the forecast. Your entries are kept.',
    );
    expect(input('Low °C').value).toBe('1');
    expect(result).toBe('open');

    await click(button('Try again'));
    expect(saveForecast).toHaveBeenCalledTimes(2);
    expect(result).toBe('saved');
  });

  it('saves once when Save is tapped twice', async () => {
    let finish: (value: CommandResult<ForecastFailure>) => void = () => undefined;
    saveForecast.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await open();
    await click(days()[0]);
    await type('Low °C', '1');
    await type('High °C', '9');
    const save = button('Save forecast')!;
    save.click();
    save.click();
    await stable();
    expect(text(button('Saving…'))).toBe('Saving…');
    expect(button('Saving…')!.disabled).toBe(true);

    finish({ ok: true });
    await stable();
    expect(saveForecast).toHaveBeenCalledTimes(1);
    expect(result).toBe('saved');
  });

  it('opens the example over the form and keeps the entries', async () => {
    const example = vi.fn(() => Promise.resolve());
    await open({ example });
    await type('Low °C', '−1');
    await click(button('See an example'));

    expect(example).toHaveBeenCalledTimes(1);
    expect(input('Low °C').value).toBe('−1');
  });
});
