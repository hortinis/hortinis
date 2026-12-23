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
