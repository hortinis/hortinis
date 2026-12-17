import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Rectangle } from '../space';
import { GardenPlan, type PlanSpace } from './garden-plan';
import { PlanEditor } from './plan-editor';

const raspberry: PlanSpace = {
  id: 'r' as HortinisUuid,
  name: 'Raspberry row',
  number: 6,
  growing: 1,
};
const north: PlanSpace = {
  id: 'n' as HortinisUuid,
  name: 'North bed',
  number: 4,
  growing: 2,
  rectangle: { x: 0.5, y: 0.5, width: 6, length: 1.2 },
};

/*
 * jsdom lays nothing out, so the editor uses its 320 px fallback width and the SVG sits at the
 * page's top-left. The 12 × 8 m garden starts after the rulers, at x = 28 and y = 20. A metre
 * is 260 / 12 px on a phone, which keeps 30 px right for the corner handle, and 282 / 12 px on
 * desktop, which keeps 8 px for the handles.
 */
type Handles = 'corner' | 'eight';
const metre = (handles: Handles) => (handles === 'corner' ? 260 : 282) / 12;
const px = (metres: number, handles: Handles, axis: 'x' | 'y') =>
  (axis === 'x' ? 28 : 20) + metres * metre(handles);

describe('PlanEditor', () => {
  let fixture: ComponentFixture<PlanEditor>;
  const root = () => fixture.nativeElement as HTMLElement;
  const svg = () => root().querySelector('svg')!;
  const edited = () => root().querySelector<SVGGElement>('g.space--edited')!;
  const draft = () => fixture.componentInstance.draft();

  async function render(handles: 'corner' | 'eight', start?: Rectangle): Promise<void> {
    fixture = TestBed.createComponent(PlanEditor);
    fixture.componentRef.setInput('size', { width: 12, length: 8 });
    fixture.componentRef.setInput('spaces', [north, raspberry]);
    fixture.componentRef.setInput('editedId', raspberry.id);
    fixture.componentRef.setInput('label', 'Place Raspberry row');
    fixture.componentRef.setInput('handles', handles);
    fixture.componentInstance.draft.set(start);
    await fixture.whenStable();
  }

  function pointer(
    target: Element,
    type: string,
    x: number,
    y: number,
    extra: PointerEventInit = {},
  ): void {
    target.dispatchEvent(
      new PointerEvent(type, {
        clientX: x,
        clientY: y,
        bubbles: true,
        pointerId: 1,
        isPrimary: true,
        ...extra,
      }),
    );
  }

  async function drag(
    from: Element,
    metres: [number, number],
    by: [number, number],
    handles: Handles,
    extra: PointerEventInit = {},
  ) {
    const [x, y] = [px(metres[0], handles, 'x'), px(metres[1], handles, 'y')];
    pointer(from, 'pointerdown', x, y, extra);
    pointer(svg(), 'pointermove', x + by[0] * metre(handles), y + by[1] * metre(handles));
    pointer(svg(), 'pointerup', 0, 0);
    await fixture.whenStable();
  }

  function key(target: Element, key: string, options: KeyboardEventInit = {}): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...options }));
  }

  it('moves the shape by dragging it and resizes it by its corner handle, snapped to 0.1 m', async () => {
    await render('corner', { x: 5.5, y: 4.5, width: 2, length: 1 });

    await drag(edited(), [6, 5], [1.04, -0.52], 'corner');
    expect(draft()).toEqual({ x: 6.5, y: 4, width: 2, length: 1 });

    await drag(root().querySelector('g.corner')!, [8.5, 5], [2.5, -0.4], 'corner');
    expect(draft()).toEqual({ x: 6.5, y: 4, width: 4.5, length: 0.6 });
  });

  it('moves and resizes with a finger as it does with a mouse', async () => {
    await render('corner', { x: 5.5, y: 4.5, width: 2, length: 1 });
    const swipe = async (from: Element, metres: [number, number], by: [number, number]) => {
      const [x, y] = [px(metres[0], 'corner', 'x'), px(metres[1], 'corner', 'y')];
      const touch = { pointerType: 'touch' };
      pointer(from, 'pointerdown', x, y, touch);
      const [toX, toY] = [x + by[0] * metre('corner'), y + by[1] * metre('corner')];
      pointer(svg(), 'pointermove', toX, toY, touch);
      pointer(svg(), 'pointerup', toX, toY, touch);
      await fixture.whenStable();
    };

    await swipe(edited(), [6, 5], [1.04, -0.52]);
    expect(draft()).toEqual({ x: 6.5, y: 4, width: 2, length: 1 });

    await swipe(root().querySelector('g.corner')!, [8.5, 5], [2.5, -0.4]);
    expect(draft()).toEqual({ x: 6.5, y: 4, width: 4.5, length: 0.6 });
  });

  it('keeps a moved shape inside the garden', async () => {
    await render('corner', { x: 9, y: 6.5, width: 2, length: 1 });

    await drag(edited(), [10, 7], [5, 5], 'corner');
    expect(draft()).toEqual({ x: 10, y: 7, width: 2, length: 1 });
  });

  it('moves with the arrows, 1 m with Shift, resizes with Alt and saves with Enter', async () => {
    await render('corner', { x: 5.5, y: 4.5, width: 2, length: 1 });
    const saved: number[] = [];
    fixture.componentInstance.save.subscribe(() => saved.push(1));

    for (let index = 0; index < 5; index++) {
      key(edited(), 'ArrowRight');
    }
    key(edited(), 'ArrowUp', { shiftKey: true });
    key(edited(), 'ArrowRight', { altKey: true });
    key(edited(), 'ArrowUp', { altKey: true });
    key(edited(), 'Enter');

    expect(draft()).toEqual({ x: 6, y: 3.5, width: 2.1, length: 0.9 });
    expect(saved).toEqual([1]);
  });

  it('resizes with the arrows on the corner handle, never below 0.1 m', async () => {
    await render('corner', { x: 0, y: 0, width: 0.2, length: 0.2 });
    const corner = root().querySelector('g.corner')!;

    expect(corner.getAttribute('aria-label')).toBe('Resize Raspberry row');
    expect(edited().getAttribute('aria-label')).toBe('Move Raspberry row');
    key(corner, 'ArrowLeft');
    key(corner, 'ArrowLeft');
    key(corner, 'ArrowDown', { shiftKey: true });

    expect(draft()).toEqual({ x: 0, y: 0, width: 0.1, length: 1.2 });
  });

  it('dims the other spaces on a phone and lets them be chosen on desktop', async () => {
    await render('corner', { x: 5.5, y: 4.5, width: 2, length: 1 });
    const other = () => root().querySelector<SVGGElement>('g[data-space="n"]')!;
    expect(other().classList).toContain('space--dim');
    expect(other().getAttribute('tabindex')).toBeNull();

    await render('eight', { x: 5.5, y: 4.5, width: 2, length: 1 });
    fixture.componentRef.setInput('selectable', true);
    await fixture.whenStable();
    const chosen: string[] = [];
    fixture.componentInstance.selectSpace.subscribe(({ name }) => chosen.push(name));

    expect(other().getAttribute('aria-label')).toBe('Space 4: North bed, 2 growing');
    expect(root().querySelectorAll('g.handle')).toHaveLength(8);
    other().dispatchEvent(new FocusEvent('focus'));
    expect(chosen).toEqual(['North bed']);
  });

  it('resizes from any of the eight handles', async () => {
    await render('eight', { x: 2, y: 2, width: 2, length: 2 });

    await drag(root().querySelector('g[data-handle="nw"]')!, [2, 2], [-1, -0.5], 'eight');
    expect(draft()).toEqual({ x: 1, y: 1.5, width: 3, length: 2.5 });

    await drag(root().querySelector('g[data-handle="e"]')!, [4, 3], [0.5, 3], 'eight');
    expect(draft()).toEqual({ x: 1, y: 1.5, width: 3.5, length: 2.5 });
  });

  it('draws an undrawn space by dragging on the plan', async () => {
    await render('eight', undefined);
    fixture.componentRef.setInput('drawing', true);
    await fixture.whenStable();
    const ended: number[] = [];
    fixture.componentInstance.drawn.subscribe(() => ended.push(1));

    await drag(svg(), [5.52, 4.6], [3.5, 0.6], 'eight');

    expect(draft()).toEqual({ x: 5.5, y: 4.6, width: 3.5, length: 0.6 });
    expect(ended).toEqual([1]);
  });

  it('outlines the draft and the overlapped space in red', async () => {
    await render('corner', { x: 1, y: 1, width: 2, length: 1 });
    fixture.componentRef.setInput('invalid', true);
    fixture.componentRef.setInput('overlapId', 'n');
    await fixture.whenStable();

    expect(edited().classList).toContain('space--error');
    expect(root().querySelector('g[data-space="n"]')?.classList).toContain('space--error');
    expect(root().querySelector('.size-badge')?.textContent?.trim()).toBe('2 × 1 m');
  });

  it('ignores a right-click and a second finger', async () => {
    const start = { x: 5.5, y: 4.5, width: 2, length: 1 };
    await render('corner', start);

    await drag(edited(), [6, 5], [1, 1], 'corner', { button: 2 });
    await drag(root().querySelector('g.corner')!, [8.5, 5], [1, 1], 'corner', { isPrimary: false });
    expect(draft()).toEqual(start);

    await render('eight', undefined);
    fixture.componentRef.setInput('drawing', true);
    await fixture.whenStable();
    await drag(svg(), [1, 1], [2, 2], 'eight', { button: 2 });
    expect(draft()).toBeUndefined();
  });

  it('moves exactly 0.1 m with an arrow and 1 m with Shift, from any position', async () => {
    await render('corner', { x: 1.25, y: 2.33, width: 2, length: 1 });

    key(edited(), 'ArrowRight');
    key(edited(), 'ArrowDown', { shiftKey: true });
    key(edited(), 'ArrowLeft', { altKey: true });
    expect(draft()).toEqual({ x: 1.35, y: 3.33, width: 1.9, length: 1 });
  });

  it('keeps a long, narrow garden within reach', async () => {
    fixture = TestBed.createComponent(PlanEditor);
    fixture.componentRef.setInput('size', { width: 0.8, length: 25 });
    fixture.componentRef.setInput('spaces', []);
    fixture.componentRef.setInput('label', 'Plan');
    await fixture.whenStable();

    expect(Number(svg().getAttribute('height'))).toBeLessThanOrEqual(360 + 18 + 4 + 52);
  });

  it('draws a bounded grid in a huge garden', async () => {
    fixture = TestBed.createComponent(PlanEditor);
    fixture.componentRef.setInput('size', { width: 1250000, length: 8 });
    fixture.componentRef.setInput('spaces', []);
    fixture.componentRef.setInput('label', 'Plan');
    await fixture.whenStable();

    expect(root().querySelectorAll('.grid line').length).toBeLessThanOrEqual(2 * 41);
  });

  it('follows only the pointer that started a drag', async () => {
    await render('corner', { x: 5.5, y: 4.5, width: 2, length: 1 });
    const [x, y] = [px(6, 'corner', 'x'), px(5, 'corner', 'y')];

    pointer(edited(), 'pointerdown', x, y);
    // A second finger moves, lifts and is cancelled: the drag goes on.
    pointer(svg(), 'pointermove', x + 3 * metre('corner'), y, { pointerId: 2, isPrimary: false });
    pointer(svg(), 'pointerup', 0, 0, { pointerId: 2, isPrimary: false });
    pointer(svg(), 'pointercancel', 0, 0, { pointerId: 2, isPrimary: false });
    pointer(svg(), 'pointermove', x + metre('corner'), y + metre('corner'));
    await fixture.whenStable();
    expect(draft()).toEqual({ x: 6.5, y: 5.5, width: 2, length: 1 });

    pointer(svg(), 'pointerup', 0, 0);
    pointer(svg(), 'pointermove', x + 2 * metre('corner'), y);
    expect(draft()).toEqual({ x: 6.5, y: 5.5, width: 2, length: 1 });
  });

  it('draws the garden on desktop close to the read-only plan, with room for the rulers', async () => {
    const size = { width: 10, length: 8 };
    const plan = TestBed.createComponent(GardenPlan);
    plan.componentRef.setInput('size', size);
    plan.componentRef.setInput('spaces', []);
    plan.componentRef.setInput('label', 'Plan');
    await plan.whenStable();
    fixture = TestBed.createComponent(PlanEditor);
    fixture.componentRef.setInput('size', size);
    fixture.componentRef.setInput('spaces', []);
    fixture.componentRef.setInput('label', 'Plan');
    fixture.componentRef.setInput('handles', 'eight');
    await fixture.whenStable();

    const ground = (element: HTMLElement) => {
      const rect = element.querySelector('.ground')!;
      const [x, width] = [Number(rect.getAttribute('x')), Number(rect.getAttribute('width'))];
      return { x, width, centre: x + width / 2 };
    };
    const editor = ground(root());
    const view = ground(plan.nativeElement as HTMLElement);
    expect(view.width - editor.width).toBeLessThanOrEqual(36);
    expect(Math.abs(view.centre - editor.centre)).toBeLessThanOrEqual(14);

    // A long garden is centred, as on the read-only plan, with its ruler labels left of it.
    plan.componentRef.setInput('size', { width: 2, length: 200 });
    fixture.componentRef.setInput('size', { width: 2, length: 200 });
    await plan.whenStable();
    await fixture.whenStable();
    expect(
      Math.abs(ground(root()).centre - ground(plan.nativeElement as HTMLElement).centre),
    ).toBeLessThanOrEqual(14);
    const labels = Array.from(root().querySelectorAll('.axis[text-anchor="end"]'));
    expect(labels.map((label) => label.textContent?.trim()).at(-1)).toBe('200');
    expect(labels.every((label) => Number(label.getAttribute('x')) < ground(root()).x)).toBe(true);
  });

  it('blocks choosing, keys and drags while a save is under way', async () => {
    const start = { x: 5.5, y: 4.5, width: 2, length: 1 };
    await render('eight', start);
    fixture.componentRef.setInput('selectable', true);
    fixture.componentRef.setInput('disabled', true);
    await fixture.whenStable();
    const chosen: string[] = [];
    const saved: number[] = [];
    fixture.componentInstance.selectSpace.subscribe(({ name }) => chosen.push(name));
    fixture.componentInstance.save.subscribe(() => saved.push(1));

    root().querySelector('g[data-space="n"]')!.dispatchEvent(new FocusEvent('focus'));
    key(edited(), 'ArrowRight');
    key(edited(), 'Enter');
    await drag(edited(), [6, 5], [1, 1], 'eight');
    await drag(root().querySelector('g[data-handle="se"]')!, [7.5, 5.5], [1, 1], 'eight');

    expect(chosen).toEqual([]);
    expect(saved).toEqual([]);
    expect(draft()).toEqual(start);
  });

  it('ends a running drag when a save starts or the space is cleared', async () => {
    await render('corner', { x: 5.5, y: 4.5, width: 2, length: 1 });
    const [x, y] = [px(6, 'corner', 'x'), px(5, 'corner', 'y')];

    pointer(edited(), 'pointerdown', x, y);
    pointer(svg(), 'pointermove', x + metre('corner'), y);
    expect(draft()).toEqual({ x: 6.5, y: 4.5, width: 2, length: 1 });
    fixture.componentRef.setInput('disabled', true);
    await fixture.whenStable();
    pointer(svg(), 'pointermove', x + 3 * metre('corner'), y);
    // Once the save is over, the old drag does not come back.
    fixture.componentRef.setInput('disabled', false);
    await fixture.whenStable();
    pointer(svg(), 'pointermove', x + 2 * metre('corner'), y);
    expect(draft()).toEqual({ x: 6.5, y: 4.5, width: 2, length: 1 });

    // The space is cleared, as after a save: the next move sets no draft.
    pointer(edited(), 'pointerdown', x + metre('corner'), y);
    fixture.componentRef.setInput('editedId', null);
    fixture.componentInstance.draft.set(undefined);
    await fixture.whenStable();
    pointer(svg(), 'pointermove', x + 2 * metre('corner'), y);
    expect(draft()).toBeUndefined();
    expect(root().querySelector('.size-badge')).toBeNull();
  });
});
