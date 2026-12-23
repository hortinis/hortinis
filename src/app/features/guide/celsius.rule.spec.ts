import { type CatalogText } from '../suggestion';
import { celsius, inCelsius } from './celsius.rule';

/** The text with the converted unit's no-break space as a plain one. */
function plain(text: CatalogText): CatalogText {
  return typeof text === 'string'
    ? text.replaceAll('\u00a0°C', ' °C')
    : { en: text.en.replaceAll('\u00a0°C', ' °C'), fr: text.fr.replaceAll('\u00a0°C', ' °C') };
}

describe('Celsius rule', () => {
  it.each([
    ['32 °F at 95% RH.', '0 °C at 95% RH.'],
    ['Store at 32°F.', 'Store at 0 °C.'],
    ['Store at 40–45 °F with humidity.', 'Store at 4–7 °C with humidity.'],
    ['Keep at 95 to 105 °F.', 'Keep at 35 to 41 °C.'],
    ['Plums keep about 2 weeks at 31–32 °F.', 'Plums keep about 2 weeks at −1 to 0 °C.'],
    ['Hold at 33–34 °F.', 'Hold at 1 °C.'],
    ['reports 2–3 °F of warming beneath', 'reports 1–2 °C of warming beneath'],
    ['no colder than 50 °F (10 °C); no', 'no colder than 10 °C; no'],
    ['50–60 °F, then 32 °F.', '10–16 °C, then 0 °C.'],
    ['between 36 and 40 °F', 'between 2 and 4 °C'],
    ['at 33 or 40 °F', 'at 1 or 4 °C'],
    ['at 33 or 34 °F', 'at 1 °C'],
    ['at 40°–45°F', 'at 4–7 °C'],
    ['at 40° to 45 °F', 'at 4 to 7 °C'],
    ['at 40 °F-45 °F', 'at 4 °C-7 °C'],
    ['-10 °F', '−23 °C'],
    ['down to −20 °F', 'down to −29 °C'],
    ['−10 to −5 °F', '−23 to −21 °C'],
    ['4 °C (39 °F)', '4 °C'],
    ['4–7 °C (about 40–45 °F) in a cellar', '4–7 °C in a cellar'],
    ['10 °F warmer than outside', '6 °C warmer than outside'],
    ['raises soil by 5 °F', 'raises soil by 3 °C'],
    ['warming of 2–3 °F', 'warming of 1–2 °C'],
    ['a drop of about 9 °F at night', 'a drop of about 5 °C at night'],
    ['a rise in temperature of 9 °F', 'a rise in temperature of 5 °C'],
    ['5 °F lower', '3 °C lower'],
    ['9 °F of cooling', '5 °C of cooling'],
    ['Cool to 41 °F or lower.', 'Cool to 5 °C or lower.'],
    ['Space 40–45 in apart, 2 ft high.', 'Space 40–45 in apart, 2 ft high.'],
  ])('writes "%s" as "%s"', (en, expected) => {
    expect(plain(inCelsius({ en, fr: '' }))).toEqual({ en: expected, fr: '' });
    expect(plain(inCelsius(en))).toBe(expected);
  });

  it.each([
    ['32 °F à 95 % d’HR.', '0 °C à 95 % d’HR.'],
    ['Conservez à 40–45 °F.', 'Conservez à 4–7 °C.'],
    ['indique 95 à 105 °F pendant', 'indique 35 à 41 °C pendant'],
    ['entreposer entre 36 et 40 °F.', 'entreposer entre 2 et 4 °C.'],
    ['environ 2 semaines à 31–32 °F.', 'environ 2 semaines à −1 à 0 °C.'],
    ['un réchauffement de 2 à 3 °F sous un voile', 'un réchauffement de 1 à 2 °C sous un voile'],
    ['à 36 ou 40 °F', 'à 2 ou 4 °C'],
    ['jusqu’à -10 °F', 'jusqu’à −23 °C'],
    ['à 4 °C (39 °F)', 'à 4 °C'],
    ['5 °F de plus', '3 °C de plus'],
    ['9 °F de moins la nuit', '5 °C de moins la nuit'],
    ['un écart de 9 °F', 'un écart de 5 °C'],
    ['une hausse de 5 °F', 'une hausse de 3 °C'],
    ['une baisse de la température de 9 °F', 'une baisse de la température de 5 °C'],
    ['réchauffe le sol de 5 °F', 'réchauffe le sol de 3 °C'],
    ['refroidir à une température de 41 °F', 'refroidir à une température de 5 °C'],
    ['à 50 °F (10 °C) au minimum', 'à 10 °C au minimum'],
  ])('writes "%s" as "%s" in French', (fr, expected) => {
    expect(plain(inCelsius({ en: '', fr }))).toEqual({ en: '', fr: expected });
  });

  it('keeps the unit on the line of its value', () => {
    expect(inCelsius('Cure at 75–90 °F.')).toBe('Cure at 24–32\u00a0°C.');
  });

  it('rounds to whole degrees without a negative zero', () => {
    expect([32, 31.9, 14, 212].map(celsius)).toEqual([0, 0, -10, 100]);
  });
});
