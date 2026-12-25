import {
  type CatalogSpacing,
  type CatalogYield,
  type DefaultSpacing,
  type ProjectGoal,
  type ProjectWindow,
  type ValueRange,
  type YieldMissing,
} from './crop-project';
import { type PlantingStart, type PlantName } from './planting';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/**
 * The one value the gardener enters for a crop: seeds or plants, an area, the whole space, or
 * the harvest wanted. Hortinis estimates the others.
 */
export type SeasonEntry = { kind: 'count'; amount: number } | { kind: 'whole-space' } | ProjectGoal;

/** The spacing the gardener chose: a `CatalogSpacing` by its ID, or their own in cm. */
export type SeasonSpacing =
  { source: 'catalog'; id: string } | { source: 'own'; withinRow: number; betweenRows: number };

/** A crop of a season draft. Everything but the crop and its method can wait. */
export interface SeasonRow {
  id: HortinisUuid;
  crop: PlantName;
  variety?: PlantName;
  spaceId?: HortinisUuid;
  start: PlantingStart;
  /** Missing until the gardener enters dates or says "No date yet". */
  dates?: ProjectWindow | 'no-date';
  /** Sowings or plantings in all (2 to 12) and the weeks between them (1 to 12). */
  repeat?: { count: number; weeksApart: number };
  /** For each sowing or planting. */
  entry?: SeasonEntry;
  /** Missing until the gardener chooses one; estimates then use the catalog's default. */
  spacing?: SeasonSpacing;
}

/** The crops a garden's gardener lists before creating their projects, in creation order. */
export interface SeasonDraft {
  gardenId: HortinisUuid;
  rows: SeasonRow[];
  changedOn: LocalDate;
}

/**
 * Rows to turn into crop projects, with one project ID per sowing made before the call, so a
 * retry creates nothing twice. Undo takes the same value back.
 */
export interface SeasonCreation {
  rows: { row: SeasonRow; projectIds: HortinisUuid[] }[];
}

/**
 * The catalog's spacings, default spacings and yields for a crop and variety, variety first,
 * then crop, then broader crop; yields Hortinis does not use are included. The lists are empty
 * when the catalog has nothing on the crop.
 */
export type SeasonFacts =
  | { status: 'own-crop' }
  | { status: 'no-catalog' }
  | {
      status: 'facts';
      release: string;
      spacings: CatalogSpacing[];
      defaults: DefaultSpacing[];
      yields: CatalogYield[];
    };

/** Why a value cannot be estimated. */
export type MissingReason = YieldMissing | 'no-spacing-chosen' | 'space-not-on-plan';

export type Estimate =
  | { kind: 'entered'; value: number }
  | ({ kind: 'estimated' } & ValueRange)
  | { kind: 'missing'; reason: MissingReason };

/**
 * The three values of an entry, none rounded. An estimated `count` is always plants left
 * growing, never seeds; an area from a number of seeds counts every seed as a plant.
 */
export interface SeasonEstimate {
  /** Seeds or plants. */
  count: Estimate;
  /** In m². */
  area: Estimate;
  /** In kg. */
  harvest: Estimate;
}

/** What a row still needs before its projects can be created. */
export type SeasonNeed = 'space' | 'dates' | 'space-size';
