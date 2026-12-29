import {
  type CatalogSpacing,
  type CatalogYield,
  type DefaultSpacing,
  type ProjectGoal,
  type ProjectWindow,
  type ValueRange,
  type YieldMissing,
} from './crop-project';
import { type LastFrost } from './garden';
import { type CatalogNames, type PlantingStart, type PlantName } from './planting';
import { type SpaceSun } from './space';
import {
  type CatalogText,
  type EvidenceScope,
  type EvidenceSource,
  type MonthDay,
  type ReviewStatus,
  type WindowAction,
} from './suggestion';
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

/**
 * Why Hortinis filled in each value of a crop (ADR-0025). It names catalog facts and rules by ID,
 * which the screens read live, and keeps what the run found in the garden. A value without an
 * entry is the gardener's own.
 */
export interface FilledValues {
  space?: {
    /** The first day the crop needs the space. */
    from: LocalDate;
    /** The free area from that day, in m². */
    free: number;
    /** The largest area the crop needs, in m². Missing without an area estimate. */
    needs?: number;
    /** The sun of the space at the time; missing when it was not known. */
    sun?: SpaceSun;
    /** The earlier crop that counted: the same plant family, or the step before in the rotation. */
    before?: { kind: 'same-family' | 'follows'; crop: PlantName; year: number };
  };
  /** The default spacing whose method was used, or a green manure's time in the ground. */
  start?: { factId: string };
  dates?: {
    /**
     * The days both windows share, the later of the two, the calendar or the frost dates alone,
     * or a green manure's sowing dates between two crops.
     */
    rule: 'shared' | 'later' | 'calendar' | 'frost' | 'green-manure';
    calendarRuleId?: string;
    /** Also kept when the calendar was used alone for want of a frost date. */
    frostRuleId?: string;
    /** The garden's answer at the time; missing when there was none. */
    lastFrost?: LastFrost;
    /** Green manure: the first day the space is empty. */
    emptyFrom?: LocalDate;
    /** Green manure: the crop planned after it, and its first day. */
    next?: { crop: PlantName; from: LocalDate };
  };
  /** Without the picking period used, the numbers a repeat starts with. */
  repeat?: { factId?: string };
  /** The free area in m² and the crops that share it equally. */
  entry?: { free: number; sharedBy: number };
}

/** Crops Hortinis does not plan: `lasting` ones have no rotation group, such as perennials. */
export type NotPlanned = 'own-crop' | 'lasting' | 'not-in-catalog';

/** Why the last run left a value empty. The problems of each space are worked out when shown. */
export interface LeftEmpty {
  space?: 'none-fits' | 'none-on-plan' | 'needs-method' | 'needs-dates' | NotPlanned;
  start?: 'both-methods' | 'no-default' | NotPlanned;
  /** `no-time`: a green manure has no sowing day left in any space. */
  dates?: 'needs-method' | 'no-dates' | 'no-time' | NotPlanned;
  /** `too-short`: fewer than two sowings fit in the dates. */
  repeat?: 'too-short' | 'no-picking-period';
  /** All but `needs-space` are for a crop that has a space. */
  entry?:
    | 'needs-space'
    | 'needs-method'
    | 'needs-dates'
    | 'space-not-on-plan'
    | 'no-free-area'
    | NotPlanned;
}

/** A crop of a season draft. Everything but the crop can wait. */
export interface SeasonRow {
  id: HortinisUuid;
  crop: PlantName;
  variety?: PlantName;
  spaceId?: HortinisUuid;
  /** Missing until the gardener chooses Sow or Plant. */
  start?: PlantingStart;
  /** Missing until the gardener enters dates or says "No date yet". */
  dates?: ProjectWindow | 'no-date';
  /** Sowings or plantings in all (2 to 12) and the weeks between them (1 to 12). */
  repeat?: { count: number; weeksApart: number };
  /** For each sowing or planting. */
  entry?: SeasonEntry;
  /** Missing until the gardener chooses one; estimates then use the catalog's default. */
  spacing?: SeasonSpacing;
  /** "I grow my own seedlings", for a planted crop. */
  seedlings?: true;
  filled?: FilledValues;
  left?: LeftEmpty;
  /**
   * The crop and variety `filled` and `left` were worked out for, once the row has another. Its
   * values still count as filled in, but their reasons hold only if that crop comes back. A run
   * writes rows without it.
   */
  reasonsFor?: Pick<SeasonRow, 'crop' | 'variety'>;
}

/**
 * A run of Hortinis over a whole draft, filling values in or removing them: its rows before and
 * after. Undo takes it back while it is the draft's last run.
 */
