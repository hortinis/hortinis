import { type PlantingTargetDetails } from './activity';
import { type PlantName } from './planting';
import { type EvidenceItem } from './suggestion';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/** A forecast alert: Hortinis's own frost and heat thresholds (ADR-0025). */
export type Warning = 'frost' | 'heat';

/**
 * A garden's forecast for one day, in °C. The gardener enters it; Hortinis's example is never
 * saved and cannot add tasks.
 */
export interface Forecast {
  gardenId: HortinisUuid;
  date: LocalDate;
  low: number;
  high: number;
  enteredOn: LocalDate;
  source: 'gardener' | 'example';
}

/** A forecast as the form gives it; a value the gardener left empty is missing. */
export interface ForecastInput {
  date?: LocalDate;
  low?: number | null;
  high?: number | null;
}

export type ForecastInputError =
  'date-out-of-range' | 'low-missing' | 'high-missing' | 'high-below-low';

/**
 * How the active catalog classes a planting for frost: from the nearest decisive
 * `frost_sensitivity` fact of its variety, crop or broader crop. Not known has no catalog, a
 * crop the gardener named, or no decisive value.
 */
export type FrostClass =
  | { kind: 'sensitive'; evidence: EvidenceItem }
  | { kind: 'not-known'; reason: 'no-catalog' | 'own-crop' | 'no-value' }
  | { kind: 'hardy'; evidence: EvidenceItem };

/** A planting, with its space, and its frost class. */
export interface FrostMatch {
  target: PlantingTargetDetails;
  frost: FrostClass;
}

/** The task added for a planting, warning and forecast date. A done task stays added. */
export interface AddedTask {
  taskId: HortinisUuid;
  precautionId: string;
  /** The task's due date now; the gardener may have changed or cleared it. */
  due?: LocalDate;
  done: boolean;
}

/** A planting listed under an alert, offered Add task unless its task is added. */
export interface PrecautionRow {
  target: PlantingTargetDetails;
  /** Frost rows only: sensitive or not known. */
  frost?: Exclude<FrostClass, { kind: 'hardy' }>;
  added?: AddedTask;
  /** An open task of the same warning exists for the planting from another forecast date. */
  earlierOpen: boolean;
}

/** One alert of a current forecast. Rows are by space, then planting creation order. */
export interface ForecastAlert {
  warning: Warning;
  /** The threshold that applied, in °C. */
  threshold: number;
  /** The due date of a task added now. */
  due: LocalDate;
  rows: PrecautionRow[];
  /** Frost only: plantings the catalog classes as hardy, with no Add task. */
  hardy: FrostMatch[];
}

/** A garden's forecast for today: none, expired, or current with its alerts. */
export type ForecastEvaluation =
  | { status: 'no-forecast' }
  | { status: 'expired'; forecast: Forecast }
  | {
      status: 'current';
      forecast: Forecast;
      alerts: ForecastAlert[];
      /** The garden's plantings, to tell "no plantings" from "no match". */
      plantings: number;
      /** The active catalog release, `null` with no catalog. */
      catalog: { release: string } | null;
    };

/** What the forecast line shows for one alert. Done tasks count as added. */
export interface AlertSummary {
  warning: Warning;
  listed: number;
  added: number;
  allAdded: boolean;
}

/**
 * The precaution's saved copy, kept with its task: the forecast, the threshold and, for
 * frost, the evidence the planting was listed with, as recorded. It stays readable after the
 * forecast is replaced or expires, a language switch, a catalog replacement or a rollback.
 */
export interface PrecautionCopy {
  warning: Warning;
  threshold: number;
  due: LocalDate;
  forecast: { date: LocalDate; low: number; high: number; enteredOn: LocalDate };
  /** The crop and variety as the planting named them then. */
  planting: { crop: PlantName; variety?: PlantName };
  /** Frost only. */
  frost?: Exclude<FrostClass, { kind: 'hardy' }>;
  /** Frost only: the active catalog release when the task was added. */
  release?: string;
  savedOn: LocalDate;
}

/** A precaution task of a garden: the key it was added under and its task's state. */
export interface PrecautionTask {
  id: string;
  plantingId: HortinisUuid;
  warning: Warning;
  date: LocalDate;
  taskId: HortinisUuid;
  due?: LocalDate;
  done: boolean;
}

/** What a garden's forecast evaluation reads from the garden, in one live read. */
export interface GardenForecast {
  forecast?: Forecast;
  /** By space, then planting creation order. */
  plantings: PlantingTargetDetails[];
  precautions: PrecautionTask[];
}

/** The `frost_sensitivity` facts of one snapshot by subject, with each growing type's broader crop. */
export interface FrostFacts {
  release: string;
  items: ReadonlyMap<string, EvidenceItem[]>;
  broader: ReadonlyMap<string, string>;
}
