import { type HortinisUuid } from '../../utils/uuid-v7';

export type PlantNameRecord =
  | { source: 'catalog'; subjectId: string; release: string; names: { en?: string; fr?: string } }
  | { source: 'own'; name: string };

/** Stored shape of a planting. It stays inside persistence; services receive `Planting`. */
export interface PlantingRecord {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  spaceId: HortinisUuid;
  crop: PlantNameRecord;
  variety?: PlantNameRecord;
  start: 'sown' | 'planted';
  /** Local day, `YYYY-MM-DD`. */
  date: string;
}
