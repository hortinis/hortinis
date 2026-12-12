import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { type CommandResult } from '../../utils/command-result';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type PlantingTargetDetails } from '../activity';
import {
  type Forecast,
  type ForecastAlert,
  type ForecastEvaluation,
  type FrostClass,
  type FrostMatch,
  type PrecautionRow,
} from '../forecast';
import { type PlantName } from '../planting';
import { type EvidenceItem, type EvidenceScope, type ReviewStatus } from '../suggestion';
import { type AddedPrecaution, type ForecastFailure, ForecastService } from './forecast-service';
import { viewFocus } from './forecast-dialogs';
import { ForecastView, type ForecastViewData } from './forecast-view';

const gardenId = 'garden' as HortinisUuid;
const today = '2026-05-05' as LocalDate;
const release = '2026.12.1-internal';

const catalog = (subjectId: string, en: string, fr = en): PlantName => ({
  source: 'catalog',
  subjectId,
  release,
  names: { en, fr },
});

function evidence(
  scope: EvidenceScope,
  subjectId: string,
  en: string,
  options: {
    review?: ReviewStatus;
    url?: string;
    label?: string;
    value?: 'sensitive' | 'hardy';
  } = {},
): EvidenceItem {
  return {
    scope,
    subjectId,
    subjectNames: { en, fr: en },
    factId: `${subjectId}_frost`,
    predicate: 'frost_sensitivity',
    steps: [],
    frostSensitivity: options.value ?? 'sensitive',
    context: {},
    qualifications: [],
    source: {
      label: options.label ?? 'GROW Edible Plant Database',
      ...(options.url === undefined ? { url: 'https://example.org/grow' } : {}),
    },
    reviewStatus: options.review ?? 'accepted',
    release,
  };
}

const spaces = {
  bed: ['bed', 'East bed'],
  patio: ['patio', 'Patio container'],
  herbs: ['herbs', 'Herb spiral'],
} as const;

function target(
  id: string,
  crop: PlantName,
  space: keyof typeof spaces,
  variety?: PlantName,
): PlantingTargetDetails {
  return {
    kind: 'planting',
    plantingId: id as HortinisUuid,
    spaceId: spaces[space][0] as HortinisUuid,
    spaceName: spaces[space][1],
    crop,
    ...(variety ? { variety } : {}),
  };
}

const courgette = target('courgette', catalog('courgette', 'Courgette'), 'bed', {
  source: 'own',
  name: 'Black Beauty',
});
const squash = target(
  'squash',
  catalog('squash', 'Winter squash', 'Potiron'),
  'bed',
  catalog('rouge', 'Rouge vif d’Étampes'),
);
const leek = target('leek', catalog('leek', 'Leek', 'Poireau'), 'bed');
const tomato = target('tomato', catalog('tomato', 'Tomato', 'Tomate'), 'patio');
const cucumber = target('cucumber', catalog('mini', 'Mini cucumber'), 'patio');
const chives = target('chives', catalog('chives', 'Chives'), 'herbs');
const thyme = target('thyme', { source: 'own', name: 'Lemon thyme' }, 'herbs');

const frostOf: Record<string, FrostClass> = {
  courgette: { kind: 'sensitive', evidence: evidence('crop', 'courgette', 'Courgette') },
  squash: {
    kind: 'sensitive',
    evidence: evidence('variety', 'rouge', 'Rouge vif d’Étampes', { label: 'biaugerme.com' }),
  },
  tomato: { kind: 'not-known', reason: 'no-value' },
  cucumber: {
    kind: 'sensitive',
    evidence: evidence('broader-crop', 'cucumber', 'Cucumber', {
      review: 'unreviewed',
      url: '',
      label: 'Garden notes',
    }),
  },
  thyme: { kind: 'not-known', reason: 'own-crop' },
};

const hardy = (planting: PlantingTargetDetails): FrostMatch => ({
  target: planting,
  frost: {
    kind: 'hardy',
    evidence: evidence('crop', planting.plantingId, 'Hardy', { value: 'hardy' }),
  },
});

