import {
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type GardenSize } from '../garden';
import { type Rectangle } from '../space';
import { type DrawnSpace } from './plan-geometry.rule';
import { planWidth } from './plan-width';

/** A space as the Plan page shows it: its walk number, its rectangle if drawn, what grows. */
export interface PlanSpace {
  id: HortinisUuid;
  name: string;
  /** Its position in the walk, from 1. */
  number: number;
  rectangle?: Rectangle;
  /** Its plantings not cleared. */
  growing: number;
}

/** The drawn spaces, for size and placement checks; `except` leaves one out. */
export function drawnSpaces(spaces: readonly PlanSpace[], except?: string): DrawnSpace[] {
  return spaces.flatMap(({ id, name, rectangle }) =>
    rectangle && id !== except ? [{ id, name, rectangle }] : [],
  );
}

/** Space around the garden, in px, so outlines are not cut. */
const pad = 2;
/** The smallest touch target in px; a smaller space gets an invisible target this size. */
export const minimumTarget = 48;
const fontSize = 12;
/**
 * The tallest the garden is drawn, in px, so a long, narrow garden stays on screen. Desktop
 * Edit plan draws it the same size.
 */
export const planMaxHeight = 560;
/** A rough average character width, to decide whether a name fits. */
const characterWidth = fontSize * 0.56;

export interface SpaceShape {
  space: PlanSpace;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The number badge's radius and centre. */
  badge: { r: number; x: number; y: number };
  /** Where the name goes, or `undefined` when it does not fit. */
  name?: { x: number; y: number };
  /** Where "2 growing" goes, when asked for and it fits. */
  detail?: { x: number; y: number };
  /** The enlarged touch target of a tiny space. */
  target?: { x: number; y: number; width: number; height: number };
  label: string;
  state: string;
}

/**
 * The garden plan, drawn to fit its box's width: each drawn space with its walk number and,
 * when it fits, its name. A space is a button; a tiny one gets a 48 px target. Presentational:
 * the page passes the spaces and handles the choice.
 */
@Component({
  selector: 'hortinis-garden-plan',
  styleUrl: './garden-plan.scss',
  templateUrl: './garden-plan.html',
})
export class GardenPlan {
  protected readonly language = inject(AppLanguage);

  readonly size = input.required<GardenSize>();
  readonly spaces = input.required<readonly PlanSpace[]>();
  /** The accessible name of the plan, such as "Plan: Home". */
  readonly label = input.required<string>();
  readonly selectedId = input<string | null>(null);
  /** Shows "2 growing" or "Empty" under the name, on desktop. */
  readonly detail = input(false);
  /** Shown in the middle of the garden when no space is drawn. */
  readonly emptyText = input('');
  readonly selectSpace = output<PlanSpace>();

  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  protected readonly width = planWidth(() => this.box());

  private readonly scale = computed(() =>
    Math.min((this.width() - 2 * pad) / this.size().width, planMaxHeight / this.size().length),
  );
  protected readonly height = computed(() =>
    Math.round(this.size().length * this.scale() + 2 * pad),
  );
  /** A garden drawn narrower than the box, because of its height, is centred in it. */
  private readonly left = computed(
    () => pad + Math.max(0, (this.width() - 2 * pad - this.size().width * this.scale()) / 2),
  );
  protected readonly garden = computed(() => ({
    x: this.left(),
    y: pad,
    width: this.size().width * this.scale(),
    height: this.size().length * this.scale(),
  }));

  protected readonly shapes = computed(() =>
    this.spaces().flatMap((space) => (space.rectangle ? [this.shape(space, space.rectangle)] : [])),
  );

  protected choose(shape: SpaceShape, event?: Event): void {
    event?.preventDefault();
    this.selectSpace.emit(shape.space);
  }

  private shape(space: PlanSpace, rectangle: Rectangle): SpaceShape {
    const s = this.scale();
    const x = this.left() + rectangle.x * s;
    const y = pad + rectangle.y * s;
    const width = rectangle.width * s;
    const height = rectangle.length * s;
    const r = Math.min(9, Math.max(7, height / 2 - 3));
    const badge = { r, x: x + r + 4, y: y + r + 4 };
    const nameWidth = space.name.length * characterWidth;
    let name: SpaceShape['name'];
    let below = 0;
    if (width - (2 * r + 12) >= nameWidth && height >= 2 * r + 6) {
      name = { x: badge.x + r + 5, y: badge.y + fontSize * 0.36 };
    } else if (width - 10 >= nameWidth && height >= 2 * r + fontSize + 12) {
      name = { x: x + 6, y: badge.y + r + fontSize + 2 };
      below = fontSize + 2;
    }
    const state = space.growing
      ? this.language.text('growingCount', { count: space.growing })
      : this.language.text('spaceEmpty');
    const detail =
      this.detail() &&
      height >= 2 * r + fontSize + 16 + below &&
      width - 12 >= state.length * characterWidth * 0.95
        ? { x: x + 6, y: badge.y + r + fontSize + 6 + below }
        : undefined;
    const target =
      width < minimumTarget || height < minimumTarget
        ? {
            width: Math.max(minimumTarget, width),
            height: Math.max(minimumTarget, height),
            x: x + width / 2 - Math.max(minimumTarget, width) / 2,
            y: y + height / 2 - Math.max(minimumTarget, height) / 2,
          }
        : undefined;
    const label = this.language.text('planSpaceLabel', {
      n: space.number,
      name: space.name,
      state,
    });
    return { space, x, y, width, height, badge, name, detail, target, label, state };
  }
}
