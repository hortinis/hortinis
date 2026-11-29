import { reviewValueContext, reviewValueLines } from './catalog-review-value.rule';

const lines = (value: unknown, locale: 'en' | 'fr' = 'en') =>
  reviewValueLines(value, locale).map((line) => line.replace(/[\u00a0\u202f]/g, ' '));

describe('review value lines', () => {
  it('shows yield with its unit and time basis', () => {
    const value = {
      areaBasis: 'planted-area',
      harvestedPart: 'fresh pepper fruit',
      massBasis: 'total-fresh-before-grading',
      maximum: 5,
      minimum: 3.1,
      timeBasis: 'crop-cycle',
      unit: 'kg/m2',
    };
    expect(lines(value)).toEqual([
      '3.1–5 kg/m² · planted-area · fresh pepper fruit · total-fresh-before-grading · timeBasis: crop-cycle',
    ]);
    expect(lines(value, 'fr')[0]).toMatch(/^3,1–5 kg\/m²/);
  });

  it('pairs spacing distances for the same planting step', () => {
    const value = {
      evaluation: 'observation-dependent',
      series: [
        {
          steps: [
            {
              action: 'establish',
              dimensions: [
                { quantity: { maximum: 200, minimum: 150, unit: 'cm' }, role: 'within-row' },
                { quantity: { maximum: 400, minimum: 300, unit: 'cm' }, role: 'between-row' },
              ],
              layout: 'rows',
              material: 'rooted-plant',
              setting: 'outdoor',
            },
          ],
        },
      ],
    };
    expect(lines(value)).toEqual([
      'within-row 150–200 cm × between-row 300–400 cm · establish · rows · rooted-plant · outdoor',
    ]);
  });

  it('shows germination temperature, duration, timing and localized guidance', () => {
    const value = {
      applicabilityPath: ['La Ferme de Sainte Marthe seed 1511A'],
      evaluation: 'observation-dependent',
      series: [
        {
          steps: [
            {
              action: 'germinate',
              germinationDuration: { maximum: 14, minimum: 7, unit: 'd' },
              guidance: { en: 'Keep the seed warm.', fr: 'Garder la graine au chaud.' },
              material: 'seed',
              temperature: {
                medium: 'soil',
                quantity: { maximum: 75, minimum: 55, unit: '[degF]' },
                role: 'optimum',
              },
              timing: { kind: 'calendar-months', months: [2, 3] },
            },
            {
              action: 'plant-out',
              material: 'seedling',
              timing: {
                anchor: 'field transplanting',
                interval: { maximum: 10, minimum: 8, unit: 'wk' },
                kind: 'before',
              },
            },
          ],
        },
      ],
      sourceSetting: 'Supplier garden guidance, France',
    };
    expect(lines(value)).toEqual([
      'germinate · germinationDuration: 7–14 days · seed · temperature: (optimum 55–75°F · medium: soil) · timing: Feb, Mar · Keep the seed warm.',
      'plant-out · seedling · timing: 8–10 weeks before field transplanting',
    ]);
    expect(lines(value, 'fr')[0]).toBe(
      'germinate · germinationDuration: 7–14 jours · seed · temperature: (optimum 55–75 °F · medium: soil) · timing: févr., mars · Garder la graine au chaud.',
    );
    expect(reviewValueContext(value)).toEqual({
      setting: 'Supplier garden guidance, France',
      path: ['La Ferme de Sainte Marthe seed 1511A'],
    });
  });

  it('shows temperature observations with comparisons and exposure', () => {
    const value = {
      evaluation: 'observation-dependent',
      observations: [
        {
          comparison: 'below',
          duration: { amount: 2, comparison: 'more-than', kind: 'exposure', unit: 'wk' },
          guidance: 'Chilling may impair ripening.',
          medium: 'unspecified',
          quantity: { amount: 10, unit: 'Cel' },
          role: 'tissue-damage',
          stage: 'postharvest',
          timeBasis: 'sustained',
        },
      ],
    };
    expect(lines(value)).toEqual([
      'tissue-damage < 10°C · duration: exposure > 2 weeks · medium: unspecified · postharvest · timeBasis: sustained · Chilling may impair ripening.',
    ]);
  });

  it('reads units carried by ad-hoc keys', () => {
    expect(lines({ ratingF: -20, sourceLabel: 'cold temperature tolerance' })).toEqual([
      'rating: -20°F · sourceLabel: cold temperature tolerance',
    ]);
    expect(lines({ weeks: 2 })).toEqual(['2 weeks']);
    expect(lines({ minimum: 30, unit: 'cm' })).toEqual(['≥ 30 cm']);
    expect(lines({ maximum: 10, unit: 'Cel' })).toEqual(['≤ 10°C']);
    expect(
      lines({
        allOfTemperatureConditions: [
          { amount: 50, medium: 'air', operator: 'above', unit: '[degF]' },
        ],
      }),
    ).toEqual(['allOfTemperatureConditions: (> 50°F · medium: air)']);
    expect(lines('Delicata JS · Cucurbita pepo')).toEqual(['Delicata JS · Cucurbita pepo']);
  });
});
