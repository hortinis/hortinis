import { type HortinisUuid } from '../../utils/uuid-v7';

/** Stored shape of a garden. It stays inside persistence; services receive `Garden`. */
export interface GardenRecord {
  id: HortinisUuid;
  name: string;
  enabled: boolean;
  /** Metres: width left to right, length top to bottom. */
  size?: { width: number; length: number };
  /** The last spring frost, a day in every year, or the answer that there is none. */
  lastFrost?:
    | { kind: 'date'; month: number; day: number; origin: 'gardener' | 'open-meteo' }
    | { kind: 'none'; origin: 'gardener' | 'open-meteo' };
}
