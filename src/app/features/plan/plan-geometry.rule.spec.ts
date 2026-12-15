import {
  checkGardenSize,
  checkRectangle,
  type DrawnSpace,
  freeSpot,
  gridStep,
  isPoint,
  moveRectangle,
  pointInMetres,
  rectangleBetween,
  resizeRectangle,
  roundMetres,
  roundRectangle,
  snapMetres,
  toPoint,
} from './plan-geometry.rule';
import { type Rectangle } from '../space';

const garden = { width: 12, length: 8 };
const space = (name: string, x: number, y: number, width: number, length: number): DrawnSpace => ({
  id: name,
  name,
  rectangle: { x, y, width, length },
});
const east = space('East bed', 9.5, 0.5, 2, 7);
const north = space('North bed', 0.5, 0.5, 6, 1.2);

describe('roundMetres', () => {
  it.each([
    [1.234, 1.23],
    [1.236, 1.24],
    [12.5, 12.5],
    [0.004, 0],
    [0.005, 0.01],
  ])('rounds %s m to %s m', (value, rounded) => {
    expect(roundMetres(value)).toBe(rounded);
  });

  it('rounds every side of a rectangle', () => {
    expect(roundRectangle({ x: 0.123, y: 1.006, width: 2.0049, length: 1 })).toEqual({
      x: 0.12,
      y: 1.01,
      width: 2,
      length: 1,
    });
  });
});

describe('checkGardenSize', () => {
  it.each([
    ['0', 0, [{ kind: 'invalid', field: 'width' }]],
    ['negative', -1, [{ kind: 'invalid', field: 'width' }]],
    ['NaN', Number.NaN, [{ kind: 'invalid', field: 'width' }]],
    ['infinite', Number.POSITIVE_INFINITY, [{ kind: 'invalid', field: 'width' }]],
    ['under 5 mm', 0.004, [{ kind: 'invalid', field: 'width' }]],
    ['decimal', 12.5, []],
  ])('checks a %s width', (_, width, problems) => {
    expect(checkGardenSize({ width, length: 8 }, [])).toEqual(problems);
  });

  it('reports both sides', () => {
    expect(checkGardenSize({ width: 0, length: Number.NaN }, [])).toEqual([
      { kind: 'invalid', field: 'width' },
      { kind: 'invalid', field: 'length' },
    ]);
  });

  it('keeps a space that reaches the exact edge', () => {
    expect(checkGardenSize({ width: 11.5, length: 7.5 }, [east, north])).toEqual([]);
  });

  it('refuses shrinking below one space by 1 cm, naming it and the minimum', () => {
    expect(checkGardenSize({ width: 11.49, length: 8 }, [east, north])).toEqual([
      { kind: 'too-small', field: 'width', minimum: 11.5, spaces: [east] },
    ]);
  });

  it('refuses shrinking below two spaces, giving the largest minimum', () => {
    expect(checkGardenSize({ width: 6, length: 1 }, [east, north])).toEqual([
      { kind: 'too-small', field: 'width', minimum: 11.5, spaces: [east, north] },
      { kind: 'too-small', field: 'length', minimum: 7.5, spaces: [east, north] },
    ]);
  });
});

