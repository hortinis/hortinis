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
import { planMaxHeight, type PlanSpace } from './garden-plan';
import { sizeText } from './metres.rule';
import {
  gridStep,
  type Handle,
  moveRectangle,
  rectangleBetween,
  resizeRectangle,
} from './plan-geometry.rule';
import { planWidth } from './plan-width';

/** Room for the rulers, in px: the top one, and the left one wide enough for "100". */
const ruler = { top: 18, left: 26 };
const pad = 2;
/**
 * Room right of and under the garden for the handles, the size badge and the phone's corner
 * handle, in px.
 */
const room = { corner: { right: 30, below: 52 }, eight: { right: 8, below: 30 } };
/** The phone's corner handle: its radius and how far it sits from the corner. */
const handleRadius = 24;
const handleOffset = { x: 30, y: 24 };
/** The arrow keys move or resize 0.1 m; Shift + arrows 1 m. */
const step = 0.1;
/**
 * The tallest the phone editor draws the garden, in px, so a long, narrow garden keeps the
 * fields and Save within reach.
 */
const phoneMaxHeight = 360;

const eightHandles: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** A drag in progress, with the pointer that started it; other pointers are ignored. */
type Drag = { pointerId: number; from: { x: number; y: number } } & (
  { kind: 'move' | 'resize'; handle: Handle; start: Rectangle } | { kind: 'draw' }
);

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
  /** A save or removal is under way: nothing can be chosen, moved or resized meanwhile. */
  readonly disabled = input(false);

  readonly selectSpace = output<PlanSpace>();
  /** Enter on the shape. */
  readonly save = output();
  /** A drawing ended. */
  readonly drawn = output();

  private readonly container = viewChild<ElementRef<HTMLElement>>('box');
  private readonly svg = viewChild<ElementRef<SVGSVGElement>>('svg');
  protected readonly width = planWidth(() => this.container());
  private drag: Drag | null = null;

  /**
   * Metres to px, after the room for the rulers and handles. On desktop the garden is drawn
   * as close as that allows to the read-only plan, centred, so opening Edit plan barely moves
   * it. The phone keeps a lower height, so the fields stay within reach.
   */
  protected readonly scale = computed(() => {
    const { width, length } = this.size();
    const maxHeight = this.handles() === 'eight' ? planMaxHeight : phoneMaxHeight;
    return Math.min(this.room() / width, maxHeight / length);
  });
  /** The width left for the garden, in px. */
  private readonly room = computed(
    () => this.width() - ruler.left - 2 * pad - room[this.handles()].right,
  );
  /** Where the garden's top-left corner is drawn, in px. */
  private readonly origin = computed(() => ({
    x:
      ruler.left +
      pad +
      (this.handles() === 'eight'
        ? Math.max(0, (this.room() - this.size().width * this.scale()) / 2)
        : 0),
    y: ruler.top + pad,
  }));
  protected readonly height = computed(() =>
    Math.round(
      ruler.top + this.size().length * this.scale() + 2 * pad + room[this.handles()].below,
    ),
  );
  protected readonly ground = computed(() => ({
    x: this.left(0),
    y: this.top(0),
    width: this.size().width * this.scale(),
    height: this.size().length * this.scale(),
  }));

  /** Grid lines every metre, or wider apart in a large garden, and ruler labels every other. */
  protected readonly grid = computed(() => {
    const { width, length } = this.size();
    const every = gridStep(this.size());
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
    return this.origin().x + metres * this.scale();
  }

  protected top(metres: number): number {
    return this.origin().y + metres * this.scale();
  }

  /** Where the left ruler's labels end, just left of the garden. */
  protected rulerX(): number {
    return this.origin().x - 4;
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
    if (this.selectable() && !edited && !this.disabled()) {
      this.selectSpace.emit(space);
    }
  }

  /** The garden-relative point under the pointer, in metres. */
  private point(event: PointerEvent): { x: number; y: number } {
    const svg = this.svg()?.nativeElement;
    const bounds = svg?.getBoundingClientRect();
    const ratio = bounds?.width ? this.width() / bounds.width : 1;
    return {
      x: ((event.clientX - (bounds?.left ?? 0)) * ratio - this.origin().x) / this.scale(),
      y: ((event.clientY - (bounds?.top ?? 0)) * ratio - this.origin().y) / this.scale(),
    };
  }

  /**
   * Only the main button of the first pointer drags, not a right-click or a second finger,
   * and nothing drags during a save.
   */
  private primary(event: PointerEvent): boolean {
    return event.isPrimary && event.button === 0 && !this.disabled();
  }

  private capture(event: PointerEvent): void {
    event.preventDefault();
    const target = event.currentTarget as Element | null;
    target?.setPointerCapture?.(event.pointerId);
  }

  protected startMove(event: PointerEvent, edited: boolean): void {
    const draft = this.draft();
    if (!edited || !draft || this.drawing() || !this.primary(event)) {
      return;
    }
    this.capture(event);
    this.drag = {
      kind: 'move',
      handle: 'se',
      pointerId: event.pointerId,
      from: this.point(event),
      start: draft,
    };
  }

  protected startResize(event: PointerEvent, handle: Handle): void {
    const draft = this.draft();
    if (!draft || !this.primary(event)) {
      return;
    }
    event.stopPropagation();
    this.capture(event);
    this.drag = {
      kind: 'resize',
      handle,
      pointerId: event.pointerId,
      from: this.point(event),
      start: draft,
    };
  }

  protected startDraw(event: PointerEvent): void {
    if (!this.drawing() || !this.primary(event)) {
      return;
    }
    this.capture(event);
    this.drag = { kind: 'draw', pointerId: event.pointerId, from: this.point(event) };
  }

  protected pointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    // A save started or the space was cleared during the drag: the drag ends here.
    if (this.disabled() || !this.editedId()) {
      this.drag = null;
      return;
    }
    const at = this.point(event);
    if (drag.kind === 'draw') {
      this.draft.set(rectangleBetween(drag.from, at, this.size()));
      return;
    }
    const dx = at.x - drag.from.x;
    const dy = at.y - drag.from.y;
    this.draft.set(
      drag.kind === 'move'
        ? moveRectangle(drag.start, dx, dy, this.size(), true)
        : resizeRectangle(drag.start, drag.handle, dx, dy, this.size(), true),
    );
  }

  /** The end of a drag: lifting or cancelling another pointer does not end it. */
  protected pointerUp(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    this.drag = null;
    if (drag.kind === 'draw' && this.draft()) {
      this.drawn.emit();
    }
  }

  /** Arrows move, Shift + arrows move 1 m, Alt + arrows resize, Enter saves. */
  protected shapeKey(event: KeyboardEvent, edited: boolean): void {
    const draft = this.draft();
    if (!edited || !draft || this.disabled()) {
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
        ? resizeRectangle(
            draft,
            'se',
            direction.x * amount,
            direction.y * amount,
            this.size(),
            false,
          )
        : moveRectangle(draft, direction.x * amount, direction.y * amount, this.size(), false),
    );
  }

  /** The phone's corner handle: arrows resize. */
  protected handleKey(event: KeyboardEvent): void {
    const draft = this.draft();
    const direction = this.direction(event.key);
    if (!draft || !direction || this.disabled()) {
      return;
    }
    event.preventDefault();
    const amount = event.shiftKey ? 1 : step;
    this.draft.set(
      resizeRectangle(draft, 'se', direction.x * amount, direction.y * amount, this.size(), false),
    );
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
}
