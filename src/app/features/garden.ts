import { type HortinisUuid } from '../utils/uuid-v7';

/** A garden's outer size in metres: width left to right, length top to bottom. */
export interface GardenSize {
  width: number;
  length: number;
}

/** Where the last spring frost comes from: typed in, or looked up from a town (ADR-0027). */
export type FrostOrigin = 'gardener' | 'open-meteo';

/** The garden's average last spring frost, or the answer that it has none. */
export type LastFrost =
  | { kind: 'date'; month: number; day: number; origin: FrostOrigin }
  | { kind: 'none'; origin: FrostOrigin };

export interface Garden {
  id: HortinisUuid;
  name: string;
  enabled: boolean;
  /** Missing until the gardener enters it; a garden without a size has no plan. */
  size?: GardenSize;
  /** Missing until the gardener answers. */
  lastFrost?: LastFrost;
}

export interface CreateGardenInput {
  name: string;
}
