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

/*
 * The catalog's sowing and planting windows, shown as written (ADR-0025). Hortinis never
 * evaluates a window, compares it with the garden or filters it by region.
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

function monthDay(value: unknown): MonthDay {
  const { month, day } = object(value);
  return { month: Number(month), day: Number(day) };
}

function condition(value: unknown): WindowCondition | undefined {
  const item = object(value);
  const guidance = text(item['guidance']);
  if ((item['type'] === 'qualitative' || item['type'] === 'frost-risk-passed') && guidance) {
    return { kind: 'observation', guidance, transplantOnly: item['appliesTo'] === 'transplant' };
  }
  const celsius = object(item['temperature'])['value'];
  if (item['type'] === 'air-temperature-threshold' && typeof celsius === 'number') {
    return { kind: 'air-temperature', reliablyAbove: celsius };
  }
  if (item['type'] === 'soil-temperature-threshold') {
    const range = object(item['temperatureRange']);
    const result: WindowCondition = { kind: 'soil-temperature' };
    if (item['operator'] === 'between') {
      result.atLeast = Number(range['minimum']);
      result.atMost = Number(range['maximum']);
    } else if (typeof celsius === 'number') {
      result[item['operator'] === 'at-most' ? 'atMost' : 'atLeast'] = celsius;
    }
    return result;
  }
  return undefined;
}

/**
 * The timing Hortinis shows: calendar days, or a conditional season. A conditional season
 * applies to its exact subject only, so it is not shown for a broader crop. Windows relative
 * to a frost date and lone temperature thresholds are left out: they need the garden's dates
 * or measurements.
 */
function timingOf(rule: CatalogRecord, broader: boolean): WindowTiming | undefined {
  const timing = object(rule['timing']);
  if (timing['type'] === 'calendar-date-window') {
    return { kind: 'dates', start: monthDay(timing['start']), end: monthDay(timing['end']) };
  }
  if (timing['type'] === 'conditional-season' && !broader) {
    const result: WindowTiming = {
      kind: 'conditions',
      season: String(timing['season']),
      conditions: (Array.isArray(timing['allOf']) ? timing['allOf'] : [])
        .map(condition)
        .filter((item) => item !== undefined),
    };
    const limitations = text(timing['limitations']);
    if (limitations !== undefined) {
      result.limitations = limitations;
    }
    return result;
  }
  return undefined;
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
 * rule that another shown rule supersedes (`supersedesRuleIds`) is left out.
 */
export function catalogWindows(
  subjects: readonly SubjectRecords[],
  release: string,
): CatalogWindowItem[] {
  const shown = subjects.map((subject) => ({
    subject,
    rules: subject.entries
      .filter(({ kind, record }) =>
        isShownRule(kind, record, subject.related.get(String(record['reviewId']))),
      )
      .map(({ record }) => record),
  }));
  const superseded = new Set(
    shown.flatMap(({ rules }) => rules.flatMap((rule) => strings(rule['supersedesRuleIds']))),
  );
  return shown.flatMap(({ subject, rules }) =>
    rules
      .filter((rule) => !superseded.has(rule.id))
      .flatMap((rule) => {
        const item = toItem(subject, rule, release);
        return item ? [item] : [];
      })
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
