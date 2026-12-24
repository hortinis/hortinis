import {
  type CatalogRecord,
  object,
  sourceIdOf,
  sourceLabel,
  strings,
  subjectNames,
  type SubjectRecords,
  text,
  texts,
} from '../suggestion/catalog-evidence.rule';
import {
  type CatalogWindowItem,
  type EvidenceContext,
  type MonthDay,
  type ReviewStatus,
  type WindowAction,
  type WindowCondition,
  type WindowTiming,
} from '../suggestion';
import { type ProjectWindow } from '../crop-project';
import { type LocalDate } from '../../utils/local-date.rule';

/*
 * The catalog's sowing and planting windows, shown as written (ADR-0025). Hortinis never
 * evaluates a window, compares it with the garden or filters it by region. Only when the gardener
 * asks to use a window's dates does it work out the next time the window comes round.
 */

/** The actions of a sowing or planting window. Harvest windows are not shown. */
export const windowActions: readonly WindowAction[] = [
  'sow_indoors_or_undercover',
  'establish_outdoors',
  'direct_sow',
  'transplant',
  'start_indoors',
  'plant',
];

const growingSystems: readonly string[] = [
  'outdoor',
  'unheated_shelter',
  'heated_greenhouse',
  'indoor',
  'indoor_or_undercover',
];

