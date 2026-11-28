import { type HortinisUuid } from '../../utils/uuid-v7';

/** Stored shape of a garden. It stays inside persistence; services receive `Garden`. */
export interface GardenRecord {
  id: HortinisUuid;
  name: string;
  enabled: boolean;
}
