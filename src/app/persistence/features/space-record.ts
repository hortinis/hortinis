import { type HortinisUuid } from '../../utils/uuid-v7';

/** Stored shape of a space. It stays inside persistence; services receive `Space`. */
export interface SpaceRecord {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  name: string;
}
