import {
  type CheckKind,
  type EmergenceObservation,
  type PlantingTargetDetails,
  type SoilObservation,
} from './activity';
import { type CatalogNames, type PlantingStart, type PlantName } from './planting';
import { type LocalDate } from '../utils/local-date.rule';
import { type HortinisUuid } from '../utils/uuid-v7';

/** Catalog text: one string in its recorded language, or both translations (ADR-0025). */
export type CatalogText = string | { en: string; fr: string };

export type { CheckKind, EmergenceObservation, SoilObservation };

/** A check answer: the soil near the roots, whether a crop came up, or "Not yet". */
export type CheckAnswer = SoilObservation | EmergenceObservation | 'not-yet';

/** A dated check answer, as the gardener recorded it. */
export interface Observation {
  check: CheckKind;
  observation: CheckAnswer;
  date: LocalDate;
}

/** The plant facts Hortinis shows with a check. */
export type EvidencePredicate =
  | 'watering_guidance'
  | 'germination_profile'
  | 'harvest_guidance'
  | 'days_to_first_harvest'
  | 'frost_sensitivity';

/** A `frost_sensitivity` value as the catalog records it. */
export type FrostSensitivity = 'sensitive' | 'tolerant' | 'hardy' | 'unknown';

/** Temperatures in °C as the source gives them, never evaluated. */
export interface CatalogTemperature {
  optimum?: number;
  minimum?: number;
  maximum?: number;
}

/** A germination time in days, measured at the temperature the source names. */
export interface GerminationTime {
  minimum?: number;
  maximum?: number;
  temperature?: CatalogTemperature;
}

/**
 * A time to harvest as the source gives it, counted from `start`: a `harvest_guidance` start
 * such as `sowing` or `germination`, or a `days_to_first_harvest` anchor such as
 * `after_transplant`. Hortinis counts only supported starts in days or weeks without a condition.
 */