const row = (planting: PlantingTargetDetails, frost?: FrostClass): PrecautionRow => ({
  target: planting,
  ...(frost ? { frost } : {}),
  earlierOpen: false,
});

const frostRows = () =>
  [courgette, squash, tomato, cucumber, thyme].map((planting) =>
    row(planting, frostOf[planting.plantingId]),
  );
const heatRows = () =>
  [courgette, squash, leek, tomato, cucumber, thyme].map((planting) => row(planting));

const forecast = (low: number, high: number, date = '2026-05-06'): Forecast => ({
  gardenId,
  date: date as LocalDate,
  low,
  high,
  enteredOn: today,
  source: 'gardener',
});

const frostAlert = (rows = frostRows(), hardyList = [hardy(leek)]): ForecastAlert => ({
  warning: 'frost',
  threshold: 0,
  due: today,
  rows,
  hardy: hardyList,
});

const heatAlert = (rows = heatRows()): ForecastAlert => ({
  warning: 'heat',
  threshold: 32,
  due: '2026-05-08' as LocalDate,
  rows,
  hardy: [],
});

const current = (
  value: Forecast,
  alerts: ForecastAlert[],
  options: { plantings?: number; catalog?: null } = {},
): ForecastEvaluation => ({
  status: 'current',
  forecast: value,
  alerts,
  plantings: options.plantings ?? 6,
  catalog: options.catalog === null ? null : { release },
});

