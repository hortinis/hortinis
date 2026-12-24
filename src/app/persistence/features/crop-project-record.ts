import { type PlantNameRecord } from './planting-record';
import { type EstimateBasis } from '../../features/crop-project';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** Stored shape of a crop project. It stays inside persistence; services receive `CropProject`. */
export interface CropProjectRecord {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  spaceId: HortinisUuid;
  crop: PlantNameRecord;
  variety?: PlantNameRecord;
  start: 'sown' | 'planted';
  /** Seeds or plants. Never with `goal`. */
  amount?: number;
  goal?: { kind: 'area'; squareMetres: number } | { kind: 'harvest'; kilograms: number };
  /** Goal projects only. The copy is stored as the domain shape it explains. */
  evidence?: EstimateBasis;
  /** `index` counts from 1. */
  repeat?: { index: number; count: number };
  remainderOf?: HortinisUuid;
  /** Local days, `YYYY-MM-DD`. */
  window?: { start: string; end: string };
  /** Oldest first, each with the local day it was moved. */
  earlierWindows: { start: string; end: string; movedOn: string }[];
  /** Fractions of the space's width and length. */
  point?: { across: number; down: number };
  /** Present, possibly empty, while the wait is on. */
  waitFor?: HortinisUuid[];
  /** The planting that recording the project added; set with `recordedOn`. */
  plantingId?: HortinisUuid;
  recordedOn?: string;
}
