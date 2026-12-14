import { metresText, parseMetres, sizeText } from './metres.rule';

describe('metres', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['12', 12],
    ['12.5', 12.5],
    ['12,5', 12.5],
    [' 0,25 ', 0.25],
    ['.5', 0.5],
    ['3.', 3],
    ['0', 0],
    ['-1', undefined],
    ['8m', undefined],
    ['1,2,3', undefined],
    ['1e3', undefined],
  ])('reads %j as %j', (text, metres) => {
    expect(parseMetres(text)).toBe(metres);
  });

  it('writes metres with a point in English and a comma in French', () => {
    expect(metresText(1.25, 'en')).toBe('1.25');
    expect(metresText(1.25, 'fr')).toBe('1,25');
    expect(metresText(12, 'fr')).toBe('12');
    expect(metresText(1234.5, 'en')).toBe('1234.5');
  });

  it('writes a size with a no-break space before the unit', () => {
    expect(sizeText(12, 8, 'en')).toBe('12 × 8\u00a0m');
    expect(sizeText(1.2, 0.8, 'fr')).toBe('1,2 × 0,8\u00a0m');
  });
});
