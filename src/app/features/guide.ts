import { type CatalogNames } from './planting';
import {
  type CatalogText,
  type EvidenceContext,
  type EvidenceScope,
  type EvidenceSource,
  type GuidanceStep,
  type ReviewStatus,
} from './suggestion';

/** The sections of a growing guide, in the order the guide shows them. */
export type GuideSectionId = 'care' | 'watering' | 'harvest';

/** The kinds of catalog code a guide shows with a short label. */
export type GuideCodeKind =
  'care' | 'observation' | 'method' | 'watering' | 'operation' | 'stage' | 'part';

/** A catalog code. One without a label in Hortinis is shown as recorded. */
export interface GuideCode {
  kind: GuideCodeKind;
  code: string;
}

/** A quantity as the source gives it: one value, a range or one limit. Never evaluated. */
export interface GuideQuantity {
  minimum?: number;
  maximum?: number;
  /** The catalog's unit code; °F is already converted to `Cel`. */
  unit: string;
  qualifier?: string;
}

/** When an action applies: an event or season as written, months or an interval. */
export interface GuideTiming {
  kind: string;
  texts: CatalogText[];
  months: number[];
  interval?: GuideQuantity;
}

/** The value of a detail, shown as recorded. */
export type GuideValue =
  | { kind: 'texts'; texts: CatalogText[]; path?: boolean }
  | { kind: 'code'; code: GuideCode }
  | { kind: 'quantity'; quantity: GuideQuantity; condition?: CatalogText }
  | { kind: 'timing'; timings: GuideTiming[] }
  /** A rating's label or scale; `french` marks one the catalog has only in French. */
  | { kind: 'rating'; text: CatalogText; score?: number; french: boolean }
  | { kind: 'watering-amount'; step: GuidanceStep }
  | { kind: 'context'; context: EvidenceContext };

/** A labelled detail. `label` is a label name of the guide or a measure code of the catalog. */
export interface GuideDetail {
  label: string;
  /** For a time: the event it counts from, or `unknown` when the source does not say. */
  start?: string;
  value: GuideValue;
}

/** One action, observation, watering step or harvest guidance of a fact. */
export interface GuidePart {
  title: GuideCode;
  /** A care action's strength; `prohibited` is shown as "Do not". */
  strength?: string;
  /** The written text, in full. */
  text?: CatalogText;
  details: GuideDetail[];
}

/** Parts that belong together: alternatives, a sequence or independent ones. */
export interface GuidePartGroup {
  relationship: string;
  parts: GuidePart[];
}

/** One catalog fact of the guide, with its source and review status. */
export interface GuideItem {
  factId: string;
  groups: GuidePartGroup[];
  /** Details of the whole fact, such as its setting and qualifications. */
  details: GuideDetail[];
  /** Missing when the catalog names no source. */
  source?: EvidenceSource;
  /** Missing when the fact's content review is not in the snapshot. */
  reviewStatus?: ReviewStatus;
}

/** The guidance of one subject: the variety, the crop or the broader crop. */
export interface GuideScopeGroup {
  scope: EvidenceScope;
  subjectId: string;
  subjectNames: CatalogNames;
  items: GuideItem[];
}

export interface GuideSection {
  id: GuideSectionId;
  /** Variety, crop and broader crop, in that order, each only when it has guidance. */
  scopes: GuideScopeGroup[];
}

/**
 * What a guide leaves out: the variety, because the gardener named it, it is not in the current
 * catalog or the catalog has nothing on it; or the crop, when only its variety is in the catalog.
 */
export type GuideNote = 'own-variety' | 'missing-variety' | 'nothing-on-variety' | 'missing-crop';

/** The growing guide of a crop and variety, or why there is none. */
export type Guide =
  | { status: 'no-catalog' }
  | { status: 'own-crop'; release?: string }
  | { status: 'not-in-catalog'; release: string }
  | { status: 'no-guidance'; release: string }
  | {
      status: 'guide';
      release: string;
      /** The sections with guidance, in order. */
      sections: GuideSection[];
      /** The sections without guidance, in order. */
      empty: GuideSectionId[];
      note?: GuideNote;
    };
