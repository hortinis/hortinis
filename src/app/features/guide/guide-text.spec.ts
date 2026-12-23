import { TestBed } from '@angular/core/testing';
import { AppLanguage } from '../../localization/app-language';
import { type GuideDetail, type GuideQuantity } from '../guide';
import { detailLabel, detailText } from './guide-text';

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
});
