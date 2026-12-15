import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { GardenPlan, type PlanSpace } from './garden-plan';

const space = (number: number, name: string, extra: Partial<PlanSpace> = {}): PlanSpace => ({
  id: `space-${number}` as HortinisUuid,
  name,
  number,
  growing: 0,
  ...extra,
});

const spaces: PlanSpace[] = [
  space(1, 'East bed', { rectangle: { x: 9.5, y: 0.5, width: 2, length: 7 }, growing: 4 }),
  space(2, 'Patio container', { rectangle: { x: 0.5, y: 6.6, width: 1.2, length: 0.8 } }),
  space(3, 'Herb spiral', { growing: 2 }),
  space(4, 'North bed', { rectangle: { x: 0.5, y: 0.5, width: 6, length: 1.2 }, growing: 2 }),
  space(5, 'West bed', { rectangle: { x: 0.5, y: 2.5, width: 4, length: 3 }, growing: 3 }),
];

describe('GardenPlan', () => {
  let fixture: ComponentFixture<GardenPlan>;
  const root = () => fixture.nativeElement as HTMLElement;
  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const shapes = () => Array.from(root().querySelectorAll<SVGGElement>('g.space'));
  const legend = () => Array.from(root().querySelectorAll('.legend li'), text);
  const shape = (id: string) => root().querySelector<SVGGElement>(`g[data-space="${id}"]`)!;

  async function render(inputs: Partial<Record<string, unknown>> = {}): Promise<void> {
    fixture = TestBed.createComponent(GardenPlan);
    fixture.componentRef.setInput('size', { width: 12, length: 8 });
    fixture.componentRef.setInput('spaces', spaces);
    fixture.componentRef.setInput('label', 'Plan: Home');
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
  }

  it('draws each drawn space with its walk number, its name when it fits and its name', async () => {
    await render();

    expect(root().querySelector('svg')?.getAttribute('aria-label')).toBe('Plan: Home');
    expect(shapes().map((g) => g.getAttribute('data-space'))).toEqual([
      'space-1',
      'space-2',
      'space-4',
      'space-5',
    ]);
    expect(shapes().map((g) => text(g.querySelector('.badge-text')))).toEqual(['1', '2', '4', '5']);
    // The 1.2 m container is too narrow for its name; North bed shows it.
    expect(text(shape('space-2').querySelector('.name'))).toBe('');
    expect(text(shape('space-4').querySelector('.name'))).toBe('North bed');
    expect(shapes().map((g) => g.getAttribute('aria-label'))).toEqual([
      'Space 1: East bed, 4 growing',
      'Space 2: Patio container, Empty',
      'Space 4: North bed, 2 growing',
      'Space 5: West bed, 3 growing',
    ]);
    expect(shapes().every((g) => g.getAttribute('role') === 'button')).toBe(true);
    expect(shape('space-2').classList).toContain('space--empty');
    expect(legend()).toEqual(['Growing now', 'Empty']);
  });

  it('gives a tiny space a target of at least 48 px', async () => {
    await render();

    const target = shape('space-2').querySelector('.target')!;
    expect(Number(target.getAttribute('width'))).toBeGreaterThanOrEqual(48);
    expect(Number(target.getAttribute('height'))).toBeGreaterThanOrEqual(48);
    // A long, thin bed gets a taller target; a large one needs none.
    expect(Number(shape('space-4').querySelector('.target')!.getAttribute('height'))).toBe(48);
    expect(shape('space-5').querySelector('.target')).toBeNull();
  });

  it('chooses a space on a tap, Enter or Space', async () => {
    await render();
    const chosen: string[] = [];
    fixture.componentInstance.selectSpace.subscribe(({ name }) => chosen.push(name));

    shape('space-4').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    shape('space-1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    shape('space-2').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));

    expect(chosen).toEqual(['North bed', 'East bed', 'Patio container']);
  });

  it('shows growing counts on desktop and marks the selected space', async () => {
    await render({ detail: true, selectedId: 'space-4' });

    expect(text(shape('space-5').querySelector('.detail'))).toBe('3 growing');
    expect(shape('space-4').classList).toContain('space--selected');
    expect(shape('space-5').classList).not.toContain('space--selected');
  });

  it('says when no space is drawn, without a legend', async () => {
    await render({ spaces: [spaces[2]], emptyText: 'No space on the plan yet' });

    expect(shapes()).toEqual([]);
    expect(text(root().querySelector('.empty-text'))).toBe('No space on the plan yet');
    expect(root().querySelector('.legend')).toBeNull();
  });

  it('names spaces in French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await render();

    expect(shape('space-1').getAttribute('aria-label')).toBe('Espace 1 : East bed, 4 en culture');
    expect(shape('space-2').getAttribute('aria-label')).toBe('Espace 2 : Patio container, Vide');
    expect(legend()).toEqual(['En culture', 'Vide']);
  });

  it('keeps a long, narrow garden on screen', async () => {
    await render({ size: { width: 0.8, length: 25 }, spaces: [] });

    expect(Number(root().querySelector('svg')!.getAttribute('height'))).toBeLessThanOrEqual(564);
    // Narrower than the box, it is centred.
    const ground = root().querySelector('.ground')!;
    const x = Number(ground.getAttribute('x'));
    expect(x + Number(ground.getAttribute('width')) / 2).toBeCloseTo(160);
  });

  afterEach(() => {
    TestBed.inject(AppLanguage).select('en');
  });
});
