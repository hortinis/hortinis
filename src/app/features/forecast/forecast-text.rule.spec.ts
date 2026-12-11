import { type PlantingTargetDetails } from '../activity';
import { type ForecastAlert, type ForecastEvaluation, type PrecautionRow } from '../forecast';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import {
  dayChip,
  forecastDayList,
  lineState,
  longDay,
  parseTemperature,
  shortDay,
  temperatureInput,
  temperatureText,
  toggleSign,
} from './forecast-text.rule';

const day = (value: string) => value as LocalDate;

function row(plantingId: string, added = false): PrecautionRow {
  const target: PlantingTargetDetails = {
    kind: 'planting',
    plantingId: plantingId as HortinisUuid,
    spaceId: 'bed' as HortinisUuid,
    spaceName: 'East bed',
    crop: { source: 'own', name: plantingId },
  };
  return {
    target,
    earlierOpen: false,
    ...(added ? { added: { taskId: 't' as HortinisUuid, precautionId: 'p', done: false } } : {}),
  };
}

function current(low: number, high: number, alerts: ForecastAlert[]): ForecastEvaluation {
  return {
    status: 'current',
    forecast: {
      gardenId: 'garden' as HortinisUuid,
      date: day('2026-05-06'),
      low,
      high,
      enteredOn: day('2026-05-05'),
      source: 'gardener',
    },
    alerts,
    plantings: 3,
    catalog: null,
  };
}

const alert = (warning: 'frost' | 'heat', rows: PrecautionRow[]): ForecastAlert => ({
  warning,
  threshold: warning === 'frost' ? 0 : 32,
  due: day('2026-05-05'),
  rows,
  hardy: [],
});

describe('forecast text rules', () => {
  it.each([
    [-2, 'en', '−2\u00a0°C'],
    [0, 'en', '0\u00a0°C'],
    [0.5, 'en', '0.5\u00a0°C'],
    [-0.5, 'fr', '−0,5\u00a0°C'],
    [32, 'fr', '32\u00a0°C'],
  ])('writes %d °C in %s', (value, language, text) => {
    expect(temperatureText(value, language)).toBe(text);
  });

  it('writes short and long days in each language', () => {
    expect(shortDay(day('2026-05-06'), 'en')).toBe('Wed\u00a06\u00a0May');
    expect(shortDay(day('2026-05-06'), 'fr')).toBe('mer.\u00a06\u00a0mai');
    expect(longDay(day('2026-05-06'), 'en')).toBe('Wednesday 6 May');
    expect(longDay(day('2026-05-06'), 'fr')).toBe('Mercredi 6 mai');
    expect(dayChip(day('2026-05-07'), 'en')).toEqual({ weekday: 'Thu', day: '7 May' });
    expect(dayChip(day('2026-05-07'), 'fr')).toEqual({ weekday: 'Jeu.', day: '7 mai' });
  });

  it('offers today through today + 7', () => {
    expect(forecastDayList(day('2026-05-05'))).toEqual([
      '2026-05-05',
      '2026-05-06',
      '2026-05-07',
      '2026-05-08',
      '2026-05-09',
      '2026-05-10',
      '2026-05-11',
      '2026-05-12',
    ]);
  });

  it.each([
    ['', 'en', null],
    ['  ', 'fr', null],
    ['-2', 'en', -2],
    ['−2', 'en', -2],
    ['+3', 'en', 3],
    ['0.5', 'en', 0.5],
    ['.5', 'en', 0.5],
    ['4,5', 'en', undefined],
    ['0,5', 'fr', 0.5],
    ['0.5', 'fr', 0.5],
    ['−0,5', 'fr', -0.5],
    ['4,5x', 'fr', undefined],
    ['two', 'en', undefined],
    ['1,2,3', 'fr', undefined],
  ])('reads “%s” in %s as %s', (text, language, value) => {
    expect(parseTemperature(text, language)).toBe(value);
  });

  it('toggles the sign with the ± key', () => {
    expect(toggleSign('2')).toBe('−2');
    expect(toggleSign('−2')).toBe('2');
    expect(toggleSign('-0.5')).toBe('0.5');
    expect(toggleSign('+3')).toBe('−3');
    expect(toggleSign('')).toBe('−');
  });

  it('prefills a saved temperature as the language types it', () => {
    expect(temperatureInput(-2, 'en')).toBe('−2');
    expect(temperatureInput(0.5, 'fr')).toBe('0,5');
    expect(parseTemperature(temperatureInput(-0.5, 'fr'), 'fr')).toBe(-0.5);
  });

  describe('lineState', () => {
    it('tells no forecast, expired and no alert', () => {
      expect(lineState({ status: 'no-forecast' })).toEqual({ kind: 'empty' });
      const expired = current(-1, 3, []);
      if (expired.status !== 'current') throw new Error();
      expect(lineState({ status: 'expired', forecast: expired.forecast })).toEqual({
        kind: 'expired',
      });
      expect(lineState(current(4, 15, []))).toEqual({
        kind: 'none',
        date: '2026-05-06',
        low: 4,
        high: 15,
      });
    });

    it('counts the plantings listed and the tasks added', () => {
      expect(lineState(current(-2, 13, [alert('frost', [row('a', true), row('b')])]))).toEqual(
        expect.objectContaining({ warnings: ['frost'], listed: 2, added: 1, allAdded: false }),
      );
      expect(lineState(current(-2, 13, [alert('frost', [row('a', true)])]))).toEqual(
        expect.objectContaining({ listed: 1, added: 1, allAdded: true }),
      );
      expect(lineState(current(-2, 13, [alert('frost', [])]))).toEqual(
        expect.objectContaining({ listed: 0, allAdded: false }),
      );
    });

    it('counts a planting under both alerts once, and its tasks separately', () => {
      const state = lineState(
        current(0, 32, [
          alert('frost', [row('a', true)]),
          alert('heat', [row('a', true), row('b')]),
        ]),
      );
      expect(state).toEqual(
        expect.objectContaining({
          warnings: ['frost', 'heat'],
          listed: 2,
          added: 2,
          allAdded: false,
        }),
      );
    });
  });
});
