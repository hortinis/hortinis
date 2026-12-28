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
import { type ProjectPoint } from '../crop-project';
import { type Rectangle, type SpaceSun } from '../space';
import { type DrawnSpace, pointInMetres, roundMetres } from './plan-geometry.rule';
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
  /** Its crop projects not done. */
  planned?: number;
  /** Missing while the gardener has not said. */
  sun?: SpaceSun;
}

/** A crop project not done on the plan: at its point, or in its space's corner. */
export interface ProjectMarker {
  projectId: HortinisUuid;
  spaceId: HortinisUuid;
  point?: ProjectPoint;
  state: 'planned' | 'waiting' | 'overdue';
  /** The accessible name of a marker at a point, which opens the project. */
  label: string;
  sow: boolean;
}

/** A marker placed in px. */
interface MarkerShape {
  marker: ProjectMarker;
  x: number;
  y: number;
  r: number;
}

/** The "+3" marker standing for a space's corner markers that do not fit, or "3" for all. */
interface MoreShape {
  spaceId: string;
  text: string;
  /** The most urgent state among the projects it stands for. */
  state: ProjectMarker['state'];
  label: string;
  x: number;
  y: number;
  r: number;
}

/** The icons inside a marker, from `public/icons/navigation/` (24 × 24). */
export const sowPath =
  'M3.5 19.5h17M12 19.5v-5M12 14.5c-3 0-4.5-1.8-4.5-4.3 3 0 4.5 1.8 4.5 4.3Zm0 0c0-2.5 1.5-4.3 4.5-4.3 0 2.5-1.5 4.3-4.5 4.3Z';
export const plantPath =
  'M5 20.5h14M8 20.5l-1-5h10l-1 5M12 15.5V11m0 0c-3 0-4.5-1.8-4.5-4.5 3 0 4.5 1.8 4.5 4.5Zm0 0c0-2.7 1.5-4.5 4.5-4.5 0 2.7-1.5 4.5-4.5 4.5Z';

/** The drawn spaces, for size and placement checks; `except` leaves one out. */
export function drawnSpaces(spaces: readonly PlanSpace[], except?: string): DrawnSpace[] {
  return spaces.flatMap(({ id, name, rectangle }) =>
    rectangle && id !== except ? [{ id, name, rectangle }] : [],
  );
}

