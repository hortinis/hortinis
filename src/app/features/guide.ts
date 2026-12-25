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
export type GuideSectionId =
  'care' | 'watering' | 'feeding' | 'harvest' | 'spacing' | 'site' | 'traits';

/** The kinds of catalog code a guide shows with a short label. */
export type GuideCodeKind =
  | 'care'
  | 'observation'
  | 'method'
  | 'watering'
  | 'feeding'
  | 'nutrition'
  | 'operation'
  | 'start'
  | 'stage'
  | 'part'
  | 'role'
  | 'site'
  | 'trait'
  | 'stature';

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

/** A month, or the part of it a phase starts or ends in. */
export interface GuideMonth {
  month: number;
  part: string;
}

/** The value of a detail, shown as recorded. */
export type GuideValue =
  | { kind: 'texts'; texts: CatalogText[]; path?: boolean }
  | { kind: 'codes'; codes: GuideCode[] }
  | { kind: 'quantity'; quantity: GuideQuantity; condition?: CatalogText }
  /** Amounts in each unit or option the source gives; `phrase` names what they are for. */
  | { kind: 'amounts'; quantities: GuideQuantity[]; phrase: string }
  | { kind: 'timing'; timings: GuideTiming[] }
  /** What to feed with from one month to another. */
  | { kind: 'phase'; product: GuideCode; from: GuideMonth; through: GuideMonth }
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

/** One action, observation, watering step, harvest guidance or spacing of a fact. */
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

/** A variety trait: a name and its values. */
export interface GuideTrait {
  /** The trait's code, or the catalog's own label. */
  name: GuideCode | { kind: 'label'; text: CatalogText };
  part?: GuideCode;
  values: GuideValue[];
  /** The scale of a rating among the values. */
  scale?: GuideValue;
  /** The variety the source compares this one with. */
  comparedWith?: string;
}

/** Where a fact comes from, each only when the snapshot has it. */
export interface GuideSource {
  source?: EvidenceSource;
  reviewStatus?: ReviewStatus;
}

/** One catalog fact of the guide, with its source and review status. */
export interface GuideItem extends GuideSource {
  factId: string;
  groups: GuidePartGroup[];
  /** Label and value rows; only variety traits have them. */
  traits?: GuideTrait[];
  /** Details of the whole fact, such as its setting and qualifications. */
  details: GuideDetail[];
}

/** The short description at the top: the variety's own, or else the crop's. */
export interface GuideDescription extends GuideSource {
  text: CatalogText;
  scope: EvidenceScope;
  subjectId: string;
  subjectNames: CatalogNames;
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
      description?: GuideDescription;
      /** The sections with guidance, in order; none when only a description was found. */
      sections: GuideSection[];
      /** The sections without guidance, in order. */
      empty: GuideSectionId[];
      note?: GuideNote;
    };
