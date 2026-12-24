import { type PlantingInput, type Planting, type PlantName } from '../../features/planting';
import { type LocalDate } from '../../utils/local-date.rule';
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
  /** Seeds when sown, plants when planted. */
  amount?: number;
  /** Local day the planting was cleared, `YYYY-MM-DD`. */
  clearedOn?: string;
  /** Set with `clearedOn`: the Cleared history entry's ID, generated when cleared. */
  clearedEntryId?: HortinisUuid;
}

export function toPlantName(record: PlantNameRecord): PlantName {
  return record.source === 'own'
    ? { source: 'own', name: record.name }
    : {
        source: 'catalog',
        subjectId: record.subjectId,
        release: record.release,
        names: { ...record.names },
      };
}

export function toPlanting(record: PlantingRecord): Planting {
  const planting: Planting = {
    id: record.id,
    gardenId: record.gardenId,
    spaceId: record.spaceId,
    crop: toPlantName(record.crop),
    start: record.start,
    date: record.date as LocalDate,
  };
  if (record.variety) {
    planting.variety = toPlantName(record.variety);
  }
  if (record.amount !== undefined) {
    planting.amount = record.amount;
  }
  if (record.clearedOn) {
    planting.cleared = record.clearedOn as LocalDate;
  }
  return planting;
}

/** A new planting's record. A changed planting keeps its cleared day separately. */
export function toPlantingRecord(
  id: HortinisUuid,
  gardenId: HortinisUuid,
  input: PlantingInput,
): PlantingRecord {
  const record: PlantingRecord = {
    id,
    gardenId,
    spaceId: input.spaceId,
    crop: toPlantName(input.crop),
    start: input.start,
    date: input.date,
  };
  if (input.variety) {
    record.variety = toPlantName(input.variety);
  }
  if (input.amount !== undefined) {
    record.amount = input.amount;
  }
  return record;
}
