import { type ProjectPoint } from '../crop-project';
import { type GardenSize } from '../garden';
import { type Rectangle } from '../space';

/*
 * Garden plan geometry in metres, rounded to the centimetre. Comparisons use whole
 * centimetres, so decimal rounding never makes touching spaces overlap.
 */

/** A space on the plan. */
export interface DrawnSpace {
  id: string;
  name: string;
  rectangle: Rectangle;
}

export type SizeField = 'width' | 'length';

export type SizeProblem =
  | { kind: 'invalid'; field: SizeField }
  /** Drawn spaces reach past the new size: `minimum` is the smallest size that keeps them. */
  | { kind: 'too-small'; field: SizeField; minimum: number; spaces: DrawnSpace[] };

export type RectangleProblem =
  | { kind: 'invalid'; field: keyof Rectangle }
  | { kind: 'outside-right'; gardenWidth: number }
  | { kind: 'outside-bottom'; gardenLength: number }
  /** The first space it overlaps, in the order given. */
  | { kind: 'overlap'; space: DrawnSpace };

/** The size of a space the phone's "Put on plan" starts with. */
export const newSpaceSize = { width: 2, length: 1 } as const;

export function roundMetres(value: number): number {
  return Math.round(value * 100) / 100;
}

function centimetres(value: number): number {
  return Math.round(value * 100);
}

/** Finite and at least 1 cm once rounded. */
function positive(value: number): boolean {
  return Number.isFinite(value) && centimetres(value) > 0;
}

export function roundRectangle({ x, y, width, length }: Rectangle): Rectangle {
  return {
    x: roundMetres(x),
    y: roundMetres(y),
    width: roundMetres(width),
    length: roundMetres(length),
  };
}

/** How far right (width) or down (length) a rectangle reaches, in centimetres. */
function reach(rectangle: Rectangle, field: SizeField): number {
  return field === 'width'
    ? centimetres(rectangle.x) + centimetres(rectangle.width)
    : centimetres(rectangle.y) + centimetres(rectangle.length);
}

/** A garden size's problems: each side must be positive and keep every drawn space inside. */
export function checkGardenSize(size: GardenSize, drawn: readonly DrawnSpace[]): SizeProblem[] {
  const problems: SizeProblem[] = [];
  for (const field of ['width', 'length'] as const) {
    const value = size[field];
    if (!positive(value)) {
      problems.push({ kind: 'invalid', field });
      continue;
    }
    const spaces = drawn.filter(({ rectangle }) => reach(rectangle, field) > centimetres(value));
    if (spaces.length) {
      const minimum = Math.max(...spaces.map(({ rectangle }) => reach(rectangle, field))) / 100;
      problems.push({ kind: 'too-small', field, minimum, spaces });
    }
  }
  return problems;
}

/** Whether two rectangles share some area. Touching edges do not. */
export function overlaps(a: Rectangle, b: Rectangle): boolean {
  return (
    centimetres(a.x) < reach(b, 'width') &&
    centimetres(b.x) < reach(a, 'width') &&
    centimetres(a.y) < reach(b, 'length') &&
    centimetres(b.y) < reach(a, 'length')
  );
}

/**
 * A space rectangle's problems: its numbers, then whether it lies inside the garden and
 * overlaps none of `others`, the garden's other drawn spaces.
 */
export function checkRectangle(
  rectangle: Rectangle,
  garden: GardenSize,
  others: readonly DrawnSpace[],
): RectangleProblem[] {
  const invalid: RectangleProblem[] = [];
  for (const field of ['x', 'y'] as const) {
    const value = rectangle[field];
    if (!Number.isFinite(value) || centimetres(value) < 0) {
      invalid.push({ kind: 'invalid', field });
    }
  }
  for (const field of ['width', 'length'] as const) {
    if (!positive(rectangle[field])) {
      invalid.push({ kind: 'invalid', field });
    }
  }
  if (invalid.length) {
    return invalid;
  }
  const problems: RectangleProblem[] = [];
  if (reach(rectangle, 'width') > centimetres(garden.width)) {
    problems.push({ kind: 'outside-right', gardenWidth: garden.width });
  }
  if (reach(rectangle, 'length') > centimetres(garden.length)) {
    problems.push({ kind: 'outside-bottom', gardenLength: garden.length });
  }
  const overlapped = others.find((other) => overlaps(rectangle, other.rectangle));
  if (overlapped) {
    problems.push({ kind: 'overlap', space: overlapped });
  }
  return problems;
}

/**
 * The first free spot for a new space of the given size: the top-most, then left-most,
 * position at the garden's top or left edge or against another space. `undefined` when none
 * fits.
 */
export function freeSpot(
  garden: GardenSize,
  others: readonly Rectangle[],
  size: { width: number; length: number } = newSpaceSize,
): Rectangle | undefined {
  const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const xs = sorted([0, ...others.map((other) => reach(other, 'width'))]);
  const ys = sorted([0, ...others.map((other) => reach(other, 'length'))]);
  for (const y of ys) {
    for (const x of xs) {
      const candidate = { x: x / 100, y: y / 100, width: size.width, length: size.length };
      const inside =
        reach(candidate, 'width') <= centimetres(garden.width) &&
        reach(candidate, 'length') <= centimetres(garden.length);
      if (inside && !others.some((other) => overlaps(candidate, other))) {
        return candidate;
      }
    }
  }
  return undefined;
}

