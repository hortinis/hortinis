import { type CatalogNames, type PlantName } from '../planting';
import {
  type CatalogAmount,
  type CatalogAmountTiming,
  type CatalogInterval,
  type CatalogText,
  type EvidenceContext,
  type EvidenceItem,
  type EvidenceScope,
  type EvidenceSource,
  type GuidanceStep,
  type ReviewStatus,
} from '../suggestion';

/** A validated catalog record. The rules read only the fields they need. */
export type CatalogRecord = Readonly<Record<string, unknown>> & { readonly id: string };

/** A subject of the evidence chain to look up, with the scope its guidance has. */
export interface EvidenceSubject {
  scope: EvidenceScope;
  subjectId: string;
}

/** The catalog records of one subject that its evidence items come from. */
export interface SubjectRecords {
  scope: EvidenceScope;
  subject: CatalogRecord;
  /** Records whose subject is this one: its facts and localized names among others. */
  entries: readonly { kind: string; record: CatalogRecord }[];
  /** Evidence references, sources, reviews and cultivation contexts by ID. */
  related: ReadonlyMap<string, CatalogRecord>;
}

/**
 * The first subjects to read for a planting: its catalog variety, then its catalog crop. The
 * crop's broader crop comes from the crop record with `broaderCropId`.
 */
export function evidenceSubjects(crop: PlantName, variety?: PlantName): EvidenceSubject[] {
  const subjects: EvidenceSubject[] = [];
  if (variety?.source === 'catalog') {
    subjects.push({ scope: 'variety', subjectId: variety.subjectId });
  }
  if (crop.source === 'catalog') {
    subjects.push({ scope: 'crop', subjectId: crop.subjectId });
  }
  return subjects;
}

/** Whether two plant names name the same catalog subject, or the same own name. */
function samePlant(a: PlantName | undefined, b: PlantName | undefined): boolean {
  if (!a || !b) {
    return a === b;
  }
  if (a.source === 'own') {
    return b.source === 'own' && a.name === b.name;
  }
  return b.source === 'catalog' && a.subjectId === b.subjectId && a.release === b.release;
}

/**
 * Whether two plantings read the same evidence: the same crop and variety. A live read of a
 * planting emits a new object after unrelated writes; this keeps its evidence from reloading.
 */
export function sameEvidencePlanting(
  a: { crop: PlantName; variety?: PlantName } | undefined,
  b: { crop: PlantName; variety?: PlantName } | undefined,
): boolean {
  if (!a || !b) {
    return a === b;
  }
  return samePlant(a.crop, b.crop) && samePlant(a.variety, b.variety);
}

/** The crop above a growing type, from its `parentPlantConceptId`. */
export function broaderCropId(crop: CatalogRecord): string | undefined {
  const parent = crop['parentPlantConceptId'];
  return typeof parent === 'string' ? parent : undefined;
}

/** Hortinis shows active watering guidance whose content review was not rejected. */
export function isWateringFact(kind: string, record: CatalogRecord, review?: CatalogRecord) {
  const status = review?.['status'];
  return (
    kind === 'plant-fact' &&
    record['predicate'] === 'watering_guidance' &&
    record['status'] === 'active' &&
    status !== 'rejected' &&
    status !== 'superseded'
  );
}

/** The IDs a fact refers to directly: evidence references, its review and its context. */
export function factReferenceIds(fact: CatalogRecord): string[] {
  return [
    ...strings(fact['evidenceReferenceIds']),
    ...[fact['reviewId'], fact['contextId']].filter((id) => typeof id === 'string'),
  ];
}

/** The source an evidence reference names, from its qualified key or its plain field. */
export function sourceIdOf(reference: CatalogRecord | undefined): string | undefined {
  const key = object(object(reference?.['sourceRecordKey'])['source'])['sourceId'];
  const id = typeof key === 'string' ? key : reference?.['sourceId'];
  return typeof id === 'string' ? id : undefined;
}

/**
 * The link text of a source: the host of the URL its name holds, without `www.`, or else
 * its real name, or its ID when it has no name. The URL is the one in the name without
 * trailing punctuation, or the source's homepage.
 */
export function sourceLabel(source: CatalogRecord, locator?: string): EvidenceSource {
  const name = typeof source['name'] === 'string' ? source['name'] : source.id;
  const url = /https?:\/\/\S+/.exec(name)?.[0].replace(/[.,;:!?)\]}'"]+$/, '');
  const host = url && hostOf(url);
  const homepage = source['homepage'];
  const label: EvidenceSource = { label: host || name };
  const link = host ? url : typeof homepage === 'string' ? homepage : undefined;
  if (link) {
    label.url = link;
  }
  if (locator) {
    label.locator = locator;
  }
  return label;
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || undefined;
  } catch {
    return undefined;
  }
}

/**
 * A subject's names: a cultivar's denomination in both languages, or a concept's preferred
 * common English and French names, falling back to other common names.
 */
