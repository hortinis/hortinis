import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type PlantingTargetDetails } from '../activity';
import {
  type Forecast,
  type ForecastAlert,
  type ForecastEvaluation,
  type PrecautionRow,
} from '../forecast';
import { ForecastLine } from './forecast-line';

const forecast = (date: string, low: number, high: number): Forecast => ({
  gardenId: 'garden' as HortinisUuid,
  date: date as LocalDate,
  low,
  high,
  enteredOn: '2026-05-05' as LocalDate,
  source: 'gardener',
});

function rows(count: number, added = 0): PrecautionRow[] {
  return Array.from({ length: count }, (_, index) => {
    const target: PlantingTargetDetails = {
      kind: 'planting',
      plantingId: `p${index}` as HortinisUuid,
      spaceId: 'bed' as HortinisUuid,
      spaceName: 'East bed',
      crop: { source: 'own', name: `Crop ${index}` },
    };
    return {
      target,
      earlierOpen: false,
      ...(index < added
        ? { added: { taskId: 't' as HortinisUuid, precautionId: `k${index}`, done: false } }
        : {}),
    };
  });
}

const alert = (warning: 'frost' | 'heat', listed: PrecautionRow[]): ForecastAlert => ({
  warning,
  threshold: warning === 'frost' ? 0 : 32,
  due: '2026-05-05' as LocalDate,
  rows: listed,
  hardy: [],
});

const current = (value: Forecast, alerts: ForecastAlert[], plantings = 9): ForecastEvaluation => ({
  status: 'current',
  forecast: value,
  alerts,
  plantings,
  catalog: { release: '2026.12.1-internal' },
});

describe('ForecastLine', () => {
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MatIconTestingModule] });
  });

  afterEach(() => TestBed.inject(AppLanguage).select('en'));

  function render(evaluation: ForecastEvaluation | undefined) {
    const fixture = TestBed.createComponent(ForecastLine);
    fixture.componentRef.setInput('evaluation', evaluation);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement | null;
    return {
      fixture,
      button,
      lines: [
        text(button?.querySelector('.line__first')),
        text(button?.querySelector('.line__second')),
      ],
      icons: Array.from(button?.querySelectorAll('.line__icon mat-icon') ?? []).map(
        (icon) =>
          `${icon.getAttribute('data-mat-icon-namespace')}:${icon.getAttribute('data-mat-icon-name')}`,
      ),
    };
  }

  it('shows nothing while the forecast is read', () => {
    expect(render(undefined).button).toBeNull();
  });

  it.each([
    [
      'no forecast',
      { status: 'no-forecast' } as const,
      ['No forecast', 'Enter forecast'],
      ['hortinis:thermometer'],
      'line--plain',
    ],
    [
      'frost',
      current(forecast('2026-05-06', -2, 13), [alert('frost', rows(6))]),
      ['Frost Wed 6 May', 'Low −2 °C · 6 plantings to check'],
      ['hortinis:snowflake'],
      'line--frost',
    ],
    [
      'heat',
      current(forecast('2026-05-08', 17, 33), [alert('heat', rows(9))]),
      ['Heat Fri 8 May', 'High 33 °C · 9 plantings to check'],
      ['hortinis:sun'],
      'line--heat',
    ],
    [
      'frost and heat',
      current(forecast('2026-05-07', 0, 32), [alert('frost', rows(6)), alert('heat', rows(9))]),
      ['Frost and heat Thu 7 May', '0 °C to 32 °C · 9 plantings to check'],
      ['hortinis:snowflake', 'hortinis:sun'],
      'line--both',
    ],
    [
      'no alert',
      current(forecast('2026-05-06', 4, 15), []),
      ['No frost or heat alert', 'Wed 6 May · 4 °C to 15 °C'],
      ['hortinis:thermometer'],
      'line--plain',
    ],
    [
      'frost with no planting to check',
      current(forecast('2026-05-06', -2, 13), [alert('frost', [])], 0),
      ['Frost Wed 6 May', 'Low −2 °C · no planting to check'],
      ['hortinis:snowflake'],
      'line--frost',
    ],
    [
      'some tasks added',
      current(forecast('2026-05-06', -2, 13), [alert('frost', rows(6, 4))]),
      ['Frost Wed 6 May', 'Low −2 °C · 6 plantings · 4 tasks added'],
      ['hortinis:snowflake'],
      'line--frost',
    ],
    [
      'one task added',
      current(forecast('2026-05-06', -2, 13), [alert('frost', rows(6, 1))]),
      ['Frost Wed 6 May', 'Low −2 °C · 6 plantings · 1 task added'],
      ['hortinis:snowflake'],
      'line--frost',
    ],
    [
      'every task added',
      current(forecast('2026-05-06', -2, 13), [alert('frost', rows(6, 6))]),
      ['Frost Wed 6 May', 'Low −2 °C · all tasks added'],
      ['hortinis:snowflake'],
      'line--frost',
    ],
    [
      'expired',
      { status: 'expired', forecast: forecast('2026-05-04', -1, 12) } as const,
      ['Forecast needs updating', 'Mon 4 May has passed'],
      ['hortinis:retry'],
      'line--old',
    ],
  ])('shows %s', (_, evaluation, lines, icons, look) => {
    const line = render(evaluation);
    expect(line.lines.map((value) => value.replace(/\u00a0/g, ' '))).toEqual(lines);
    expect(line.icons).toEqual(icons);
    expect(line.button!.classList).toContain(look);
    expect(line.button!.getAttribute('aria-label')!.replace(/\u00a0/g, ' ')).toBe(
      `${lines[0]}. ${lines[1]}. Open the forecast`,
    );
    expect(line.button!.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('says one planting to check', () => {
    const line = render(current(forecast('2026-05-06', -2, 13), [alert('frost', rows(1))]));
    expect(line.lines[1]!.replace(/\u00a0/g, ' ')).toBe('Low −2 °C · 1 planting to check');
  });

  it('opens on a tap', () => {
    const line = render({ status: 'no-forecast' });
    const opened = vi.fn();
    line.fixture.componentInstance.opened.subscribe(opened);
    line.button!.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('shows the line in French', () => {
    TestBed.inject(AppLanguage).select('fr');
    const frost = render(current(forecast('2026-05-06', -2, 13), [alert('frost', rows(6, 4))]));
    expect(frost.lines.map((value) => value.replace(/\u00a0/g, ' '))).toEqual([
      'Gel mer. 6 mai',
      'Min. −2 °C · 6 plantations · 4 tâches ajoutées',
    ]);
    expect(frost.button!.getAttribute('aria-label')).toContain('Ouvrir la prévision');
    const both = render(
      current(forecast('2026-05-07', 0, 32.5), [alert('frost', rows(6)), alert('heat', rows(9))]),
    );
    expect(both.lines.map((value) => value.replace(/\u00a0/g, ' '))).toEqual([
      'Gel et chaleur jeu. 7 mai',
      '0 °C à 32,5 °C · 9 plantations à vérifier',
    ]);
  });
});
