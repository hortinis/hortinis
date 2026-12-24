import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/** A catalog subject's names in each language, as the catalog gave them when it was chosen. */
export interface CatalogNames {
  en?: string;
  fr?: string;
}

/**
 * A crop or variety: a catalog choice, kept readable after the catalog is replaced, or a name
 * the gardener typed.
 */
export type PlantName =
  | { source: 'catalog'; subjectId: string; release: string; names: CatalogNames }
  | { source: 'own'; name: string };

export type PlantingStart = 'sown' | 'planted';

/**
 * A crop in the ground of a space, from its sowing or planting day until the day it is
 * cleared. A cleared planting leaves the walk, Log work, checks and the forecast; its history
 * stays.
 */
export interface Planting {
  id: HortinisUuid;
  gardenId: HortinisUuid;
  spaceId: HortinisUuid;
  crop: PlantName;
  variety?: PlantName;
  start: PlantingStart;
  date: LocalDate;
  /** Seeds when sown, plants when planted; garlic cloves and tubers count as plants. */
  amount?: number;
  cleared?: LocalDate;
}

export interface PlantingInput {
  spaceId: HortinisUuid;
  crop: PlantName;
  variety?: PlantName;
  start: PlantingStart;
  date: LocalDate;
  /** A whole number from 1 to 100 000. */
  amount?: number;
}

/** A planting of a garden with the name of its space, for target pickers. */
export interface GardenPlanting {
  planting: Planting;
  spaceName: string;
}

/** What removing a planting also removes. Its own Sown or Planted entry is not counted. */
export interface PlantingUsage {
  historyEntries: number;
  openTasks: number;
}