describe('checkRectangle', () => {
  const check = (rectangle: Rectangle, others: DrawnSpace[] = [east, north]) =>
    checkRectangle(rectangle, garden, others);

  it('accepts a rectangle inside at the exact edges', () => {
    expect(check({ x: 0, y: 6, width: 9.5, length: 2 })).toEqual([]);
    expect(check({ x: 11.5, y: 0, width: 0.5, length: 8 })).toEqual([]);
  });

  it('refuses a rectangle outside by 1 cm', () => {
    expect(check({ x: 0, y: 6.01, width: 9.5, length: 2 })).toEqual([
      { kind: 'outside-bottom', gardenLength: 8 },
    ]);
    expect(check({ x: 11.51, y: 0, width: 0.5, length: 8 })).toEqual([
      { kind: 'outside-right', gardenWidth: 12 },
    ]);
  });

  it('accepts touching edges and refuses an overlap of 1 cm, naming the space', () => {
    expect(check({ x: 6.5, y: 0.5, width: 3, length: 1 })).toEqual([]);
    expect(check({ x: 0.5, y: 1.7, width: 2, length: 1 })).toEqual([]);
    expect(check({ x: 6.49, y: 0.5, width: 3, length: 1 })).toEqual([
      { kind: 'overlap', space: north },
    ]);
    expect(check({ x: 6.5, y: 0.5, width: 3.01, length: 1 })).toEqual([
      { kind: 'overlap', space: east },
    ]);
  });

  it('names the first space overlapped in the order given', () => {
    expect(check({ x: 0, y: 0, width: 12, length: 8 })).toEqual([{ kind: 'overlap', space: east }]);
  });

  it.each([
    ['a negative x', { x: -0.01, y: 0, width: 1, length: 1 }, 'x'],
    ['a NaN y', { x: 0, y: Number.NaN, width: 1, length: 1 }, 'y'],
    ['a zero width', { x: 0, y: 0, width: 0, length: 1 }, 'width'],
    ['a negative length', { x: 0, y: 0, width: 1, length: -1 }, 'length'],
  ] as const)('refuses %s before anything else', (_, rectangle, field) => {
    expect(check(rectangle)).toEqual([{ kind: 'invalid', field }]);
  });
});

describe('freeSpot', () => {
  it('starts at the top-left corner of an empty garden', () => {
    expect(freeSpot(garden, [])).toEqual({ x: 0, y: 0, width: 2, length: 1 });
  });

  it('finds the first free spot against other spaces', () => {
    expect(freeSpot(garden, [east.rectangle, north.rectangle])).toEqual({
      x: 6.5,
      y: 0,
      width: 2,
      length: 1,
    });
  });

  it('reports none when nothing is free', () => {
    expect(freeSpot(garden, [{ x: 0, y: 0, width: 12, length: 8 }])).toBeUndefined();
    expect(freeSpot({ width: 1.5, length: 8 }, [])).toBeUndefined();
  });
});

describe('points', () => {
  const bed: Rectangle = { x: 0.5, y: 2.5, width: 4, length: 2 };

  it('keeps a point inside the space, edges included', () => {
    expect(toPoint(bed, 2.5, 3.5)).toEqual({ across: 0.5, down: 0.5 });
    expect(toPoint(bed, 0.5, 4.5)).toEqual({ across: 0, down: 1 });
    expect(toPoint(bed, 0.49, 3)).toBeUndefined();
    expect(toPoint(bed, 2, 4.51)).toBeUndefined();
    expect(toPoint(bed, Number.NaN, 3)).toBeUndefined();
  });

  it('keeps the point inside after moving and resizing the space', () => {
    const point = toPoint(bed, 3.5, 3)!;

    expect(pointInMetres(bed, point)).toEqual({ x: 3.5, y: 3 });
    expect(pointInMetres({ ...bed, x: 6, y: 0 }, point)).toEqual({ x: 9, y: 0.5 });
    expect(pointInMetres({ ...bed, width: 2, length: 1 }, point)).toEqual({ x: 2, y: 2.75 });
  });

  it('accepts only fractions from 0 to 1', () => {
    expect(isPoint({ across: 0, down: 1 })).toBe(true);
    expect(isPoint({ across: 1.01, down: 0.5 })).toBe(false);
    expect(isPoint({ across: Number.NaN, down: 0.5 })).toBe(false);
  });
});

