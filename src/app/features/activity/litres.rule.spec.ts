import { parseLitres, validLitres } from './litres.rule';

describe('litres', () => {
  it.each([
    ['0,5', 0.5],
    ['0.5', 0.5],
    [' 2 ', 2],
    ['12', 12],
    ['1,25', 1.25],
    [',5', 0.5],
    ['3.', 3],
    ['5000', 5000],
  ])('reads %j as %d litres', (text, litres) => {
    expect(parseLitres(text)).toEqual({ valid: true, litres });
  });

  it.each(['', '   '])('reads %j as no amount', (text) => {
    expect(parseLitres(text)).toEqual({ valid: true });
  });

  it.each(['0', '0,0', '-1', 'abc', '1,5,2', '1.5.2', '1 000', '1e3', '½', 'Infinity', '.', '2 L'])(
    'refuses %j',
    (text) => {
      expect(parseLitres(text)).toEqual({ valid: false });
    },
  );

  it.each([
    [0.5, true],
    [5000, true],
    [0, false],
    [-1, false],
    [Number.NaN, false],
    [Number.POSITIVE_INFINITY, false],
  ])('checks %d as a recorded amount: %s', (litres, valid) => {
    expect(validLitres(litres)).toBe(valid);
  });
});
