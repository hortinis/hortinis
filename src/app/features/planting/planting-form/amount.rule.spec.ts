import { parseAmount } from './amount.rule';

describe('parseAmount', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['60', 60],
    [' 60 ', 60],
    ['1', 1],
    ['1 000', 1000],
    ['100 000', 100_000],
    ['0', undefined],
    ['-5', undefined],
    ['2.5', undefined],
    ['2,5', undefined],
    ['1e3', undefined],
    ['about 60', undefined],
    ['100001', undefined],
  ])('reads "%s" as %s', (text, amount) => {
    expect(parseAmount(text)).toBe(amount);
  });
});
