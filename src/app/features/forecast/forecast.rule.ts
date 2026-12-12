import { type PlantingTargetDetails } from '../activity';
import {
  type AlertSummary,
  type Forecast,
  type ForecastAlert,
  type ForecastEvaluation,
  type ForecastInput,
  type ForecastInputError,
  type FrostClass,
  type GardenForecast,
  type PrecautionRow,
  type Warning,
} from '../forecast';
import { type PlantName } from '../planting';
import { type SubjectFacts } from '../suggestion';
import { sowingChain } from '../suggestion/sowing-checks.rule';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** Frost when the low is at or below 0 °C (Hortinis's own rule). */
export const frostThreshold = 0;

/** Heat when the high is at or above 32 °C (Hortinis's own rule). */
export const heatThreshold = 32;

/** A forecast is for a day from today through this many days ahead. */
export const forecastDays = 7;

/** The example is a frost for tomorrow, evaluated against the garden's plantings. */
export const exampleForecast = { days: 1, low: -2, high: 14 } as const;

/** The last day a forecast may be for. */
export function lastForecastDay(today: LocalDate): LocalDate {
  return addDays(today, forecastDays);
}

function present(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** The errors of a forecast input, in field order; none when it can be saved. */
export function validateForecast(input: ForecastInput, today: LocalDate): ForecastInputError[] {
  const errors: ForecastInputError[] = [];
  if (!input.date || input.date < today || input.date > lastForecastDay(today)) {
    errors.push('date-out-of-range');
  }
  if (!present(input.low)) {
    errors.push('low-missing');
  }
  if (!present(input.high)) {
    errors.push('high-missing');
  }
  if (present(input.low) && present(input.high) && input.high < input.low) {
    errors.push('high-below-low');
  }
  return errors;
}

/** The alerts a low and a high cross, frost first. */
export function activeWarnings(low: number, high: number): Warning[] {
  const warnings: Warning[] = [];
  if (low <= frostThreshold) {
    warnings.push('frost');
  }
  if (high >= heatThreshold) {
    warnings.push('heat');
  }
  return warnings;
}

export function warningThreshold(warning: Warning): number {
  return warning === 'frost' ? frostThreshold : heatThreshold;
}

/**
 * A precaution task's due date: frost the day before the forecast date, or today once that
 * day has come; heat on the forecast date.
 */
export function precautionDue(warning: Warning, date: LocalDate, today: LocalDate): LocalDate {
  if (warning === 'heat') {
    return date;
  }
  const dayBefore = addDays(date, -1);
  return dayBefore < today ? today : dayBefore;
}

/** A forecast expires once its date is before today. */
export function forecastExpired(date: LocalDate, today: LocalDate): boolean {
  return date < today;
}

/**
 * A planting's frost class from the catalog: the nearest level of its variety, crop and
 * broader crop with a decisive `sensitive` or `hardy` value wins, and `sensitive` wins over
 * `hardy` at the same level. `unknown` and `tolerant` decide nothing. Without such a value, or
 * for a crop the gardener named or with no catalog, it is not known.
 */
export function classifyFrost(
  planting: { crop: PlantName; variety?: PlantName },
  facts: SubjectFacts | null,
): FrostClass {
  if (planting.crop.source === 'own') {
    return { kind: 'not-known', reason: 'own-crop' };
  }
  if (!facts) {
    return { kind: 'not-known', reason: 'no-catalog' };
  }
  for (const { items } of sowingChain(planting, facts)) {
    const sensitive = items.find(({ frostSensitivity }) => frostSensitivity === 'sensitive');
    if (sensitive) {
      return { kind: 'sensitive', evidence: sensitive };
    }
    const hardy = items.find(({ frostSensitivity }) => frostSensitivity === 'hardy');
    if (hardy) {
      return { kind: 'hardy', evidence: hardy };
    }
  }
  return { kind: 'not-known', reason: 'no-value' };
}

/**
 * The deterministic key of a precaution task: one per garden, planting, warning and forecast
 * date, so a retry or a second tab collides instead of adding a second task.
 */
export function precautionKey(
  gardenId: HortinisUuid,
  plantingId: HortinisUuid,
  warning: Warning,
  date: LocalDate,
): string {
  return `${gardenId}:${plantingId}:${warning}:${date}`;
}

/** The warning of a precaution task, read from its key. */
export function precautionWarning(precautionId: string): Warning {
  return precautionId.split(':')[2] === 'heat' ? 'heat' : 'frost';
}

/**
 * A garden's forecast for today. An expired forecast has no alerts. Each alert lists its
 * plantings with the task added under its key, if any, and whether an open task of the same
 * warning exists from another forecast date. A hardy planting is listed only once its task for
 * this date was added, as when the catalog changed after the task was added.
 */
export function evaluateForecast(
  garden: GardenForecast,
  facts: SubjectFacts | null,
  today: LocalDate,
): ForecastEvaluation {
  const { forecast, plantings, precautions } = garden;
  if (!forecast) {
    return { status: 'no-forecast' };
  }
  if (forecastExpired(forecast.date, today)) {
    return { status: 'expired', forecast };
  }
  const row = (warning: Warning, target: PlantingTargetDetails): PrecautionRow => {
    const ofPlanting = precautions.filter(
      (task) => task.plantingId === target.plantingId && task.warning === warning,
    );
    const added = ofPlanting.find(({ date }) => date === forecast.date);
    const result: PrecautionRow = {
      target,
      earlierOpen: ofPlanting.some(({ date, done }) => date !== forecast.date && !done),
    };
    if (added) {
      result.added = { taskId: added.taskId, precautionId: added.id, done: added.done };
      if (added.due) {
        result.added.due = added.due;
      }
    }
    return result;
  };
  const alerts = activeWarnings(forecast.low, forecast.high).map((warning): ForecastAlert => {
    const alert: ForecastAlert = {
      warning,
      threshold: warningThreshold(warning),
      due: precautionDue(warning, forecast.date, today),
      rows: [],
      hardy: [],
    };
    for (const target of plantings) {
      if (warning === 'heat') {
        alert.rows.push(row(warning, target));
        continue;
      }
      const frost = classifyFrost(target, facts);
      const listed = row(warning, target);
      if (frost.kind === 'hardy' && !listed.added) {
        alert.hardy.push({ target, frost });
      } else {
        alert.rows.push({ ...listed, frost });
      }
    }
    return alert;
  });
  return {
    status: 'current',
    forecast,
    alerts,
    plantings: plantings.length,
    catalog: facts && { release: facts.release },
  };
}

/** Hortinis's example for a garden: a frost tomorrow, never saved. */
export function gardenExample(gardenId: HortinisUuid, today: LocalDate): Forecast {
  return {
    gardenId,
    date: addDays(today, exampleForecast.days),
    low: exampleForecast.low,
    high: exampleForecast.high,
    enteredOn: today,
    source: 'example',
  };
}

/** The forecast line: per alert, the plantings listed and the tasks added; all added needs one. */
export function alertSummaries(evaluation: ForecastEvaluation): AlertSummary[] {
  if (evaluation.status !== 'current') {
    return [];
  }
  return evaluation.alerts.map(({ warning, rows }) => {
    const added = rows.filter((row) => row.added).length;
    return {
      warning,
      listed: rows.length,
      added,
      allAdded: rows.length > 0 && added === rows.length,
    };
  });
}
