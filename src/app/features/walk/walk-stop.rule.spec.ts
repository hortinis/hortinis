import { nextStop, rememberedOrFirst } from './walk-stop.rule';

const a = { id: 'a', name: 'East bed' };
const b = { id: 'b', name: 'Patio container' };
const c = { id: 'c', name: 'Herb spiral' };

describe('walk stops', () => {
  describe('rememberedOrFirst', () => {
    it.each([
      { case: 'an empty list without an ID', items: [], id: null, expected: null },
      { case: 'an empty list with a stale ID', items: [], id: 'a', expected: null },
      { case: 'the only item', items: [a], id: 'a', expected: a },
      { case: 'a remembered item', items: [a, b, c], id: 'b', expected: b },
      { case: 'no remembered ID', items: [a, b, c], id: null, expected: a },
      { case: 'a deleted item', items: [a, b, c], id: 'deleted', expected: a },
      { case: "another garden's item", items: [a, b], id: 'other-garden-space', expected: a },
      { case: 'a disabled garden left out of the list', items: [b, c], id: 'a', expected: b },
      { case: 'the list order without sorting', items: [c, a, b], id: null, expected: c },
    ])('returns the right item for $case', ({ items, id, expected }) => {
      expect(rememberedOrFirst(items, id)).toBe(expected);
    });

    it('matches a renamed item by ID', () => {
      const renamed = { id: 'a', name: 'North bed' };

      expect(rememberedOrFirst([b, renamed], 'a')).toBe(renamed);
    });
  });

  describe('nextStop', () => {
    it.each([
      { case: 'no stops', stops: [], id: null, expected: null },
      { case: 'one stop', stops: [a], id: 'a', expected: null },
      { case: 'one stop with an unknown ID', stops: [a], id: 'unknown', expected: null },
      { case: 'the first of two stops', stops: [a, b], id: 'a', expected: b },
      { case: 'the last of two stops', stops: [a, b], id: 'b', expected: a },
      { case: 'the first of three stops', stops: [a, b, c], id: 'a', expected: b },
      { case: 'the middle of three stops', stops: [a, b, c], id: 'b', expected: c },
      { case: 'the last of three stops', stops: [a, b, c], id: 'c', expected: a },
      { case: 'an unknown ID', stops: [a, b, c], id: 'unknown', expected: a },
      { case: 'no current ID', stops: [a, b, c], id: null, expected: a },
      { case: 'unsorted stops', stops: [c, a, b], id: 'c', expected: a },
      { case: 'the last unsorted stop', stops: [c, a, b], id: 'b', expected: c },
    ])('returns the right stop after $case', ({ stops, id, expected }) => {
      expect(nextStop(stops, id)).toBe(expected);
    });
  });
});
