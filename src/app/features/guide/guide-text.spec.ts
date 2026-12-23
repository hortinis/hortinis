import { TestBed } from '@angular/core/testing';
import { AppLanguage } from '../../localization/app-language';
import { readCatalogSchemaBundle } from '../../../../scripts/catalog-schema-bundle.mjs';
import { type GuideDetail, type GuideQuantity } from '../guide';
import * as labels from './guide-labels';
import { codeText, detailLabel, detailText, traitName, traitValue } from './guide-text';

describe('guide text', () => {
  const line = (detail: GuideDetail, language: string) => {
    const app = TestBed.inject(AppLanguage);
    app.select(language);
    return `${detailLabel(detail, app)} ${detailText(detail, app).text}`;
  };
  const quantity = (label: string, value: GuideQuantity, start?: string): GuideDetail => ({
    label,
    ...(start ? { start } : {}),
    value: { kind: 'quantity', quantity: value },
  });

  it.each<[GuideQuantity, string, string]>([
    [
      { maximum: 6, unit: 'mo', qualifier: 'estimate' },
      '6 months at most (estimate)',
      '6 mois au plus (estimation)',
    ],
    [
      { minimum: 6, unit: 'mo', qualifier: 'approximate' },
      'about 6 months at least',
      'environ 6 mois au moins',
    ],
    [
      { maximum: 10, unit: 'Cel', qualifier: 'optimum' },
      '10 °C at most (optimum)',
      '10 °C au plus (optimum)',
    ],
    [
      { minimum: 10, unit: 'Cel', qualifier: 'approximate' },
      'about 10 °C at least',
      'environ 10 °C au moins',
    ],
    [{ minimum: 10, unit: 'Cel' }, '10 °C or more', '10 °C ou plus'],
    [{ minimum: 40, unit: 'd', qualifier: 'as-little-as' }, 'as little as 40 days', 'dès 40 jours'],
    [
      { maximum: 5, unit: 'cm', qualifier: 'target-or-smaller' },
      '5 cm or smaller',
      '5 cm ou moins',
    ],
    [
      { maximum: 5, unit: 'cm', qualifier: 'new-code' },
      '5 cm at most (new-code)',
      '5 cm au plus (new-code)',
    ],
    [
      { minimum: 2, maximum: 3, unit: 'wk', qualifier: 'estimate' },
      '2–3 weeks (estimate)',
      '2–3 semaines (estimation)',
    ],
  ])('writes the quantity %j', (value, en, fr) => {
    expect(line(quantity('distance', value), 'en')).toBe(`Distance: ${en}`);
    expect(line(quantity('distance', value), 'fr')).toBe(`Distance : ${fr}`);
  });

  it.each([
    [
      'best-quality-window',
      'harvest',
      'Best used within: 2 weeks, counted from harvest',
      'À consommer sous : 2 semaines, à compter de la récolte',
    ],
    [
      'best-quality-window',
      'unknown',
      'Best used within: 2 weeks, start not stated',
      'À consommer sous : 2 semaines, départ non précisé',
    ],
    [
      'postharvest-treatment',
      'harvest',
      'Treatment lasts: 2 weeks, counted from harvest',
      'Durée du traitement : 2 semaines, à compter de la récolte',
    ],
    [
      'time-to-harvest',
      'sowing',
      'Sowing to harvest: 2 weeks',
      'Du semis à la récolte : 2 semaines',
    ],
    [
      'time-to-maturity',
      'unknown',
      'To maturity, start not stated: 2 weeks',
      'Jusqu’à maturité, départ non précisé : 2 semaines',
    ],
  ])('says what %s from %s counts from', (label, start, en, fr) => {
    const detail = quantity(label, { minimum: 2, maximum: 2, unit: 'wk' }, start);
    expect(line(detail, 'en')).toBe(en);
    expect(line(detail, 'fr')).toBe(fr);
  });

  const count = (value: number, unit = 'count') => ({ minimum: value, maximum: value, unit });
  it.each<[GuideDetail, string, string]>([
    [
      {
        label: 'amount',
        value: {
          kind: 'amounts',
          phrase: 'seed-piece',
          quantities: [{ ...count(7, 'g'), qualifier: 'approximate' }, count(0.25, 'oz')],
        },
      },
      'Amount: about 7 g · 0.25 oz of product per seed piece',
      'Quantité : environ 7 g · 0,25 oz de produit par fragment de plant',
    ],
    [
      {
        label: 'then',
        value: { kind: 'amounts', phrase: 'side-dress', quantities: [count(2), count(3)] },
      },
      'Then: 2 or 3 side dressings',
      'Ensuite : 2 ou 3 apports le long du rang',
    ],
    [
      { label: 'then', value: { kind: 'amounts', phrase: 'side-dress', quantities: [count(1)] } },
      'Then: 1 side dressing',
      'Ensuite : 1 apport le long du rang',
    ],
    [
      {
        label: 'avoid',
        value: { kind: 'codes', codes: [{ kind: 'site', code: 'loamy' }] },
      },
      'Avoid: loamy',
      'À éviter : de type terre franche',
    ],
    [
      {
        label: 'limit',
        value: { kind: 'amounts', phrase: 'year', quantities: [{ maximum: 90, unit: 'kg/ha' }] },
      },
      'Limit: 90 kg/ha at most per year',
      'Limite : 90 kg/ha au plus par an',
    ],
    [
      {
        label: 'total',
        value: { kind: 'amounts', phrase: 'new-code', quantities: [count(2, 'g')] },
      },
      'Programme total: 2 g (new-code)',
      'Total du programme : 2 g (new-code)',
    ],
    [
      {
        label: 'by-season',
        value: {
          kind: 'phase',
          product: { kind: 'nutrition', code: 'balanced-winter-citrus-feed' },
          from: { month: 11, part: 'whole-month' },
          through: { month: 3, part: 'mid' },
        },
      },
      'By season: balanced winter citrus feed, November – mid-March',
      'Selon la saison : engrais agrumes d’hiver équilibré, novembre – mi-mars',
    ],
    [
      {
        label: 'soil',
        value: {
          kind: 'codes',
          codes: [
            { kind: 'site', code: 'loam' },
            { kind: 'site', code: 'new_soil' },
          ],
        },
      },
      'Soil: loam · new_soil',
      'Sol : terre franche · new_soil',
    ],
  ])('writes %j', (detail, en, fr) => {
    expect(line(detail, 'en')).toBe(en);
    expect(line(detail, 'fr')).toBe(fr);
  });

  it('names a trait with its part, or with the catalog’s label alone', () => {
    const app = TestBed.inject(AppLanguage);
    app.select('fr');
    const part = { kind: 'part', code: 'tuber' } as const;

    expect(traitName({ name: { kind: 'trait', code: 'shape' }, part, values: [] }, app)).toBe(
      'Forme (tubercule)',
    );
    const plant = { kind: 'part', code: 'plant' } as const;
    expect(
      traitName({ name: { kind: 'trait', code: 'plant-height' }, part: plant, values: [] }, app),
    ).toBe('Hauteur du plant');
    expect(
      traitName({ name: { kind: 'trait', code: 'habit' }, part: plant, values: [] }, app),
    ).toBe('Port (plante)');
    const text = { en: 'Large tubers', fr: 'Gros tubercules' };
    expect(traitName({ name: { kind: 'label', text }, part, values: [] }, app)).toBe(
      'Gros tubercules',
    );
    const rating = { kind: 'rating', text: 'Moyenne', score: 5, french: true } as const;
    expect(traitValue(rating, app)).toEqual({ text: 'Moyenne', after: '(5)' });
    app.select('en');
    expect(traitValue(rating, app)).toMatchObject({ language: 'fr', french: true });
  });

  it('has a label for every code of the pinned schema’s feeding, site and trait guidance', () => {
    const codes = new Set<string>();
    const collect = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(collect);
      } else if (value !== null && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          for (const code of key === 'enum'
            ? (inner as unknown[])
            : key === 'const'
              ? [inner]
              : []) {
            codes.add(String(code));
          }
          collect(inner);
        }
      }
    };
    const { $defs: schemas } = readCatalogSchemaBundle();
    for (const name of ['nutrition-guidance', 'site-guidance', 'variety-traits']) {
      collect(schemas[`urn:hortinis:plants:schema:v1:${name}`]);
    }
    // Read by the rule or shown in another form: units, limits, and a trait with its own label.
    const other = [
      ...['source-guidance-only', 'independent', 'other', 'whole-month', 'pH'],
      ...['nutrient-mass', 'product-mass', 'program-total', 'per-application'],
      ...['ambiguous-area-unit', 'ambiguous-volume-unit-and-product-density'],
      ...['mm', 'cm', 'm', 'g', 'kg', 'oz', 'lb', 'kg/ha', '%', '1'],
      ...['minimum', 'maximum', 'up-to', 'at-least'],
      // Labelled with a prefix, where the plain code would say too little.
      ...['ample', 'preferred', 'well_rotted_added'],
    ];
    const known = new Set([...Object.values(labels).flatMap((map) => Object.keys(map)), ...other]);

    expect(codes.size).toBeGreaterThan(150);
    expect([...codes].filter((code) => !known.has(code))).toEqual([]);
    const app = TestBed.inject(AppLanguage);
    for (const code of ['ample', 'preferred', 'well_rotted_added', 'high']) {
      expect(codeText({ kind: 'site', code: `organic:${code}` }, app)).not.toContain('organic:');
    }
  });
});
