import { type HortinisUuid } from '../../utils/uuid-v7';

/** Stored shape of a space. It stays inside persistence; services receive `Space`. */
export interface SpaceRecord {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  name: string;
  /** Metres from the garden's top-left corner. Missing while the space is not on the plan. */
  rectangle?: { x: number; y: number; width: number; length: number };
  sun?: 'full-sun' | 'partial-shade' | 'shade';
}
