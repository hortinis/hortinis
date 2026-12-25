import { ApplicationRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { AppLanguage } from '../../localization/app-language';
import { CLOCK, fixedClock } from '../../utils/clock';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type ProjectView } from '../crop-project';
import { type Planting } from '../planting';
import { type Suggestion } from '../suggestion';
import { type Task } from '../task';
import { SpaceWork } from './space-work';

const plantingId = '0190a6b0-0000-7000-8000-000000000001' as HortinisUuid;
const spaceId = '0190a6b0-0000-7000-8000-000000000003' as HortinisUuid;
const gardenId = '0190a6b0-0000-7000-8000-000000000002' as HortinisUuid;

const radish: Planting = {
  id: plantingId,
  gardenId,
  spaceId,
  crop: { source: 'own', name: 'Radish' },
  start: 'sown',
  date: '2026-05-08' as LocalDate,
};

function check(kind: Suggestion['check']): Suggestion {
  const base = {
    id: `${gardenId}:${plantingId}:${kind}:1`,
    gardenId,
    plantingId,
    episode: 1,
    state: { kind: 'open' },
    target: {
      kind: 'planting',
      plantingId,
      spaceId,
      spaceName: 'East bed',
      crop: { source: 'own', name: 'Radish' },
    },
  } as const;
  return kind === 'watering'
    ? {
        ...base,
        check: kind,
        observedOn: '2026-06-16' as LocalDate,
        firstObservedOn: '2026-06-16' as LocalDate,
        dryChecks: 1,
      }
    : {
        ...base,
        check: kind,
        dueOn: '2026-06-10' as LocalDate,
        record: { start: 'sown', date: '2026-05-08' as LocalDate },
        timing: {
          factId: 'f',
          scope: 'crop',
          from: 'sown',
          startOn: '2026-05-08' as LocalDate,
          amount: 4,
          unit: 'wk',
        },
      };
}

describe('SpaceWork suggestion marks', () => {
  let fixture: ComponentFixture<SpaceWork>;
  const wide = signal(false);
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const marks = () =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.mark'), (mark) => [
      mark.querySelector('mat-icon')?.getAttribute('data-mat-icon-name'),
      // The phone mark's visible title is hidden from assistive tech; its label says it once.
      text(mark.querySelector('span[aria-hidden="true"]') ?? mark.querySelector('span')),
    ]);

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(SpaceWork);
    fixture.componentRef.setInput('plantings', [radish]);
    fixture.componentRef.setInput('suggestions', [
      check('harvest'),
      check('emergence'),
      check('watering'),
    ]);
    await TestBed.inject(ApplicationRef).whenStable();
  }

  beforeEach(() => {
    wide.set(false);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: CLOCK, useValue: fixedClock(new Date(2026, 5, 16, 10)) },
        { provide: Device, useValue: { wide } },
      ],
    });
    TestBed.inject(AppLanguage).select('en');
  });

  it('marks each open check under the planting with its icon and title', async () => {
    await render();

    expect(marks()).toEqual([
      ['harvest', 'Is Radish ready to harvest?'],
      ['sown', 'Has Radish come up?'],
      ['water', 'Water Radish'],
    ]);
    const row = (fixture.nativeElement as HTMLElement).querySelector('.planting__main');
    expect(text(row)).toContain('Suggestion: Has Radish come up?');
  });

  it('opens a sowing check from its mark on a larger screen, and names it in French', async () => {
    wide.set(true);
    await render();
    const opened: Suggestion[] = [];
    fixture.componentInstance.openSuggestion.subscribe((suggestion) => opened.push(suggestion));

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.mark--button')!
      .click();
    expect(opened.map(({ check }) => check)).toEqual(['harvest']);

    TestBed.inject(AppLanguage).select('fr');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.mark--button'), (b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual([
      'Suggestion : Radish : récolte possible ?',
      'Suggestion : Radish : levée visible ?',
      'Suggestion : Arroser : Radish',
    ]);
  });

  it('shows the amount and the repeat of a planned project, also while it waits', async () => {
    const view = (id: string, wait: ProjectView['status']['wait']): ProjectView => ({
      project: {
        id: id as HortinisUuid,
        gardenId,
        spaceId,
        crop: { source: 'own', name: 'Radish' },
        start: 'sown',
        amount: 60,
        repeat: { index: 2, count: 4 },
        window: { start: '2026-06-10' as LocalDate, end: '2026-06-30' as LocalDate },
        earlierWindows: [],
      },
      spaceName: 'East bed',
      status: { timing: 'open', wait },
    });
    await render();
    fixture.componentRef.setInput('planned', [
      view('a', { kind: 'none' }),
      view('b', { kind: 'waiting', plantings: [radish] }),
    ]);
    await TestBed.inject(ApplicationRef).whenStable();
    const lines = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.project__line'), text);
    expect(lines()).toEqual([
      'Sow · 10–30 June · 60 seeds · Sowing 2 of 4',
      '60 seeds · Sowing 2 of 4',
    ]);

    TestBed.inject(AppLanguage).select('fr');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(lines()[1]).toBe('60 graines · Semis 2 sur 4');
  });

  it('says under Due here which tasks come from the forecast, frost or heat', async () => {
    const forecastTask = (warning: 'frost' | 'heat', title: string): Task => ({
      id: `${warning}-task` as HortinisUuid,
      gardenId,
      title,
      due: '2026-06-16' as LocalDate,
      target: {
        kind: 'planting',
        plantingId,
        spaceId,
        spaceName: 'East bed',
        crop: { source: 'own', name: 'Radish' },
      },
      precautionId: `${gardenId}:${plantingId}:${warning}:2026-06-17`,
    });
    fixture = TestBed.createComponent(SpaceWork);
    fixture.componentRef.setInput('plantings', [radish]);
    fixture.componentRef.setInput('tasks', [
      forecastTask('frost', 'Protect from frost: Radish'),
      forecastTask('heat', 'Check soil near the roots: Radish'),
      { id: 'own' as HortinisUuid, gardenId, title: 'Weed the paths' },
    ]);
    await TestBed.inject(ApplicationRef).whenStable();

    const lines = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.task'),
      (task) => {
        const from = task.querySelector('.task__forecast');
        return [
          text(task.querySelector('.task__title')),
          text(from),
          from?.querySelector('mat-icon')?.getAttribute('data-mat-icon-name') ?? null,
        ];
      },
    );
    expect(lines).toEqual([
      ['Protect from frost: Radish', 'From the forecast', 'snowflake'],
      ['Check soil near the roots: Radish', 'From the forecast', 'sun'],
      ['Weed the paths', '', null],
    ]);
  });
});