export interface SeasonRun {
  id: HortinisUuid;
  before: SeasonRow[];
  after: SeasonRow[];
}

/** The crops a garden's gardener lists before creating their projects, in creation order. */
export interface SeasonDraft {
  gardenId: HortinisUuid;
  rows: SeasonRow[];
  changedOn: LocalDate;
  /** The last run applied and not undone: the only one Undo can take back. */
  lastRun?: HortinisUuid;
}

/** The task to sow a crop's seedlings indoors, added with its projects. */
export interface SeedlingsTask {
  id: HortinisUuid;
  title: string;
  /** The first day to sow, or today when it has passed. */
  due: LocalDate;
  /** The last day to sow. */
  until: LocalDate;
}

/**
 * Rows to turn into crop projects, with one project ID per sowing made before the call, so a
 * retry creates nothing twice, and the task of a row that needs one. Undo takes the same value
 * back.
 */
export interface SeasonCreation {
  rows: { row: SeasonRow; projectIds: HortinisUuid[]; task?: SeedlingsTask }[];
}

/** The seedlings tasks of a creation undone: those taken away, and those kept as already done. */
export interface UndoneTasks {
  removed: number;
  kept: number;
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

/** A catalog value's fact or rule and where it comes from. */
export interface PlanningOrigin {
  /** The ID of the fact or the cultivation rule. */
  id: string;
  scope: EvidenceScope;
  subjectId: string;
  subjectNames: CatalogNames;
  /** Missing when the catalog names no source. */
  source?: EvidenceSource;
  /** Missing when its content review is not in the snapshot. */
  reviewStatus?: ReviewStatus;
  release: string;
}

export type PlantFamily =
  | 'onion'
  | 'cabbage'
  | 'nightshade'
  | 'carrot'
  | 'squash'
  | 'pea'
  | 'beet'
  | 'lettuce'
  | 'grass'
  | 'other';

export type RotationStep = 'beans' | 'leaves' | 'roots' | 'fruits';

/** A time as the catalog gives it. */
export interface PlanningTime extends PlanningOrigin {
  minimum?: number;
  maximum?: number;
  unit: 'd' | 'wk' | 'mo';
  /** The longest time in days: a week is 7 and a month 31. */
  longestDays: number;
}

/** A sowing or planting window with days Hortinis can work out. */
export interface PlanningWindow<T> extends PlanningOrigin {
  action: WindowAction;
  timing: T;
  /** The season the source sows in, as the catalog codes it: `autumn` or `spring`. */
  season?: string;
  /** The places the source describes. */
  regions: CatalogText[];
}

/** Days counted from the last spring frost, negative before it. */
export interface FrostTiming {
  startOffsetDays: number;
  endOffsetDays: number;
}

/** Days of the year; the end may come before the start when the window runs over the year end. */
export interface CalendarTiming {
  start: MonthDay;
  end: MonthDay;
}

/** The windows of one use of a crop, each kind from the nearest level that has one. */
export interface PlanningWindows {
  frost: PlanningWindow<FrostTiming>[];
  calendar: PlanningWindow<CalendarTiming>[];
}

/** How long a green manure stays in the ground, from its sowing. */
export interface GreenManureStay extends PlanningTime {
  /** The stage it is dug in before, such as "heading". */
  before?: CatalogText;
  /** The months it is cut in, 1 to 12. */
  months?: number[];
  /** The sowing season it applies to; without one, it applies to every window. */
  season?: string;
}

/**
 * What automatic planning reads in the catalog for a crop and variety (ADR-0025). Each value
 * comes from the nearest level that has one: variety, then crop, then broader crop. It holds the
 * season facts too, so estimates use the same snapshot.
 */
export type PlanningFacts =
  | { status: 'own-crop' }
  | { status: 'no-catalog' }
  | (Extract<SeasonFacts, { status: 'facts' }> & {
      /** `lasting` has no rotation group, such as a perennial; `missing` is not in the catalog. */
      kind: 'crop' | 'green-manure' | 'lasting' | 'missing';
      sun?: PlanningOrigin & { accepts: SpaceSun[] };
      family?: PlanningOrigin & { family: PlantFamily };
      step?: PlanningOrigin & { step: RotationStep };
      /** The longest times to the start of harvest, from sowing and from planting, and to pick. */
      harvest: { sown?: PlanningTime; planted?: PlanningTime; picking?: PlanningTime };
      windows: Record<PlantingStart | 'indoors', PlanningWindows>;
      greenManure?: {
        stays: GreenManureStay[];
        /** The wait before the next crop, once dug in. */
        wait?: PlanningTime;
      };
    });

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
export type SeasonNeed = 'space' | 'start' | 'dates' | 'space-size';
