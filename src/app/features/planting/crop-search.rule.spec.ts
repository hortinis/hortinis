import { type CatalogNames } from '../planting';
import { type CropCatalogState } from './crop-catalog';
import {
  displayName,
  normalizeName,
  plantNameText,
  searchNames,
  typedCrop,
} from './crop-search.rule';

const crop = (en?: string, fr?: string) => {
  const names: CatalogNames = {};
  if (en !== undefined) names.en = en;
  if (fr !== undefined) names.fr = fr;
  return { names };
};
const english = (items: { names: CatalogNames }[]) =>
  items.map(({ names }) => names.en ?? names.fr);

describe('crop search', () => {
  const crops = [
    crop('Tomato', 'Tomate'),
    crop('Bush snap bean', 'Haricot nain'),
    crop('Broad bean', 'Fève'),
    crop('Courgette'),
    crop(undefined, 'Potiron'),
    crop('Celeriac', 'Céleri-rave'),
    crop('Lemon thyme', 'Thym citron'),
    crop('Heart tomato', 'Cœur de bœuf'),
    crop('Sweet pepper', 'Poivron'),
  ];

  it.each([
    ['bean', 'en', ['Broad bean', 'Bush snap bean']],
    ['haricot', 'en', ['Bush snap bean']],
    ['FÈVE', 'en', ['Broad bean']],
    ['feve', 'fr', ['Broad bean']],
    ['celeri', 'fr', ['Celeriac']],
    ['rave', 'fr', ['Celeriac']],
    ['coeur', 'fr', ['Heart tomato']],
    ['pot', 'en', ['Potiron']],
    ['courg', 'fr', ['Courgette']],
    ['xyz', 'en', []],
  ])('finds %j in either language (app language %s)', (query, language, expected) => {
    expect(english(searchNames(crops, query, language as 'en' | 'fr'))).toEqual(expected);
  });

  it('lists word-start matches before matches inside a word', () => {
    const items = [crop('Pepper'), crop('Sweet pepper'), crop('Peppermint')];

    expect(english(searchNames(items, 'pep', 'en'))).toEqual([
      'Pepper',
      'Peppermint',
      'Sweet pepper',
    ]);
    expect(english(searchNames([crop('Zapper'), crop('Pea')], 'p', 'en'))).toEqual([
      'Pea',
      'Zapper',
    ]);
  });

  it("lists matches on the app language's name before matches on the other name", () => {
    const items = [crop('Tomato', 'Tomate'), crop('Tomatillo', 'Physalis')];

    expect(english(searchNames(items, 'tomat', 'fr'))).toEqual(['Tomato', 'Tomatillo']);
    expect(english(searchNames(items, 'tomat', 'en'))).toEqual(['Tomatillo', 'Tomato']);
  });

  it('returns everything alphabetically for an empty query, by the displayed name', () => {
    const items = [crop('Basil', 'Basilic'), crop(undefined, 'Ail'), crop('Chives', 'Ciboulette')];

    expect(english(searchNames(items, '  ', 'en'))).toEqual(['Ail', 'Basil', 'Chives']);
    expect(searchNames(items, '', 'fr').map(({ names }) => names.fr)).toEqual([
      'Ail',
      'Basilic',
      'Ciboulette',
    ]);
  });

  it('skips an item without a name', () => {
    expect(searchNames([crop(), crop('Basil')], '', 'en')).toEqual([crop('Basil')]);
  });

  it.each([
    [crop('Basil', 'Basilic'), 'en', { text: 'Basil', language: 'en' }],
    [crop('Basil', 'Basilic'), 'fr', { text: 'Basilic', language: 'fr' }],
    [crop('Broccoli'), 'fr', { text: 'Broccoli', language: 'en' }],
    [crop(undefined, 'Potiron'), 'en', { text: 'Potiron', language: 'fr' }],
    [crop('  ', 'Potiron'), 'en', { text: 'Potiron', language: 'fr' }],
    [crop(), 'en', undefined],
  ])('names %j in %s with fallback to the other language', (item, language, expected) => {
    expect(displayName(item.names, language as 'en' | 'fr')).toEqual(expected);
  });

  it('shows an own name as typed, in every language', () => {
    expect(plantNameText({ source: 'own', name: 'Grandma’s bean' }, 'fr')).toEqual({
      text: 'Grandma’s bean',
    });
    expect(
      plantNameText(
        { source: 'catalog', subjectId: 'broccoli', release: '1.0.0', names: { en: 'Broccoli' } },
        'fr',
      ),
    ).toEqual({ text: 'Broccoli', language: 'en' });
  });

  describe('a crop name typed in full', () => {
    const names = { en: 'Broad bean', fr: 'Fève' };
    const catalog: CropCatalogState = {
      status: 'installed',
      release: '1.0.0',
      crops: [
        { subjectId: 'broad_bean', names, varieties: [] },
        { subjectId: 'bean', names: { en: 'Bean' }, varieties: [] },
      ],
    };
    const broadBean = { source: 'catalog', subjectId: 'broad_bean', release: '1.0.0', names };

    it.each([
      ['Broad bean', 'en'],
      ['broad BEAN', 'fr'],
      ['feve', 'en'],
      ['Fève', 'fr'],
    ])('takes the catalog crop for %j (app language %s)', (text, language) => {
      expect(typedCrop(text, catalog, language as 'en' | 'fr')).toEqual(broadBean);
    });

    it('prefers the exact name to a longer one', () => {
      expect(typedCrop('bean', catalog, 'en')).toMatchObject({ subjectId: 'bean' });
    });

    it.each<[string, CropCatalogState | undefined]>([
      ['Broad', catalog],
      ['Broad bean', { status: 'none' }],
      ['Broad bean', undefined],
    ])('keeps %j as an own name without that crop in the catalog', (name, crops) => {
      expect(typedCrop(name, crops, 'en')).toEqual({ source: 'own', name });
    });
  });

  it('ignores case, accents and ligatures', () => {
    expect(normalizeName('Cœur de BŒUF · Été')).toBe('coeur de boeuf · ete');
  });
});
