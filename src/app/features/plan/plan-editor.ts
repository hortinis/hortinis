import {
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
import { AppLanguage } from '../../localization/app-language';
import { type GardenSize } from '../garden';
import { type Rectangle } from '../space';
import { type PlanSpace } from './garden-plan';
import { sizeText } from './metres.rule';
import { roundMetres, roundRectangle } from './plan-geometry.rule';
import { planWidth } from './plan-width';

/** Room for the rulers at the top and left, in px. */
const ruler = 18;
const pad = 2;
/** Room right of and under the garden for the size badge and the phone's corner handle. */
const room = { corner: { right: 30, below: 52 }, eight: { right: 8, below: 30 } };
/** The phone's corner handle: its radius and how far it sits from the corner. */
const handleRadius = 24;
const handleOffset = { x: 30, y: 24 };
/** Pointer moves and the arrow keys snap to 0.1 m; Shift + arrows move 1 m. */
const step = 0.1;

/** Which edges a handle moves: n, e, s and w, or a corner such as `se`. */
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
const eightHandles: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

type Drag =
  | { kind: 'move' | 'resize'; handle: Handle; from: { x: number; y: number }; start: Rectangle }
  | { kind: 'draw'; from: { x: number; y: number } };

function snap(value: number): number {
  return roundMetres(Math.round(value / step) * step);
}

/**
 * Moves and resizes one space on the plan: drag the shape to move it, drag a handle to resize
 * it, or use the keyboard on the shape (arrows move 0.1 m, Shift + arrows 1 m, Alt + arrows
 * resize, Enter saves). The phone has one corner handle on a short stem; the desktop has eight
 * handles, lets the gardener choose another space and draws an undrawn one by dragging.
 * Presentational: the draft is a model, and checking and saving it is the parent's work.
 */
@Component({
  selector: 'hortinis-plan-editor',
  styleUrl: './plan-editor.scss',
  templateUrl: './plan-editor.html',
})
export class PlanEditor {
  protected readonly language = inject(AppLanguage);

  readonly size = input.required<GardenSize>();
  /** Every space of the garden, in walk order; the drawn ones are shown. */
  readonly spaces = input.required<readonly PlanSpace[]>();
  /** The space being placed, or `null`. */
  readonly editedId = input<string | null>(null);
  /** Its rectangle while it is being placed; `undefined` before it is drawn. */
  readonly draft = model<Rectangle | undefined>();
  readonly handles = input<'corner' | 'eight'>('corner');
  /** Whether the other spaces can be chosen, by pointer or Tab. */
  readonly selectable = input(false);
  /** Dragging on the ground draws the edited space. */
  readonly drawing = input(false);
  /** The draft has a problem; it is outlined in red. */
  readonly invalid = input(false);
  /** The space the draft overlaps, outlined in red. */
  readonly overlapId = input<string | null>(null);
  readonly label = input.required<string>();

  readonly selectSpace = output<PlanSpace>();
  /** Enter on the shape. */
  readonly save = output();
  /** A drawing ended. */
  readonly drawn = output();

  private readonly container = viewChild<ElementRef<HTMLElement>>('box');
  private readonly svg = viewChild<ElementRef<SVGSVGElement>>('svg');
  protected readonly width = planWidth(() => this.container());
  private drag: Drag | null = null;

  protected readonly scale = computed(
    () => (this.width() - ruler - 2 * pad - room[this.handles()].right) / this.size().width,
  );
  protected readonly height = computed(() =>
    Math.round(ruler + this.size().length * this.scale() + 2 * pad + room[this.handles()].below),
  );
  protected readonly ground = computed(() => ({
    x: this.left(0),
    y: this.top(0),
    width: this.size().width * this.scale(),
    height: this.size().length * this.scale(),
  }));

  /** Grid lines every metre, or every 5 m in a large garden, and ruler labels every other. */
  protected readonly grid = computed(() => {
    const { width, length } = this.size();
    const every = Math.max(width, length) > 30 ? 5 : 1;
    const lines = (to: number) =>
      Array.from({ length: Math.floor(to / every) + 1 }, (_, index) => index * every);
    return {
      across: lines(width),
      down: lines(length),
      labelsAcross: lines(width).filter((value) => value % (2 * every) === 0),
      labelsDown: lines(length).filter((value) => value > 0 && value % (2 * every) === 0),
    };
  });

  protected readonly shown = computed(() => {
    const editedId = this.editedId();
    const draft = this.draft();
    return this.spaces().flatMap((space) => {
      const edited = space.id === editedId;
      const rectangle = edited ? draft : space.rectangle;
      return rectangle ? [{ space, edited, box: this.toBox(rectangle) }] : [];
    });
  });

  protected readonly editedName = computed(
    () => this.spaces().find(({ id }) => id === this.editedId())?.name ?? '',
  );

  /** The draft's box in px, its size badge and its handles. */
  protected readonly draftParts = computed(() => {
    const draft = this.draft();
    if (!draft) {
      return undefined;
    }
    const box = this.toBox(draft);
    const sizeLabel = sizeText(draft.width, draft.length, this.language.language());
    const badgeWidth = sizeLabel.length * 7 + 18;
    const corner = {
      x: box.x + box.width + handleOffset.x,
      y: box.y + box.height + handleOffset.y,
    };
    const handles = eightHandles.map((handle) => ({
      handle,
      x: box.x + (handle.includes('w') ? 0 : handle.includes('e') ? box.width : box.width / 2),
      y: box.y + (handle.includes('n') ? 0 : handle.includes('s') ? box.height : box.height / 2),
    }));
    return {
      box,
      size: {
        text: sizeLabel,
        // On a phone the badge moves left of the corner handle when the shape is narrow.
        x:
          this.handles() === 'corner'
            ? Math.max(0, Math.min(box.x, corner.x - handleRadius - 6 - badgeWidth))
            : box.x,
        y: box.y + box.height + 8,
        width: badgeWidth,
      },
      corner: { ...corner, r: handleRadius, stemX: box.x + box.width, stemY: box.y + box.height },
      handles,
    };
  });

  protected left(metres: number): number {
    return ruler + pad + metres * this.scale();
  }

  protected top(metres: number): number {
    return ruler + pad + metres * this.scale();
  }

  private toBox(rectangle: Rectangle) {
    return {
      x: this.left(rectangle.x),
      y: this.top(rectangle.y),
      width: rectangle.width * this.scale(),
      height: rectangle.length * this.scale(),
    };
  }

  protected spaceLabel(space: PlanSpace, edited: boolean): string {
    if (edited) {
      return this.language.text('moveSpace', { space: space.name });
    }
    const state = space.growing
      ? this.language.text('growingCount', { count: space.growing })
      : this.language.text('spaceEmpty');
    return this.language.text('planSpaceLabel', { n: space.number, name: space.name, state });
  }

  protected choose(space: PlanSpace, edited: boolean): void {
    if (this.selectable() && !edited) {
      this.selectSpace.emit(space);
    }
  }

  /** The garden-relative point under the pointer, in metres. */
  private point(event: PointerEvent): { x: number; y: number } {
    const svg = this.svg()?.nativeElement;
    const bounds = svg?.getBoundingClientRect();
    const ratio = bounds?.width ? this.width() / bounds.width : 1;
    return {
      x: ((event.clientX - (bounds?.left ?? 0)) * ratio - ruler - pad) / this.scale(),
      y: ((event.clientY - (bounds?.top ?? 0)) * ratio - ruler - pad) / this.scale(),
    };
  }

  private capture(event: PointerEvent): void {
    event.preventDefault();
    const target = event.currentTarget as Element | null;
    target?.setPointerCapture?.(event.pointerId);
  }

  protected startMove(event: PointerEvent, edited: boolean): void {
    const draft = this.draft();
    if (!edited || !draft || this.drawing()) {
      return;
    }
    this.capture(event);
    this.drag = { kind: 'move', handle: 'se', from: this.point(event), start: draft };
  }

  protected startResize(event: PointerEvent, handle: Handle): void {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    event.stopPropagation();
    this.capture(event);
    this.drag = { kind: 'resize', handle, from: this.point(event), start: draft };
  }

  protected startDraw(event: PointerEvent): void {
    if (!this.drawing()) {
      return;
    }
    this.capture(event);
    this.drag = { kind: 'draw', from: this.point(event) };
  }

  protected pointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    const at = this.point(event);
    if (drag.kind === 'draw') {
      this.draft.set(this.drawnRectangle(drag.from, at));
      return;
    }
    const dx = at.x - drag.from.x;
    const dy = at.y - drag.from.y;
    this.draft.set(
      drag.kind === 'move'
        ? this.moved(drag.start, dx, dy)
        : this.resized(drag.start, drag.handle, dx, dy),
    );
  }

  protected pointerUp(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag?.kind === 'draw' && this.draft()) {
      this.drawn.emit();
    }
  }

  /** Arrows move, Shift + arrows move 1 m, Alt + arrows resize, Enter saves. */
  protected shapeKey(event: KeyboardEvent, edited: boolean): void {
    const draft = this.draft();
    if (!edited || !draft) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.save.emit();
      return;
    }
    const direction = this.direction(event.key);
    if (!direction) {
      return;
    }
    event.preventDefault();
    const amount = event.shiftKey ? 1 : step;
    this.draft.set(
      event.altKey
        ? this.resized(draft, 'se', direction.x * amount, direction.y * amount)
        : this.moved(draft, direction.x * amount, direction.y * amount),
    );
  }

  /** The phone's corner handle: arrows resize. */
  protected handleKey(event: KeyboardEvent): void {
    const draft = this.draft();
    const direction = this.direction(event.key);
    if (!draft || !direction) {
      return;
    }
    event.preventDefault();
    const amount = event.shiftKey ? 1 : step;
    this.draft.set(this.resized(draft, 'se', direction.x * amount, direction.y * amount));
  }

  private direction(key: string): { x: number; y: number } | undefined {
    const directions: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    return directions[key];
  }

  /** Moved by `dx` and `dy` metres, snapped, and kept inside the garden when it fits. */
  private moved(start: Rectangle, dx: number, dy: number): Rectangle {
    const { width, length } = this.size();
    const clamp = (value: number, room: number) => Math.max(0, Math.min(value, Math.max(0, room)));
    return roundRectangle({
      ...start,
      x: clamp(snap(start.x + dx), width - start.width),
      y: clamp(snap(start.y + dy), length - start.length),
    });
  }

  /** Its `handle` edges moved by `dx` and `dy` metres, snapped, at least 0.1 m each way. */
  private resized(start: Rectangle, handle: Handle, dx: number, dy: number): Rectangle {
    let left = start.x;
    let top = start.y;
    let right = start.x + start.width;
    let bottom = start.y + start.length;
    if (handle.includes('w')) {
      left = Math.max(0, Math.min(snap(left + dx), right - step));
    }
    if (handle.includes('e')) {
      right = Math.max(snap(right + dx), left + step);
    }
    if (handle.includes('n')) {
      top = Math.max(0, Math.min(snap(top + dy), bottom - step));
    }
    if (handle.includes('s')) {
      bottom = Math.max(snap(bottom + dy), top + step);
    }
    return roundRectangle({ x: left, y: top, width: right - left, length: bottom - top });
  }

  /** The rectangle between two points, snapped and inside the garden, at least 0.1 m. */
  private drawnRectangle(from: { x: number; y: number }, to: { x: number; y: number }): Rectangle {
    const { width, length } = this.size();
    const clampX = (value: number) => Math.max(0, Math.min(snap(value), width));
    const clampY = (value: number) => Math.max(0, Math.min(snap(value), length));
    const left = Math.min(clampX(from.x), clampX(to.x));
    const top = Math.min(clampY(from.y), clampY(to.y));
    const right = Math.max(clampX(from.x), clampX(to.x), left + step);
    const bottom = Math.max(clampY(from.y), clampY(to.y), top + step);
    return roundRectangle({ x: left, y: top, width: right - left, length: bottom - top });
  }
}