export interface HarvestTime {
  start: string;
  unit: 'h' | 'd' | 'wk' | 'mo';
  minimum?: number;
  maximum?: number;
  qualifier?: 'estimate' | 'approximate' | 'as-little-as';
  condition?: CatalogText;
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
  predicate: EvidencePredicate;
  /** Watering guidance only. */
  steps: GuidanceStep[];
  /** `germination_profile` only. */
  germination?: GerminationTime;
  /** `harvest_guidance` only: its text, quoted as recorded. */
  guidance?: CatalogText;
  /** `harvest_guidance` time-to-harvest items, or the `days_to_first_harvest` value. */
  harvestTimes?: HarvestTime[];
  /** `harvest_guidance` conditions on the whole fact: none of its times is counted. */
  conditions?: CatalogText[];
  /** `frost_sensitivity` only. */
  frostSensitivity?: FrostSensitivity;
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

/** The sowing and planting actions a catalog window names. Harvest windows are not shown. */
export type WindowAction =
  | 'sow_indoors_or_undercover'
  | 'establish_outdoors'
  | 'direct_sow'
  | 'transplant'
  | 'start_indoors'
  | 'plant';

/** A day of the year as the catalog writes it, with no year. */
export interface MonthDay {
  month: number;
  day: number;
}

/** A condition of a conditional season, as written. Temperatures are in °C. */
export type WindowCondition =
  | { kind: 'observation'; guidance: CatalogText; transplantOnly: boolean }
  | { kind: 'air-temperature'; reliablyAbove: number }
  | { kind: 'soil-temperature'; atLeast?: number; atMost?: number };

/**
 * When a catalog window falls: calendar days (the end may come before the start when the
 * window runs over the year end), or a season that starts when its conditions are met.
 */
export type WindowTiming =
  | { kind: 'dates'; start: MonthDay; end: MonthDay }
  | {
      kind: 'conditions';
      season: string;
      conditions: WindowCondition[];
      limitations?: CatalogText;
    };

/**
 * A catalog sowing or planting window, shown as written with the regions and growing system it
 * was recorded for. Hortinis never evaluates it or compares it with the garden (ADR-0025).
 */
export interface CatalogWindowItem {
  ruleId: string;
  action: WindowAction;
  timing: WindowTiming;
  /** The places the source describes, such as "France (Bordeaux)". */
  regions: CatalogText[];
  growingSystem?: EvidenceContext['growingSystem'];
  qualifications: CatalogText[];
  scope: EvidenceScope;
  subjectId: string;
  subjectNames: CatalogNames;
  /** Missing when the catalog names no source. */
  source?: EvidenceSource;
  /** Missing when the rule's content review is not in the snapshot. */
  reviewStatus?: ReviewStatus;
  release: string;
}

/** The catalog windows for a crop and variety, or why there are none. */
export type CatalogWindows =
  | { status: 'no-catalog' }
  | { status: 'own-crop' }
  | { status: 'no-windows'; release: string }
  | { status: 'windows'; release: string; items: CatalogWindowItem[] };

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
 * names the entry that answered it: a watering, a Came up entry or a harvest. A sowing check
 * closes when nothing came up.
 */
export type SuggestionState =
  | { kind: 'open' }
  | { kind: 'reminded'; on: LocalDate }
  | { kind: 'accepted'; taskId: HortinisUuid }
  | { kind: 'settled'; activityId: HortinisUuid }
  | { kind: 'closed' };

interface SuggestionBase {
  id: string;
  gardenId: HortinisUuid;
  plantingId: HortinisUuid;
  episode: number;
  state: SuggestionState;
  target: PlantingTargetDetails;
  /** Saved with a response; before a response, read the catalog live. */
  evidence?: EvidenceCopy;
}

/**
 * One episode of the watering check on a planting, unique per garden, planting, check and
 * episode number. Its dates come from the Dry entries counted in it.
 */
export interface WateringSuggestion extends SuggestionBase {
  check: 'watering';
  /** The latest Dry check of the episode. */
  observedOn: LocalDate;
  firstObservedOn: LocalDate;
  dryChecks: number;
}

/** The planting a sowing check is about: how it started, and when it came up. */
export interface SowingRecord {
  start: PlantingStart;
  date: LocalDate;
  cameUpOn?: LocalDate;
}

/** The catalog time a sowing check's due date is counted from, for the date line. */
export interface SowingTiming {
  factId: string;
  scope: EvidenceScope;
  /** What the time counts from: the sowing or planting day, or the day it came up. */
  from: 'sown' | 'planted' | 'came-up';
  startOn: LocalDate;
  amount: number;
  unit: 'd' | 'wk';
}

/**
 * "Has … come up?" or "Is … ready to harvest?": one per planting (episode 1). Hortinis
 * derives it from the planting, its answers and the active catalog; it is stored only once
 * answered.
 */
export interface SowingSuggestion extends SuggestionBase {
  check: 'emergence' | 'harvest';
  dueOn: LocalDate;
  record: SowingRecord;
  timing: SowingTiming;
}

export type Suggestion = WateringSuggestion | SowingSuggestion;

/**
 * A planting with what its sowing checks need from the garden: the stored answers, the day
 * it came up and the harvest that ended its harvest check.
 */
export interface SowingPlanting {
  target: PlantingTargetDetails;
  gardenId: HortinisUuid;
  start: PlantingStart;
  date: LocalDate;
  emergenceId: string;
  harvestId: string;
  emergence?: { state: SuggestionState; evidence?: EvidenceCopy };
  harvest?: { state: SuggestionState; evidence?: EvidenceCopy };
  cameUpOn?: LocalDate;
  /** A harvest entry on the planting: the harvest check does not return. */
  harvestedBy?: HortinisUuid;
}

/**
 * Shown facts of some predicates in one catalog snapshot by subject ID, with each growing
 * type's broader crop: the sowing checks' timings, or the forecast's frost facts.
 */
export interface SubjectFacts {
  release: string;
  items: ReadonlyMap<string, EvidenceItem[]>;
  broader: ReadonlyMap<string, string>;
}

/** The germination and time-to-harvest facts of a snapshot. Both checks read the same items. */
export type SowingTimings = SubjectFacts;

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

/**
 * Check answers to record for a planting, optionally saved with work in the same save: the
 * soil near the roots, and the sowing checks due for it.
 */
export interface CheckInput {
  plantingId: HortinisUuid;
  observation?: SoilObservation;
  /**
   * "Has … come up?": Came up and Nothing came up are history entries with this ID, Not yet a
   * reminder. Not yet asks again a fixed number of days after the day it is answered.
   */
  emergence?: { answer: EmergenceObservation | 'not-yet'; entryId: HortinisUuid };
  /** "Ready to harvest?" Not yet: asks again a fixed number of days after today. */
  harvest?: 'not-yet';
  date: LocalDate;
  /** Goes on the work entry when there is one, else on the check entry. */
  note?: string;
}