/** Whether a point is a pair of fractions from 0 to 1. */
export function isPoint(point: ProjectPoint): boolean {
  return [point.across, point.down].every(
    (value) => Number.isFinite(value) && value >= 0 && value <= 1,
  );
}

/**
 * The point at `x` and `y` metres from the garden's top-left corner, relative to the space.
 * `undefined` when it is outside the space; its edges are inside.
 */
export function toPoint(rectangle: Rectangle, x: number, y: number): ProjectPoint | undefined {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return undefined;
  }
  const left = centimetres(x) - centimetres(rectangle.x);
  const top = centimetres(y) - centimetres(rectangle.y);
  const width = centimetres(rectangle.width);
  const length = centimetres(rectangle.length);
  if (left < 0 || top < 0 || left > width || top > length) {
    return undefined;
  }
  return { across: left / width, down: top / length };
}

/** A point in metres from the garden's top-left corner, for the space where it lies now. */
export function pointInMetres(rectangle: Rectangle, point: ProjectPoint): { x: number; y: number } {
  return {
    x: roundMetres(rectangle.x + point.across * rectangle.width),
    y: roundMetres(rectangle.y + point.down * rectangle.length),
  };
}

/* Editing a rectangle on the plan, by pointer or keyboard. */

/** Which edges a handle moves: n, e, s and w, or a corner such as `se`. */
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

/** Pointer moves snap to 0.1 m, and no side is ever smaller than 0.1 m. */
export const snapStep = 0.1;

/** To the nearest 0.1 m, rounded through whole centimetres so no float error shifts it. */
export function snapMetres(value: number): number {
  const step = Math.round(snapStep * 100);
  // `+ 0` turns -0 into 0.
  return (Math.round(centimetres(value) / step) * step) / 100 + 0;
}

/**
 * Moved by `dx` and `dy` metres and kept inside the garden when it fits. A pointer snaps the
 * movement to 0.1 m, so an off-grid space keeps its offset; a key moves by exactly its step.
 */
export function moveRectangle(
  start: Rectangle,
  dx: number,
  dy: number,
  garden: GardenSize,
  snap: boolean,
): Rectangle {
  const by = snap ? snapMetres : roundMetres;
  const clamp = (value: number, room: number) =>
    roundMetres(Math.max(0, Math.min(value, Math.max(0, room))));
  return roundRectangle({
    ...start,
    x: clamp(start.x + by(dx), garden.width - start.width),
    y: clamp(start.y + by(dy), garden.length - start.length),
  });
}

/**
 * The edges a handle names moved by `dx` and `dy` metres, kept inside the garden and at
 * least 0.1 m each way. A pointer snaps the movement to 0.1 m; a key resizes by exactly its
 * step.
 */
export function resizeRectangle(
  start: Rectangle,
  handle: Handle,
  dx: number,
  dy: number,
  garden: GardenSize,
  snap: boolean,
): Rectangle {
  const by = snap ? snapMetres : roundMetres;
  let left = start.x;
  let top = start.y;
  let right = roundMetres(start.x + start.width);
  let bottom = roundMetres(start.y + start.length);
  if (handle.includes('w')) {
    left = Math.max(0, Math.min(roundMetres(left + by(dx)), roundMetres(right - snapStep)));
  }
  if (handle.includes('e')) {
    right = Math.max(
      Math.min(roundMetres(right + by(dx)), garden.width),
      roundMetres(left + snapStep),
    );
  }
  if (handle.includes('n')) {
    top = Math.max(0, Math.min(roundMetres(top + by(dy)), roundMetres(bottom - snapStep)));
  }
  if (handle.includes('s')) {
    bottom = Math.max(
      Math.min(roundMetres(bottom + by(dy)), garden.length),
      roundMetres(top + snapStep),
    );
  }
  return roundRectangle({ x: left, y: top, width: right - left, length: bottom - top });
}

/**
 * The rectangle drawn between two points, snapped, inside the garden and at least 0.1 m: a
 * draw that starts at the right or bottom edge grows back from it.
 */
export function rectangleBetween(
  from: { x: number; y: number },
  to: { x: number; y: number },
  garden: GardenSize,
): Rectangle {
  const side = (a: number, b: number, limit: number) => {
    const clamp = (value: number) => Math.max(0, Math.min(snapMetres(value), limit));
    const start = Math.max(0, Math.min(clamp(a), clamp(b), roundMetres(limit - snapStep)));
    const end = Math.max(clamp(a), clamp(b), roundMetres(start + snapStep));
    return { start, size: roundMetres(end - start) };
  };
  const across = side(from.x, to.x, garden.width);
  const down = side(from.y, to.y, garden.length);
  return { x: across.start, y: down.start, width: across.size, length: down.size };
}

/**
 * The step between grid lines, in metres: 1 m, or the smallest of 2, 5, 10, 20, 50… that
 * keeps at most `maxLines` lines across the longer side, however large the garden.
 */
export function gridStep(garden: GardenSize, maxLines = 40): number {
  const longest = Math.max(garden.width, garden.length);
  for (let magnitude = 1; ; magnitude *= 10) {
    for (const step of [1, 2, 5].map((value) => value * magnitude)) {
      if (!Number.isFinite(longest) || longest / step <= maxLines) {
        return step;
      }
    }
  }
}