/** How far in px a press may move and still pick a point; more is a scroll. */
const tapSlop = 8;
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
  /** Where the name goes and its estimated width, or `undefined` when it does not fit. */
  name?: { x: number; y: number; width: number };
  /** Where "2 growing" goes and its estimated width, when asked for and it fits. */
  detail?: { x: number; y: number; width: number };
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
  /** Crop projects to mark; a project whose space is not drawn shows none. */
  readonly markers = input<readonly ProjectMarker[]>([]);
  /** Draws only this space and a little around it. */
  readonly zoomTo = input<string | null>(null);
  /** Spaces are buttons; off where the plan is only a picture or a point is picked. */
  readonly interactive = input(true);
  /** Taps choose a point, in metres from the garden's top-left corner. */
  readonly picking = input(false);
  /** The point being chosen, in metres. */
  readonly point = input<{ x: number; y: number } | null>(null);
  readonly selectSpace = output<PlanSpace>();
  readonly openProject = output<HortinisUuid>();
  readonly pick = output<{ x: number; y: number }>();

  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly svg = viewChild<ElementRef<SVGSVGElement>>('svg');
  protected readonly width = planWidth(() => this.box());
  protected readonly sowPath = sowPath;
  protected readonly plantPath = plantPath;

  /** The part of the garden drawn, in metres: all of it, or one space with a margin. */
  private readonly view = computed(() => {
    const zoomed = this.spaces().find(({ id }) => id === this.zoomTo())?.rectangle;
    if (!zoomed) {
      return { x: 0, y: 0, width: this.size().width, length: this.size().length };
    }
    const margin = Math.max(0.3, Math.min(zoomed.width, zoomed.length) * 0.15);
    return {
      x: zoomed.x - margin,
      y: zoomed.y - margin,
      width: zoomed.width + 2 * margin,
      length: zoomed.length + 2 * margin,
    };
  });
  private readonly scale = computed(() =>
    Math.min((this.width() - 2 * pad) / this.view().width, planMaxHeight / this.view().length),
  );
  protected readonly height = computed(() =>
    Math.round(this.view().length * this.scale() + 2 * pad),
  );
  /** A garden drawn narrower than the box, because of its height, is centred in it. */
  private readonly left = computed(
    () => pad + Math.max(0, (this.width() - 2 * pad - this.view().width * this.scale()) / 2),
  );
  protected readonly garden = computed(() => ({
    x: this.x(0),
    y: this.y(0),
    width: this.size().width * this.scale(),
    height: this.size().length * this.scale(),
  }));

  protected readonly shapes = computed(() =>
    this.spaces().flatMap((space) => (space.rectangle ? [this.shape(space, space.rectangle)] : [])),
  );

  /** Markers at a point, which open their project, and corner markers, which are a picture. */
  protected readonly markerShapes = computed(() => {
    const shapes = new Map(this.shapes().map((shape) => [shape.space.id, shape]));
    const pointed: MarkerShape[] = [];
    const corner: MarkerShape[] = [];
    const more: MoreShape[] = [];
    const inCorner = new Map<HortinisUuid, ProjectMarker[]>();
    for (const marker of this.markers()) {
      const rectangle = shapes.get(marker.spaceId)?.space.rectangle;
      if (!rectangle) {
        continue;
      }
      if (marker.point) {
        const { x, y } = pointInMetres(rectangle, marker.point);
        pointed.push({ marker, x: this.x(x), y: this.y(y), r: this.zoomTo() ? 13 : 11 });
      } else {
        inCorner.set(marker.spaceId, [...(inCorner.get(marker.spaceId) ?? []), marker]);
      }
    }
    for (const [spaceId, markers] of inCorner) {
      const { x, y, width, height, badge, name, detail } = shapes.get(spaceId)!;
      const r = Math.min(8, height / 2 - 2);
      if (width < minimumTarget || r < 4) {
        continue;
      }
      // Markers run right to left from the bottom corner and stop before the space's left edge
      // and the badge or text on their row; a "+n" marker stands for the rest. The row moves
      // up beside the badge when more fit there. With no room, one circle stays in the corner.
      const step = 2 * r + 4;
      const taken = [
        { top: badge.y - badge.r, bottom: badge.y + badge.r, right: badge.x + badge.r },
        ...[name, detail]
          .filter((text) => text !== undefined)
          .map((text) => ({
            top: text.y - fontSize,
            bottom: text.y + fontSize / 4,
            right: text.x + text.width,
          })),
      ];
      const room = (row: number) => {
        const beside = taken.filter(({ top, bottom }) => row + r > top && row - r < bottom);
        const left = Math.max(x, ...beside.map(({ right }) => right));
        return Math.max(0, Math.floor((x + width - 4 - left) / step));
      };
      const bottomRow = y + height - r - 4;
      const row =
        room(bottomRow) < markers.length && room(badge.y) > room(bottomRow) ? badge.y : bottomRow;
      const fits = Math.max(1, room(row));
      const shown = markers.length > fits ? fits - 1 : markers.length;
      const at = (index: number) => ({ x: x + width - r - 4 - index * step, y: row, r });
      markers.slice(0, shown).forEach((marker, index) => corner.push({ marker, ...at(index) }));
      const hidden = markers.slice(shown);
      const rest = hidden.length;
      if (rest > 0) {
        more.push({
          spaceId,
          text: shown ? `+${rest}` : `${rest}`,
          state:
            (['overdue', 'waiting'] as const).find((state) =>
              hidden.some((marker) => marker.state === state),
            ) ?? 'planned',
          label: this.language.text(
            shown
              ? this.language.plural(rest, 'moreProjectsOne', 'moreProjectsOther')
              : this.language.plural(rest, 'plannedCountOne', 'plannedCountOther'),
            { count: this.language.number(rest) },
          ),
          ...at(shown),
        });
      }
    }
    return { pointed, corner, more };
  });

  protected readonly pointShape = computed(() => {
    const point = this.point();
    return point ? { x: this.x(point.x), y: this.y(point.y) } : null;
  });

  private x(metres: number): number {
    return this.left() + (metres - this.view().x) * this.scale();
  }

  private y(metres: number): number {
    return pad + (metres - this.view().y) * this.scale();
  }

  /** Where a press began; a press that moves is a scroll, not a pick. */
  private press: { x: number; y: number } | null = null;

  protected pressed(event: MouseEvent): void {
    this.press = { x: event.clientX, y: event.clientY };
  }

  /** A tap while picking: the point under it, in metres to the centimetre. */
  protected picked(event: MouseEvent): void {
    const svg = this.svg()?.nativeElement;
    const press = this.press;
    this.press = null;
    if (
      !this.picking() ||
      !svg ||
      !press ||
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > tapSlop
    ) {
      return;
    }
    const box = svg.getBoundingClientRect();
    const s = this.scale();
    this.pick.emit({
      x: roundMetres(this.view().x + (event.clientX - box.left - this.left()) / s),
      y: roundMetres(this.view().y + (event.clientY - box.top - pad) / s),
    });
  }

  protected openMarker(shape: MarkerShape, event?: Event): void {
    event?.preventDefault();
    this.openProject.emit(shape.marker.projectId);
  }

  protected choose(shape: SpaceShape, event?: Event): void {
    event?.preventDefault();
    this.selectSpace.emit(shape.space);
  }

  private shape(space: PlanSpace, rectangle: Rectangle): SpaceShape {
    const s = this.scale();
    const x = this.x(rectangle.x);
    const y = this.y(rectangle.y);
    const width = rectangle.width * s;
    const height = rectangle.length * s;
    const r = Math.min(9, Math.max(7, height / 2 - 3));
    const badge = { r, x: x + r + 4, y: y + r + 4 };
    const nameWidth = space.name.length * characterWidth;
    let name: SpaceShape['name'];
    let below = 0;
    if (width - (2 * r + 12) >= nameWidth && height >= 2 * r + 6) {
      name = { x: badge.x + r + 5, y: badge.y + fontSize * 0.36, width: nameWidth };
    } else if (width - 10 >= nameWidth && height >= 2 * r + fontSize + 12) {
      name = { x: x + 6, y: badge.y + r + fontSize + 2, width: nameWidth };
      below = fontSize + 2;
    }
    const state = space.growing
      ? this.language.text('growingCount', { count: space.growing })
      : this.language.text('spaceEmpty');
    const planned = space.planned
      ? `${state}, ${this.language.text(
          this.language.plural(space.planned, 'plannedCountOne', 'plannedCountOther'),
          { count: this.language.number(space.planned) },
        )}`
      : state;
    const detailWidth = state.length * characterWidth * 0.95;
    const detail =
      this.detail() && height >= 2 * r + fontSize + 16 + below && width - 12 >= detailWidth
        ? { x: x + 6, y: badge.y + r + fontSize + 6 + below, width: detailWidth }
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
      state: planned,
    });
    return { space, x, y, width, height, badge, name, detail, target, label, state };
  }
}