export function subjectNames(
  subject: CatalogRecord,
  entries: SubjectRecords['entries'],
): CatalogNames {
  const denomination = subject['denomination'];
  if (typeof denomination === 'string') {
    return { en: denomination, fr: denomination };
  }
  const preferred: CatalogNames = {};
  const common: CatalogNames = {};
  for (const { kind, record } of entries) {
    const language = String(record['languageTag']).toLowerCase().split('-')[0];
    if (kind !== 'localized-name' || record['kind'] !== 'common') {
      continue;
    }
    if (language === 'en' || language === 'fr') {
      const names = record['preferred'] === true ? preferred : common;
      names[language] ??= String(record['value']);
    }
  }
  return { ...common, ...preferred };
}

/**
 * The evidence items of the subjects, in the order given (variety, crop, broader crop), each
 * subject's facts in ID order. Only the text is copied; nothing is evaluated.
 */
export function wateringEvidence(
  subjects: readonly SubjectRecords[],
  release: string,
): EvidenceItem[] {
  return subjects.flatMap(({ scope, subject, entries, related }) =>
    entries
      .filter(({ kind, record }) =>
        isWateringFact(kind, record, related.get(String(record['reviewId']))),
      )
      .map(({ record }) => record)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((fact) => toItem(scope, subject, entries, related, fact, release)),
  );
}

function toItem(
  scope: EvidenceScope,
  subject: CatalogRecord,
  entries: SubjectRecords['entries'],
  related: ReadonlyMap<string, CatalogRecord>,
  fact: CatalogRecord,
  release: string,
): EvidenceItem {
  const value = object(fact['value']);
  const context = related.get(String(fact['contextId']));
  const item: EvidenceItem = {
    scope,
    subjectId: subject.id,
    subjectNames: subjectNames(subject, entries),
    factId: fact.id,
    steps: array(value['steps']).map((step) => toStep(object(step))),
    context: toContext(context),
    qualifications: [
      ...texts(value['qualifications']),
      ...texts(object(context?.['observation'])['qualifications']),
    ],
    release,
  };
  const applicability = text(value['applicability']);
  if (applicability !== undefined) {
    item.applicability = applicability;
  }
  const setting = text(value['sourceSetting']);
  if (setting !== undefined) {
    item.setting = setting;
  }
  const reference = strings(fact['evidenceReferenceIds'])
    .map((id) => related.get(id))
    .find((record) => record !== undefined);
  const source = related.get(sourceIdOf(reference) ?? '');
  if (source) {
    const locator = reference?.['locator'];
    item.source = sourceLabel(source, typeof locator === 'string' ? locator : undefined);
  }
  const review = related.get(String(fact['reviewId']))?.['status'];
  if (typeof review === 'string') {
    item.reviewStatus = review as ReviewStatus;
  }
  return item;
}

function toStep(step: Readonly<Record<string, unknown>>): GuidanceStep {
  const result: GuidanceStep = {
    role: step['role'] as GuidanceStep['role'],
    guidance: text(step['guidance']) ?? '',
    allOfConditions: texts(step['allOfConditions']),
    anyOfConditions: texts(step['anyOfConditions']),
    amounts: array(step['sourceAmounts']).map(
      (amount) => ({ ...object(amount) }) as unknown as CatalogAmount,
    ),
  };
  const stage = text(step['stage']);
  if (stage !== undefined) {
    result.stage = stage;
  }
  const trigger = text(step['observationTrigger']);
  if (trigger !== undefined) {
    result.observationTrigger = trigger;
  }
  if (step['amountTiming'] !== undefined) {
    result.amountTiming = structuredClone(step['amountTiming']) as CatalogAmountTiming;
  }
  if (typeof step['waterAccounting'] === 'string') {
    result.waterAccounting = step['waterAccounting'] as GuidanceStep['waterAccounting'];
  }
  if (step['interval'] !== undefined) {
    result.interval = { ...object(step['interval']) } as unknown as CatalogInterval;
  }
  return result;
}

function toContext(context: CatalogRecord | undefined): EvidenceContext {
  const result: EvidenceContext = {};
  const known = (field: string) => {
    const value = context?.[field];
    return typeof value === 'string' && value !== 'unknown' ? value : undefined;
  };
  const growingSystem = known('growingSystem');
  if (growingSystem) {
    result.growingSystem = growingSystem as EvidenceContext['growingSystem'];
  }
  const soilOrContainer = known('soilOrContainer');
  if (soilOrContainer) {
    result.soilOrContainer = soilOrContainer as EvidenceContext['soilOrContainer'];
  }
  const productionSetting = known('productionSetting');
  if (productionSetting) {
    result.productionSetting = productionSetting as EvidenceContext['productionSetting'];
  }
  return result;
}

/** Catalog text kept as recorded: a non-empty string, or an English and French pair. */
function text(value: unknown): CatalogText | undefined {
  if (typeof value === 'string') {
    return value;
  }
  const pair = object(value);
  return typeof pair['en'] === 'string' && typeof pair['fr'] === 'string'
    ? { en: pair['en'], fr: pair['fr'] }
    : undefined;
}

function texts(value: unknown): CatalogText[] {
  return array(value)
    .map(text)
    .filter((item) => item !== undefined);
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function strings(value: unknown): string[] {
  return array(value).filter((item) => typeof item === 'string');
}

function object(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}
