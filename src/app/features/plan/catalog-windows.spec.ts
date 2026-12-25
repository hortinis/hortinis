import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { AppLanguage } from '../../localization/app-language';
import { CLOCK, fixedClock } from '../../utils/clock';
import { type CatalogWindowItem } from '../suggestion';
import { CatalogWindows, type UsedWindow } from './catalog-windows';

const item: CatalogWindowItem = {
  ruleId: 'rule',
  action: 'sow_indoors_or_undercover',
  timing: { kind: 'dates', start: { month: 2, day: 29 }, end: { month: 3, day: 31 } },
  regions: ['France (Bordeaux)'],
  growingSystem: 'indoor_or_undercover',
  qualifications: [],
  scope: 'crop',
  subjectId: 'crop',
  subjectNames: { en: 'Crop' },
  reviewStatus: 'accepted',
  release: '1.0.0',
};

describe('CatalogWindows', () => {
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [{ provide: CLOCK, useValue: fixedClock(new Date(2026, 4, 12, 10)) }],
    }),
  );

  async function render() {
    const fixture = TestBed.createComponent(CatalogWindows);
    fixture.componentRef.setInput('windows', {
      status: 'windows',
      release: '1.0.0',
      items: [item],
    });
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  async function renderForDates(shown: CatalogWindowItem) {
    const fixture = TestBed.createComponent(CatalogWindows);
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    const emitted: UsedWindow[] = [];
    fixture.componentInstance.useWindow.subscribe((used) => {
      emitted.push(used);
      fixture.componentRef.setInput('used', used);
    });
    fixture.componentRef.setInput('useDates', true);
    fixture.componentRef.setInput('windows', {
      status: 'windows',
      release: '1.0.0',
      items: [shown],
    });
    await fixture.whenStable();
    return { fixture, root, emitted, button: () => root.querySelector<HTMLElement>('button') };
  }

  afterEach(() => TestBed.inject(AppLanguage).select('en'));

  it('shows 29 February as written, in English and French', async () => {
    const root = await render();
    expect(text(root.querySelector('.window__when'))).toBe('29 February to 31 March');

    TestBed.inject(AppLanguage).select('fr');
    const french = await render();
    expect(text(french.querySelector('.window__when'))).toBe('Du 29 février au 31 mars');
  });

  it('offers no dates to use unless its parent asks', async () => {
    expect((await render()).querySelector('button')).toBeNull();
  });

  it('hands over the next occurrence, says so politely and keeps focus', async () => {
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    const { fixture, emitted, button, root } = await renderForDates(item);
    const use = button()!;
    expect(text(use)).toBe('Use these dates');
    expect(use.getAttribute('aria-label')).toBe(
      'Use these dates: 29 February to 31 March, France (Bordeaux) · Indoors or under cover',
    );

    use.focus();
    use.click();
    await fixture.whenStable();

    expect(emitted).toEqual([
      { ruleId: 'rule', window: { start: '2027-02-28', end: '2027-03-31' } },
    ]);
    expect(text(button())).toMatch(/^Used: 28 Feb – 31 Mar 2027$/);
    expect(button()?.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(use);
    expect(announce).toHaveBeenCalledWith(expect.stringContaining('2027'), 'polite');

    use.click();
    expect(emitted).toHaveLength(1);
    fixture.componentRef.setInput('used', null);
    await fixture.whenStable();
    expect(text(button())).toBe('Use these dates');
    root.remove();
  });

  it('writes both years of a window over the year end, in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    const { fixture, emitted, button, root } = await renderForDates({
      ...item,
      timing: { kind: 'dates', start: { month: 11, day: 1 }, end: { month: 2, day: 15 } },
    });
    expect(text(button())).toBe('Utiliser ces dates');
    button()!.click();
    await fixture.whenStable();

    expect(emitted[0]?.window).toEqual({ start: '2026-11-01', end: '2027-02-15' });
    expect(text(button())).toContain('Utilisées :');
    expect(text(button())).toContain('2026');
    expect(text(button())).toContain('2027');
    root.remove();
  });

  it('has no dates to use for a window with conditions only', async () => {
    const { button, root } = await renderForDates({
      ...item,
      timing: {
        kind: 'conditions',
        season: 'spring',
        conditions: [{ kind: 'air-temperature', reliablyAbove: 12 }],
      },
    });
    expect(button()).toBeNull();
    expect(text(root)).toContain('Conditions only, so no dates to use.');
    root.remove();
  });
});