function monthDay(value: unknown): MonthDay | undefined {
  const { month, day } = object(value);
  return Number.isInteger(month) && Number.isInteger(day)
    ? { month: month as number, day: day as number }
    : undefined;
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** A condition as written, or `undefined` when Hortinis cannot show it in full. */
function condition(value: unknown): WindowCondition | undefined {
  const item = object(value);
  const guidance = text(item['guidance']);
  if (item['type'] === 'qualitative' || item['type'] === 'frost-risk-passed') {
    return guidance === undefined
      ? undefined
      : { kind: 'observation', guidance, transplantOnly: item['appliesTo'] === 'transplant' };
  }
  const celsius = number(object(item['temperature'])['value']);
  if (item['type'] === 'air-temperature-threshold') {
    return celsius === undefined ? undefined : { kind: 'air-temperature', reliablyAbove: celsius };
  }
  if (item['type'] !== 'soil-temperature-threshold') {
    return undefined;
  }
  if (item['operator'] === 'between') {
    const range = object(item['temperatureRange']);
    const atLeast = number(range['minimum']);
    const atMost = number(range['maximum']);
    return atLeast === undefined || atMost === undefined
      ? undefined
      : { kind: 'soil-temperature', atLeast, atMost };
  }
  if (celsius === undefined) {
    return undefined;
  }
  if (item['operator'] === 'at-least') {
    return { kind: 'soil-temperature', atLeast: celsius };
  }
  return item['operator'] === 'at-most' ? { kind: 'soil-temperature', atMost: celsius } : undefined;
}

/**
 * The timing Hortinis shows: calendar days, or a conditional season with every condition
 * shown in full. A conditional season applies to its exact subject only, so it is not shown
 * for a broader crop. Windows relative to a frost date and lone temperature thresholds are
 * left out: they need the garden's dates or measurements. A window Hortinis cannot show as
 * written is left out whole.
 */
function timingOf(rule: CatalogRecord, broader: boolean): WindowTiming | undefined {
  const timing = object(rule['timing']);
  if (timing['type'] === 'calendar-date-window') {
    const start = monthDay(timing['start']);
    const end = monthDay(timing['end']);
    return start && end ? { kind: 'dates', start, end } : undefined;
  }
  if (timing['type'] !== 'conditional-season' || broader) {
    return undefined;
  }
  const written = Array.isArray(timing['allOf']) ? timing['allOf'] : [];
  const conditions = written.map(condition);
  if (!written.length || conditions.some((item) => item === undefined)) {
    return undefined;
  }
  const result: WindowTiming = {
    kind: 'conditions',
    season: String(timing['season']),
    conditions: conditions as WindowCondition[],
  };
  const limitations = text(timing['limitations']);
  if (limitations !== undefined) {
    result.limitations = limitations;
  }
  return result;
}

/** A day of the year in `year`; 29 February is the 28th in a common year. */
function dayIn(year: number, { month, day }: MonthDay): LocalDate {
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
  const shown = month === 2 && day === 29 && !leap ? 28 : day;
  const two = (value: number) => String(value).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${two(month)}-${two(shown)}` as LocalDate;
}

/**
 * The next time a day-and-month window comes round: the earliest one that has not ended
 * `today`, so one that is open now counts. A window whose end is written before its start runs
 * over the year end.
 */
export function nextOccurrence(
  { start, end }: { start: MonthDay; end: MonthDay },
  today: LocalDate,
): ProjectWindow {
  const overYearEnd = end.month * 100 + end.day < start.month * 100 + start.day ? 1 : 0;
  let year = Number(today.slice(0, 4)) - 1;
  while (dayIn(year + overYearEnd, end) < today) {
    year += 1;
  }
  return { start: dayIn(year, start), end: dayIn(year + overYearEnd, end) };
}

/** Hortinis shows an active sowing or planting rule whose content review was not rejected. */
export function isShownRule(kind: string, record: CatalogRecord, review?: CatalogRecord): boolean {
  const status = review?.['status'];
  return (
    kind === 'cultivation-rule' &&
    windowActions.includes(record['action'] as WindowAction) &&
    record['status'] === 'active' &&
    status !== 'rejected' &&
    status !== 'superseded'
  );
}

/** The IDs a rule refers to: evidence references, its review and its cultivation context. */
export function ruleReferenceIds(rule: CatalogRecord): string[] {
  return [
    ...strings(rule['evidenceReferenceIds']),
    ...[rule['reviewId'], rule['contextId']].filter((id) => typeof id === 'string'),
  ];
}

/** The geographic contexts a cultivation context names. */
export function geographicContextIds(context: CatalogRecord | undefined): string[] {
  return strings(object(context?.['geographicScope'])['geographicContextIds']);
}

/** Calendar windows first, by start day; conditional seasons after; then by rule ID. */
function order(a: CatalogWindowItem, b: CatalogWindowItem): number {
  const key = ({ timing }: CatalogWindowItem) =>
    timing.kind === 'dates' ? timing.start.month * 100 + timing.start.day : 10_000;
  return key(a) - key(b) || a.ruleId.localeCompare(b.ruleId);
}

/**
 * The catalog windows of the subjects, in the order given (variety, crop, broader crop). A
 * window that another shown window supersedes (`supersedesRuleIds`) is left out; a rule that
 * is not shown supersedes nothing.
 */
export function catalogWindows(
  subjects: readonly SubjectRecords[],
  release: string,
): CatalogWindowItem[] {
  const shown = subjects.map((subject) =>
    subject.entries
      .filter(({ kind, record }) =>
        isShownRule(kind, record, subject.related.get(String(record['reviewId']))),
      )
      .flatMap(({ record }) => {
        const item = toItem(subject, record, release);
        return item ? [{ rule: record, item }] : [];
      }),
  );
  const superseded = new Set(
    shown.flat().flatMap(({ rule }) => strings(rule['supersedesRuleIds'])),
  );
  return shown.flatMap((items) =>
    items
      .filter(({ rule }) => !superseded.has(rule.id))
      .map(({ item }) => item)
      .sort(order),
  );
}

function toItem(
  { scope, subject, entries, related }: SubjectRecords,
  rule: CatalogRecord,
  release: string,
): CatalogWindowItem | undefined {
  const timing = timingOf(rule, scope === 'broader-crop');
  if (!timing) {
    return undefined;
  }
  const context = related.get(String(rule['contextId']));
  const item: CatalogWindowItem = {
    ruleId: rule.id,
    action: rule['action'] as WindowAction,
    timing,
    regions: geographicContextIds(context)
      .map((id) => text(related.get(id)?.['name']))
      .filter((name) => name !== undefined),
    qualifications: texts(object(context?.['observation'])['qualifications']),
    scope,
    subjectId: subject.id,
    subjectNames: subjectNames(subject, entries),
    release,
  };
  const growingSystem = context?.['growingSystem'];
  if (typeof growingSystem === 'string' && growingSystems.includes(growingSystem)) {
    item.growingSystem = growingSystem as EvidenceContext['growingSystem'];
  }
  const reference = strings(rule['evidenceReferenceIds'])
    .map((id) => related.get(id))
    .find((record) => record !== undefined);
  const source = related.get(sourceIdOf(reference) ?? '');
  if (source) {
    const locator = reference?.['locator'];
    item.source = sourceLabel(source, typeof locator === 'string' ? locator : undefined);
  }
  const review = related.get(String(rule['reviewId']))?.['status'];
  if (typeof review === 'string') {
    item.reviewStatus = review as ReviewStatus;
  }
  return item;
}
