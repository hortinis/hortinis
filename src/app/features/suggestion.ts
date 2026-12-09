import { type CheckKind, type PlantingTargetDetails, type SoilObservation } from './activity';
import { type CatalogNames, type PlantName } from './planting';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/** Catalog text: one string in its recorded language, or both translations (ADR-0025). */
export type CatalogText = string | { en: string; fr: string };

export type { CheckKind, SoilObservation };

/** A dated check answer, as the gardener recorded it. */
export interface Observation {
  check: CheckKind;
  observation: SoilObservation;
  date: LocalDate;
}

/** Whose guidance a catalog item is: the planting's variety, its crop or the crop above it. */
export type EvidenceScope = 'variety' | 'crop' | 'broader-crop';

/** A watering amount as the source gives it. Hortinis shows it and never evaluates it. */
export interface CatalogAmount {
  dimension: 'depth-over-area' | 'volume-per-plant' | 'volume-per-container';
  unit: 'mm' | 'cm' | '[in_i]' | 'L' | 'mL';
  qualifier: 'stated' | 'approximate' | 'up-to' | 'average' | 'as-printed-inconsistent';
  value?: number;
  minimum?: number;
  maximum?: number;
}

/** A period or interval as the source gives it: one value or a range, in days or weeks. */
export interface CatalogDuration {
  unit: 'd' | 'wk';
  value?: number;
  minimum?: number;
  maximum?: number;
}

export interface CatalogInterval extends CatalogDuration {
  kind: 'every' | 'times-per-period';
}

export type CatalogAmountTiming =
  | { kind: 'per-application'; event: CatalogText }
  | { kind: 'period-total' | 'per-reported-interval'; period: CatalogDuration };

/** One step of a watering guidance fact, shown as written. */
export interface GuidanceStep {
  role: 'irrigation' | 'moisture-target' | 'water-supply' | 'water-source' | 'risk-observation';
  guidance: CatalogText;
  stage?: CatalogText;
  observationTrigger?: CatalogText;
  allOfConditions: CatalogText[];
  anyOfConditions: CatalogText[];
  amounts: CatalogAmount[];
  amountTiming?: CatalogAmountTiming;
  waterAccounting?: 'irrigation-only' | 'includes-rainfall' | 'unspecified';
  interval?: CatalogInterval;
}

/** The cultivation context the source describes. Unknown values are left out. */
export interface EvidenceContext {
  growingSystem?:
    'outdoor' | 'unheated_shelter' | 'heated_greenhouse' | 'indoor' | 'indoor_or_undercover';
  soilOrContainer?: 'in_ground' | 'container' | 'raised_bed';
  productionSetting?: 'home-garden' | 'commercial-field';
}

/** Where a catalog item comes from. The label is the URL's host or the source's real name. */
export interface EvidenceSource {
  label: string;
  url?: string;
  locator?: string;
}

export type ReviewStatus = 'unreviewed' | 'accepted' | 'rejected' | 'superseded';

/** One catalog fact shown with a suggestion, traceable to its subject, source and release. */
export interface EvidenceItem {
  scope: EvidenceScope;
  subjectId: string;
  subjectNames: CatalogNames;
  factId: string;
  steps: GuidanceStep[];
  applicability?: CatalogText;
  setting?: CatalogText;
  context: EvidenceContext;
  qualifications: CatalogText[];
  /** Missing when the catalog names no source. */
  source?: EvidenceSource;
  /** Missing when the fact's content review is not in the snapshot. */
  reviewStatus?: ReviewStatus;
  release: string;
}

/**
 * The catalog side of an explanation. With no catalog, a crop the gardener named, or no
 * guidance, the suggestion rests on the observation alone.
 */
export type CatalogEvidence =
  | { status: 'no-catalog' }
  | { status: 'own-crop' }
  | { status: 'no-guidance'; release: string }
  | { status: 'evidence'; release: string; items: EvidenceItem[] };

/** The explanation saved with a response, readable after any catalog change. */
export interface EvidenceCopy {
  observation: Observation;
  /** The crop and variety the evidence was read for, as the planting named them then. */
  planting: { crop: PlantName; variety?: PlantName };
  catalog: CatalogEvidence;
  savedOn: LocalDate;
}

/**
 * Where an episode stands. Reminded comes back on its date; accepted holds its task; settled
 * names the watering entry that settled it.
 */
export type SuggestionState =
  | { kind: 'open' }
  | { kind: 'reminded'; on: LocalDate }
  | { kind: 'accepted'; taskId: HortinisUuid }
  | { kind: 'settled'; activityId: HortinisUuid }
  | { kind: 'closed' };

/**
 * One episode of a check on a planting, unique per garden, planting, check and episode
 * number. Its dates come from the Dry entries counted in it.
 */
export interface Suggestion {
  id: string;
  gardenId: HortinisUuid;
  plantingId: HortinisUuid;
  check: CheckKind;
  episode: number;
  /** The latest Dry check of the episode. */
  observedOn: LocalDate;
  firstObservedOn: LocalDate;
  dryChecks: number;
  state: SuggestionState;
  target: PlantingTargetDetails;
  /** Saved with a task or a watering; before a response, read the catalog live. */
  evidence?: EvidenceCopy;
}

/** The gardener's "Doesn't apply here" for a check on a planting, until they restore it. */
export interface Dismissal {
  gardenId: HortinisUuid;
  plantingId: HortinisUuid;
  check: CheckKind;
  dismissedOn: LocalDate;
  target: PlantingTargetDetails;
  evidence: EvidenceCopy;
}

/** A garden's suggestions for Tasks. Open ones include reminders due today or earlier. */
export interface GardenSuggestions {
  open: Suggestion[];
  reminders: Suggestion[];
  dismissed: Dismissal[];
}

/** A check answer to record for a planting, optionally saved with work in the same save. */
export interface CheckInput {
  plantingId: HortinisUuid;
  observation: SoilObservation;
  date: LocalDate;
  /** Goes on the work entry when there is one, else on the check entry. */
  note?: string;
}
