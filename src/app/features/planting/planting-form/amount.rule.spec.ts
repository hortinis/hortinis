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
    ['1\u00a0000', 1000],
    ['12\u202f000', 12_000],
    ['10 20', undefined],
    ['6 0', undefined],
    ['1000 000', undefined],
    ['1  000', undefined],
    ['0 100', undefined],
    ['0', undefined],
    ['-5', undefined],
    ['2.5', undefined],
    ['2,5', undefined],
    ['1e3', undefined],
    ['about 60', undefined],
    ['100001', undefined],
  ])('reads "%s" as %s', (text, amount) => {
    expect(parseAmount(text, 'en')).toBe(amount);
    expect(parseAmount(text, 'fr')).toBe(amount);
  });

  it.each([
    ['1,000', 1000],
    ['100,000', 100_000],
    ['1,00', undefined],
    ['0,100', undefined],
    ['1000,000', undefined],
    ['1,000,000', undefined],
    [',100', undefined],
    ['1, 000', undefined],
  ])('reads "%s" as %s in English, and refuses any comma in French', (text, amount) => {
    expect(parseAmount(text, 'en')).toBe(amount);
    expect(parseAmount(text, 'fr')).toBeUndefined();
  });
});