describe('ForecastView', () => {
  const wide = signal(false);
  const live = signal<ForecastEvaluation | undefined>(undefined);
  let addPrecautionTask: ReturnType<
    typeof vi.fn<(...args: unknown[]) => Promise<CommandResult<ForecastFailure, AddedPrecaution>>>
  >;
  let undoAddPrecautionTask: ReturnType<
    typeof vi.fn<(...args: unknown[]) => Promise<CommandResult<ForecastFailure>>>
  >;
  let enter: ReturnType<typeof vi.fn<(forecast?: Forecast) => Promise<boolean>>>;
  let closed: boolean;

  const body = () => document.body;
  const text = (element: Element | null | undefined) =>
    (element?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\u00a0/g, ' ')
      .trim();
  const dialog = () => body().querySelector<HTMLElement>('mat-dialog-container')!;
  const all = (selector: string, root: ParentNode = dialog()) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector));
  const button = (name: string, root: ParentNode = dialog()) =>
    all('button', root).find((element) => text(element) === name) as HTMLButtonElement | undefined;
  const rows = () => all('.row');
  const rowOf = (name: string) =>
    rows().find((element) => text(element.querySelector('.row__planting')) === name)!;
  const addButton = (title: string) =>
    dialog().querySelector<HTMLButtonElement>(`button[aria-label="Add task: ${title}"]`);
  const snackBar = () =>
    text(body().querySelector('mat-snack-bar-container .mat-mdc-snack-bar-label'));

  async function stable(): Promise<void> {
    for (let index = 0; index < 3; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async function open(evaluation: ForecastEvaluation, data: Partial<ForecastViewData> = {}) {
    live.set(evaluation);
    closed = false;
    const ref = TestBed.inject(MatDialog).open<ForecastView, ForecastViewData>(ForecastView, {
      data: { gardenId, enter, ...data },
      autoFocus: viewFocus,
    });
    ref.afterClosed().subscribe(() => (closed = true));
    await stable();
  }

  async function click(element: HTMLElement | null | undefined): Promise<void> {
    element!.click();
    await stable();
  }

  /** The live read after a task was added for a row, or after its Undo. */
  function setAdded(plantingId: string, added: boolean): void {
    const value = live();
    if (value?.status !== 'current') return;
    live.set({
      ...value,
      alerts: value.alerts.map((alert) => ({
        ...alert,
        rows: alert.rows.map((entry) => {
          if (entry.target.plantingId !== plantingId) return entry;
          const rest = { ...entry };
          delete rest.added;
          return added
            ? {
                ...rest,
                added: {
                  taskId: 'task' as HortinisUuid,
                  precautionId: 'key',
                  due: today,
                  done: false,
                },
              }
            : rest;
        }),
      })),
    });
  }

  beforeEach(() => {
    // jsdom does not scroll.
    Element.prototype.scrollIntoView = () => undefined;
    wide.set(false);
    addPrecautionTask = vi.fn(() =>
      Promise.resolve({
        ok: true as const,
        value: { taskId: 'task' as HortinisUuid, precautionId: 'key', due: today },
      }),
    );
    undoAddPrecautionTask = vi.fn(() => Promise.resolve({ ok: true as const }));
    enter = vi.fn(() => Promise.resolve(false));
    const read = {
      value: live,
      status: computed(() => (live() ? 'resolved' : 'loading')),
      error: signal(undefined),
      hasValue: () => live() !== undefined,
      reload: () => undefined,
    };
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        {
          provide: ForecastService,
          useValue: {
            evaluation: () => read,
            example: () => read,
            addPrecautionTask,
            undoAddPrecautionTask,
          },
        },
        { provide: Device, useValue: { wide } },
        { provide: Today, useValue: { date: signal(today) } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(AppLanguage).select('en');
  });

  describe('frost', () => {
    it('shows the forecast, the threshold, the exposure line and what Add task creates', async () => {
      await open(current(forecast(-2, 13), [frostAlert()]));

      expect(text(dialog().querySelector('h2'))).toBe('Forecast');
      expect(text(dialog().querySelector('.head__kicker'))).toBe('Your forecast');
      expect(text(dialog().querySelector('.head__date'))).toBe('Wednesday 6 May');
      expect(text(dialog().querySelector('.head__temperatures'))).toBe('Low −2 °C · High 13 °C');
      expect(text(dialog().querySelector('.head__by'))).toBe('Entered by you on Tue 5 May');
      expect(document.activeElement).toBe(dialog().querySelector('.head__date'));
      expect(text(dialog().querySelector('#forecast-frost'))).toBe('Frost');
      expect(text(dialog().querySelector('.rule'))).toBe(
        'Low −2 °C: at or below 0 °C, Hortinis’s frost threshold.',
      );
      expect(all('.exposure').map(text)).toEqual([
        'Hortinis doesn’t know which plantings are under cover. Skip any that are protected.',
      ]);
      expect(text(dialog().querySelector('.adds'))).toBe(
        'Add task adds “Protect from frost”, due today.',
      );
      expect(all('.group').map(text)).toEqual([
        'Frost-sensitive 3',
        'Frost sensitivity not known 2',
      ]);
      expect(text(dialog().querySelector('.hardy'))).toBe('Hardy according to the catalog: Leek');
      expect(button('Edit forecast')).toBeDefined();
      expect(button('Close')).toBeDefined();
    });

    it('shows each frost-sensitive planting with its catalog evidence', async () => {
      await open(current(forecast(-2, 13), [frostAlert()]));

      const courgetteRow = rowOf('Courgette · Black Beauty');
      expect(text(courgetteRow.querySelector('.row__space'))).toBe('East bed');
      const courgetteEvidence = courgetteRow.querySelector('hortinis-frost-evidence')!;
      expect(
        ['.head', '.value', '.source'].map((part) => text(courgetteEvidence.querySelector(part))),
      ).toEqual([
        'Crop · Courgette',
        'Frost-sensitive',
        'GROW Edible Plant Database (opens outside Hortinis) Curator accepted Catalog 2026.12.1-internal',
      ]);
      expect(courgetteRow.querySelector('a')!.getAttribute('href')).toBe(
        'https://example.org/grow',
      );
      expect(text(rowOf('Winter squash · Rouge vif d’Étampes').querySelector('.head'))).toBe(
        'Variety · Rouge vif d’Étampes',
      );
      const cucumberEvidence = rowOf('Mini cucumber').querySelector('hortinis-frost-evidence');
      expect(
        ['.head', '.value', '.source'].map((part) => text(cucumberEvidence!.querySelector(part))),
      ).toEqual([
        'Broader crop · Cucumber',
        'Frost-sensitive',
        'Garden notes Not reviewed Catalog 2026.12.1-internal',
      ]);
      expect(cucumberEvidence!.querySelector('a')).toBeNull();
      expect(addButton('Protect from frost: Courgette')).not.toBeNull();
    });

    it('says why a sensitivity is not known', async () => {
      await open(current(forecast(-2, 13), [frostAlert()]));

      expect(text(rowOf('Tomato').querySelector('.line'))).toBe(
        'The catalog doesn’t say whether Tomato is frost-sensitive.',
      );
      expect(text(rowOf('Lemon thyme').querySelector('.line'))).toBe(
        '“Lemon thyme” is your own crop name, so the catalog can’t say.',
      );
      expect(addButton('Protect from frost: Lemon thyme')).not.toBeNull();
    });

    it('shows the frost view in French, without the crop name in the not-known line', async () => {
      TestBed.inject(AppLanguage).select('fr');
      await open(current(forecast(-2, 13), [frostAlert()]));

      expect(text(dialog().querySelector('h2'))).toBe('Prévision');
      expect(text(dialog().querySelector('.head__date'))).toBe('Mercredi 6 mai');
      expect(text(dialog().querySelector('.head__temperatures'))).toBe('Min. −2 °C · Max. 13 °C');
      expect(all('.group').map(text)).toEqual([
        'Sensibles au gel 3',
        'Sensibilité au gel inconnue 2',
      ]);
      expect(text(rowOf('Tomate').querySelector('.line'))).toBe(
        'Le catalogue ne précise pas sa sensibilité au gel.',
      );
      expect(text(dialog().querySelector('.adds'))).toBe(
        'Ajouter la tâche crée « Protéger du gel », à faire aujourd’hui.',
      );
      expect(text(dialog().querySelector('.hardy'))).toBe('Rustiques selon le catalogue : Poireau');
      expect(
        dialog().querySelector('button[aria-label="Ajouter la tâche : Protéger du gel : Potiron"]'),
      ).not.toBeNull();
    });

    it('shows tables on a larger screen, with Edit forecast beside the header', async () => {
      wide.set(true);
      await open(current(forecast(-2, 13), [frostAlert()]));

      const tables = all('table');
      expect(tables).toHaveLength(2);
      expect(all('th', tables[0]).map(text)).toEqual([
        'Planting',
        'Space',
        'What the catalog says',
        'Action',
      ]);
      expect(all('tbody tr', tables[0]).map((tr) => text(tr.querySelector('td')))).toEqual([
        'Courgette · Black Beauty',
        'Winter squash · Rouge vif d’Étampes',
        'Mini cucumber',
      ]);
      expect(text(dialog().querySelector('.wide-head'))).toContain('Edit forecast');
      expect(dialog().querySelector('mat-dialog-actions')).toBeNull();
      expect(dialog().querySelector('h2')!.classList).toContain('cdk-visually-hidden');
    });

    it('says nothing needs adding when every planting is hardy', async () => {
      await open(current(forecast(-2, 13), [frostAlert([], [hardy(leek), hardy(chives)])]));

      expect(all('.note').map(text)).toEqual([
        'None of your plantings is frost-sensitive or of unknown sensitivity, so there is nothing to add.',
      ]);
      expect(dialog().querySelector('.exposure')).toBeNull();
      expect(text(dialog().querySelector('.hardy'))).toBe(
        'Hardy according to the catalog: Leek and Chives',
      );
      expect(rows()).toHaveLength(0);
    });

    it('lists a planting whose task was added before the catalog classed it hardy apart', async () => {
      const listed = frostRows();
      listed.push({
        target: leek,
        frost: hardy(leek).frost,
        added: {
          taskId: 'leek-task' as HortinisUuid,
          precautionId: 'leek-key',
          due: today,
          done: false,
        },
        earlierOpen: false,
      });
      await open(current(forecast(-2, 13), [frostAlert(listed, [hardy(chives)])]));

      expect(all('.group').map(text)).toEqual([
        'Frost-sensitive 3',
        'Frost sensitivity not known 2',
        'Hardy according to the catalog, task already added 1',
      ]);
      const leekRow = rowOf('Leek');
      expect(text(leekRow.querySelector('hortinis-frost-evidence .value'))).toBe('Hardy');
      expect(text(leekRow.querySelector('.added'))).toBe('Task added · due today');
      expect(addButton('Protect from frost: Leek')).toBeNull();
      expect(text(dialog().querySelector('.hardy'))).toBe('Hardy according to the catalog: Chives');
    });

    it('names each hardy planting once, with its variety', async () => {
      const garlic = target('garlic', catalog('garlic', 'Garlic'), 'bed');
      const moreGarlic = target('garlic-2', catalog('garlic', 'Garlic'), 'herbs');
      const leekVariety = target('leek-2', catalog('leek', 'Leek'), 'patio', {
        source: 'own',
        name: 'Bleu de Solaise',
      });
      await open(
        current(forecast(-2, 13), [
          frostAlert(frostRows(), [garlic, leek, moreGarlic, leekVariety].map(hardy)),
        ]),
      );

      expect(text(dialog().querySelector('.hardy'))).toBe(
        'Hardy according to the catalog: Garlic, Leek, and Leek · Bleu de Solaise',
      );
    });

    it('lists every planting as not known, with one note, when no catalog is installed', async () => {
      const unknown: FrostClass = { kind: 'not-known', reason: 'no-catalog' };
      await open(
        current(
          forecast(-2, 13),
          [
            frostAlert(
              [courgette, leek, thyme].map((planting) => row(planting, unknown)),
              [],
            ),
          ],
          { catalog: null },
        ),
      );

      expect(all('.group').map(text)).toEqual(['Frost sensitivity not known 3']);
      expect(all('.note').map(text)).toEqual([
        'No plant catalog is installed, so Hortinis can’t tell which plantings are frost-sensitive. Every planting is listed here.',
      ]);
      expect(all('.row .line')).toHaveLength(0);
      expect(dialog().querySelector('.hardy')).toBeNull();
      expect(rows()).toHaveLength(3);
    });
  });

  it('lists every planting for heat, grouped by space, with no evidence', async () => {
    await open(current(forecast(17, 33, '2026-05-08'), [heatAlert()]));

    expect(text(dialog().querySelector('#forecast-heat'))).toBe('Heat');
    expect(text(dialog().querySelector('.rule'))).toBe(
      'High 33 °C: at or above 32 °C, Hortinis’s heat threshold.',
    );
    expect(text(dialog().querySelector('.adds'))).toBe(
      'Add task adds “Check soil near the roots”, due Fri 8 May.',
    );
    expect(dialog().querySelector('.exposure')).toBeNull();
    expect(all('.group').map(text)).toEqual(['Every planting 6']);
    expect(all('.space').map(text)).toEqual(['East bed 3', 'Patio container 2', 'Herb spiral 1']);
    expect(all('.row__space')).toHaveLength(0);
    expect(all('hortinis-frost-evidence')).toHaveLength(0);
    expect(addButton('Check soil near the roots: Tomato')).not.toBeNull();
  });

  it('offers jump chips when frost and heat both apply', async () => {
    await open(current(forecast(0, 32, '2026-05-07'), [frostAlert(), heatAlert()]));

    const chips = all('.jump button');
    expect(chips.map(text)).toEqual(['Frost · 5', 'Heat · 6']);
    await click(chips[1]);
    expect(document.activeElement).toBe(dialog().querySelector('#forecast-heat'));
  });

  it('says when no threshold is crossed', async () => {
    await open(current(forecast(4, 15), []));

    expect([
      text(dialog().querySelector('.no-alert h3')),
      text(dialog().querySelector('.no-alert p')),
    ]).toEqual([
      'No frost or heat alert',
      'Hortinis has no alert for this forecast: the low stays above 0 °C and the high below 32 °C.',
    ]);
    expect(all('section.alert')).toHaveLength(0);
    expect(button('Edit forecast')).toBeDefined();
  });

  it('says each alert has nothing to add in a garden without plantings', async () => {
    await open(current(forecast(0, 32), [frostAlert([], []), heatAlert([])], { plantings: 0 }));

    expect(all('.note').map(text)).toEqual([
      'This garden has no plantings yet, so there is nothing to add.',
      'This garden has no plantings yet, so there is nothing to add.',
    ]);
    expect(rows()).toHaveLength(0);
  });

  it('shows an expired forecast greyed, with no alerts and Enter a new forecast', async () => {
    await open({
      status: 'expired',
      forecast: { ...forecast(-1, 12, '2026-05-04'), enteredOn: '2026-05-02' as LocalDate },
    });

    expect(text(dialog().querySelector('.head__kicker'))).toBe('Forecast needs updating');
    expect(dialog().querySelector('.head--old')).not.toBeNull();
    expect(all('.expired p').map(text)).toEqual([
      'Your forecast was for Monday 4 May, which has passed, so Hortinis shows no alerts for it.',
      'Tasks you added from it stay on Tasks, done or not.',
    ]);
    expect(all('section.alert')).toHaveLength(0);
    await click(button('Enter a new forecast'));
    expect(enter).toHaveBeenCalledWith(undefined);
  });

  it('opens Edit forecast and returns focus to the date once saved', async () => {
    enter.mockResolvedValue(true);
    const value = forecast(-2, 13);
    await open(current(value, [frostAlert()]));
    (dialog().querySelector('.foot button') as HTMLElement).focus();

    await click(button('Edit forecast'));
    expect(enter).toHaveBeenCalledWith(value);
    expect(document.activeElement).toBe(dialog().querySelector('.head__date'));

    await click(button('Close'));
    expect(closed).toBe(true);
  });

  describe('Add task', () => {
    it('adds the task, says so in place with focus, and offers Undo', async () => {
      const value = forecast(-2, 13);
      addPrecautionTask.mockImplementation(async () => {
        setAdded('courgette', true);
        return {
          ok: true,
          value: { taskId: 'task' as HortinisUuid, precautionId: 'key', due: today },
        };
      });
      await open(current(value, [frostAlert()]));

      await click(addButton('Protect from frost: Courgette'));
      expect(addPrecautionTask).toHaveBeenCalledWith(
        value,
        'courgette',
        'frost',
        expect.any(String),
        'Protect from frost: Courgette',
      );
      const added = rowOf('Courgette · Black Beauty').querySelector<HTMLElement>('.added');
      expect(text(added)).toBe('Task added · due today');
      expect(document.activeElement).toBe(added);
      expect(addButton('Protect from frost: Courgette')).toBeNull();
      expect(snackBar()).toBe('Task added, due today. Undo');

      undoAddPrecautionTask.mockImplementation(async () => {
        setAdded('courgette', false);
        return { ok: true };
      });
      await click(body().querySelector<HTMLElement>('mat-snack-bar-container button'));
      expect(undoAddPrecautionTask).toHaveBeenCalledWith(gardenId, 'key', 'task');
      expect(document.activeElement).toBe(addButton('Protect from frost: Courgette'));
    });

    it.each([
      [
        'fails',
        () => Promise.resolve({ ok: false as const, failure: 'task-unavailable' as const }),
      ],
      ['throws', () => Promise.reject(new Error('Undo failed.'))],
    ])('says so when Undo %s, and keeps Task added', async (_, undo) => {
      addPrecautionTask.mockImplementation(async () => {
        setAdded('courgette', true);
        return {
          ok: true,
          value: { taskId: 'task' as HortinisUuid, precautionId: 'key', due: today },
        };
      });
      undoAddPrecautionTask.mockImplementation(undo);
      await open(current(forecast(-2, 13), [frostAlert()]));
      await click(addButton('Protect from frost: Courgette'));

      await click(body().querySelector<HTMLElement>('mat-snack-bar-container button'));
      expect(undoAddPrecautionTask).toHaveBeenCalledTimes(1);
      expect(snackBar()).toBe('Could not undo.');
      expect(text(rowOf('Courgette · Black Beauty').querySelector('.added'))).toBe(
        'Task added · due today',
      );
    });

    it('writes once when Add task is tapped twice', async () => {
      let finish: () => void = () => undefined;
      addPrecautionTask.mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () =>
              resolve({
                ok: true,
                value: { taskId: 'task' as HortinisUuid, precautionId: 'key', due: today },
              });
          }),
      );
      await open(current(forecast(-2, 13), [frostAlert()]));
      const add = addButton('Protect from frost: Courgette')!;
      add.click();
      add.click();
      await stable();
      expect(text(add)).toBe('Adding…');
      finish();
      await stable();
      expect(addPrecautionTask).toHaveBeenCalledTimes(1);
    });

    it('shows a failure in the row, then tries again with the same task', async () => {
      addPrecautionTask.mockResolvedValueOnce({ ok: false, failure: 'forecast-changed' });
      await open(current(forecast(-2, 13), [frostAlert()]));

      await click(addButton('Protect from frost: Tomato'));
      const failure = rowOf('Tomato').querySelector('.row__failure');
      expect(failure!.getAttribute('role')).toBe('alert');
      expect(text(failure)).toBe('Could not add the task. Nothing was saved. Try again');
      expect(addButton('Protect from frost: Tomato')).toBeNull();

      await click(button('Try again', rowOf('Tomato')));
      expect(addPrecautionTask).toHaveBeenCalledTimes(2);
      expect(addPrecautionTask.mock.calls[1]![3]).toBe(addPrecautionTask.mock.calls[0]![3]);
      expect(rowOf('Tomato').querySelector('.row__failure')).toBeNull();
    });

    it('keeps Add task with a line when an earlier forecast’s task is open', async () => {
      const listed = frostRows();
      listed[0] = { ...listed[0]!, earlierOpen: true };
      await open(current(forecast(-1, 12, '2026-05-07'), [frostAlert(listed)]));

      expect(text(rowOf('Courgette · Black Beauty').querySelector('.line--earlier'))).toBe(
        'A frost task from your earlier forecast is open',
      );
      expect(addButton('Protect from frost: Courgette')).not.toBeNull();
    });
  });

  it('shows the example labelled, with Add task disabled, and saves nothing', async () => {
    await open(
      {
        ...current({ ...forecast(-2, 14), source: 'example' }, [frostAlert()]),
      },
      { example: true },
    );

    expect(text(dialog().querySelector('h2'))).toBe('Example forecast');
    expect(text(dialog().querySelector('.sheet__head .tag'))).toBe('Example');
    expect(text(dialog().querySelector('.example-banner'))).toBe(
      'Example only, applied to your own plantings. Nothing is saved and no task can be added.',
    );
    expect(text(dialog().querySelector('.head__by'))).toBe(
      'Not your forecast · made up by Hortinis to show how alerts work',
    );
    expect(text(dialog().querySelector('#forecast-frost'))).toBe('Frost Example');
    const adds = all('button.add');
    expect(adds).toHaveLength(5);
    expect(adds.every((add) => (add as HTMLButtonElement).disabled)).toBe(true);
    expect(adds[0]!.getAttribute('aria-describedby')).toBe('example-hint-frost');
    expect(text(dialog().querySelector('#example-hint-frost'))).toBe(
      'Enter your forecast to add tasks.',
    );
    expect(text(dialog().querySelector('.note--end'))).toContain('Heat works the same way');
    expect(button('Edit forecast')).toBeUndefined();

    await click(adds[0]);
    expect(addPrecautionTask).not.toHaveBeenCalled();
    await click(button('Enter my forecast'));
    expect(closed).toBe(true);
  });
});