describe('editing a rectangle', () => {
  const garden = { width: 12, length: 8 };
  const start: Rectangle = { x: 1.25, y: 2, width: 2, length: 1 };

  it.each([
    [1.25, 1.3],
    [1.24, 1.2],
    [0.35, 0.4],
    [0.1 + 0.2, 0.3],
    [-0.04, 0],
  ])('snaps %s m to %s m through whole centimetres', (value, snapped) => {
    expect(snapMetres(value)).toBe(snapped);
  });

  it('moves by exactly the key step, and snaps a pointer move', () => {
    expect(moveRectangle(start, 0.1, 0, garden, false)).toEqual({ ...start, x: 1.35 });
    expect(moveRectangle(start, 1, -1, garden, false)).toEqual({ ...start, x: 2.25, y: 1 });
    expect(moveRectangle(start, 0.1, 0, garden, true)).toEqual({ ...start, x: 1.35 });
    // A pointer snaps the movement, not the position: a tiny move leaves it where it was.
    expect(moveRectangle(start, 0.02, -0.03, garden, true)).toEqual(start);
    expect(moveRectangle(start, 0.97, 0.04, garden, true)).toEqual({ ...start, x: 2.25 });
  });

  it('keeps a moved rectangle inside the garden', () => {
    expect(moveRectangle(start, -5, -5, garden, false)).toEqual({ ...start, x: 0, y: 0 });
    expect(moveRectangle(start, 20, 20, garden, true)).toEqual({ ...start, x: 10, y: 7 });
    // Wider than the garden: it stays at the left edge.
    expect(moveRectangle({ ...start, width: 14 }, 3, 0, garden, true).x).toBe(0);
  });

  it('resizes the edges a handle names, inside the garden and never below 0.1 m', () => {
    expect(resizeRectangle(start, 'se', 0.1, 0.1, garden, false)).toEqual({
      ...start,
      width: 2.1,
      length: 1.1,
    });
    expect(resizeRectangle(start, 'nw', -1, -0.5, garden, true)).toEqual({
      x: 0.25,
      y: 1.5,
      width: 3,
      length: 1.5,
    });
    // A tiny pointer move keeps an off-grid edge where it was.
    expect(resizeRectangle(start, 'e', 0.03, 0, garden, true)).toEqual(start);
    expect(resizeRectangle(start, 'e', -5, 0, garden, true)).toEqual({ ...start, width: 0.1 });
    expect(resizeRectangle(start, 'n', 0, 5, garden, true)).toEqual({
      ...start,
      y: 2.9,
      length: 0.1,
    });
    expect(resizeRectangle(start, 'w', -5, 0, garden, true)).toEqual({
      ...start,
      x: 0,
      width: 3.25,
    });
    // The right and bottom edges stop at the garden's edges, as a move does.
    expect(resizeRectangle(start, 'se', 20, 20, garden, true)).toEqual({
      ...start,
      width: 10.75,
      length: 6,
    });
    expect(resizeRectangle(start, 'e', 2, 0, garden, false)).toEqual({ ...start, width: 4 });
  });

  it('draws between two points in any direction, snapped and inside the garden', () => {
    expect(rectangleBetween({ x: 5.52, y: 4.6 }, { x: 9.04, y: 5.18 }, garden)).toEqual({
      x: 5.5,
      y: 4.6,
      width: 3.5,
      length: 0.6,
    });
    expect(rectangleBetween({ x: 9, y: 5 }, { x: 5.5, y: 4.6 }, garden)).toEqual({
      x: 5.5,
      y: 4.6,
      width: 3.5,
      length: 0.4,
    });
    expect(rectangleBetween({ x: 11, y: 7 }, { x: 15, y: 9 }, garden)).toEqual({
      x: 11,
      y: 7,
      width: 1,
      length: 1,
    });
    expect(rectangleBetween({ x: 2, y: 2 }, { x: 2.01, y: 2 }, garden)).toEqual({
      x: 2,
      y: 2,
      width: 0.1,
      length: 0.1,
    });
    // A draw from the right or bottom edge, or past it, stays inside.
    expect(rectangleBetween({ x: 12, y: 8 }, { x: 12.5, y: 9 }, garden)).toEqual({
      x: 11.9,
      y: 7.9,
      width: 0.1,
      length: 0.1,
    });
    expect(rectangleBetween({ x: 6, y: 1 }, { x: 6, y: 1 }, { width: 6, length: 4 })).toEqual({
      x: 5.9,
      y: 1,
      width: 0.1,
      length: 0.1,
    });
  });

  it.each([
    [{ width: 12, length: 8 }, 1],
    [{ width: 40, length: 8 }, 1],
    [{ width: 41, length: 8 }, 2],
    [{ width: 0.8, length: 150 }, 5],
    [{ width: 1250000, length: 8 }, 50000],
  ])('keeps the grid of %o to at most 40 lines a side, every %s m', (size, step) => {
    expect(gridStep(size)).toBe(step);
  });
});
