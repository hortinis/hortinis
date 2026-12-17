import { type HortinisUuid } from '../utils/uuid-v7';

/** A garden's outer size in metres: width left to right, length top to bottom. */
export interface GardenSize {
  width: number;
  length: number;
}

export interface Garden {
  id: HortinisUuid;
  name: string;
  enabled: boolean;
  /** Missing until the gardener enters it; a garden without a size has no plan. */
  size?: GardenSize;
}

export interface CreateGardenInput {
  name: string;
}
