import { type PrecautionCopy, type Warning } from '../../features/forecast';
import { type HortinisUuid } from '../../utils/uuid-v7';

/**
 * Stored shape of a garden's current forecast, one per garden. It stays inside persistence;
 * services receive `Forecast`. The gardener always entered it.
 */
export interface ForecastRecord {
  gardenId: HortinisUuid;
  /** Local day, `YYYY-MM-DD`. */
  date: string;
  /** °C. */
  low: number;
  /** °C. */
  high: number;
  /** Local day the gardener entered it. */
  enteredOn: string;
}

/**
 * Stored precaution of an added task. The ID is `precautionKey(...)`, so a retry or a second
 * tab collides instead of adding a second task. It goes with its task: deleting either
 * deletes both. The copy is stored as the domain shape it explains.
 */
export interface PrecautionRecord {
  id: string;
  gardenId: HortinisUuid;
  plantingId: HortinisUuid;
  warning: Warning;
  /** The forecast date, local day. */
  date: string;
  taskId: HortinisUuid;
  copy: PrecautionCopy;
}
