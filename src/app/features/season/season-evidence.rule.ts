import {
  type CatalogSpacing,
  type CatalogYield,
  type DefaultSpacing,
  type SpacingDistance,
} from '../crop-project';
import { geographicContextIds } from '../plan/catalog-windows.rule';
import {
  array,
  type CatalogRecord,
  factSource,
  isShownFact,
  object,
  type SubjectRecords,
  subjectNames,
  text,
  texts,
  toContext,
} from '../suggestion/catalog-evidence.rule';

type Fields = Readonly<Record<string, unknown>>;

/** The facts season estimates calculate with (ADR-0025). */
export const seasonPredicates: readonly string[] = [
  'establishment_guidance',
  'default_spacing',
  'yield',
];

const centimetresPer: Readonly<Record<string, number>> = { cm: 1, m: 100, in: 2.54, ft: 30.48 };

/**
 * Every spacing of the subjects, in the order given (variety, crop, broader crop): the steps
 * with a distance both within and between rows, whatever their setting. A step with only one
 * distance is left out, since Hortinis does not assume a layout.
 */
export function catalogSpacings(
  subjects: readonly SubjectRecords[],
  release: string,
): CatalogSpacing[] {
  return subjects.flatMap((subject) =>
    shownFacts(subject, 'establishment_guidance').flatMap((fact) => {
      const value = object(fact['value']);
      return array(value['series']).flatMap((series, seriesIndex) =>
        array(object(series)['steps']).flatMap((item, stepIndex) => {
          const step = object(item);
          const withinRow = distance(step, 'within-row');
          const betweenRows = distance(step, 'between-row');
          if (!withinRow || !betweenRows) {
            return [];
          }
          const spacing: CatalogSpacing = {
            ...origin(subject, fact, release),
            id: `${fact.id}/${seriesIndex}/${stepIndex}`,
            withinRow,
            betweenRows,
            action: String(step['action']),
            material: String(step['material']),
            applicability: texts(value['applicabilityPath']),
            conditions: texts(step['allOfConditions']),
            qualifications: [...texts(value['qualifications']), ...texts(step['notes'])],
          };
          if (typeof step['layout'] === 'string') {
            spacing.layout = step['layout'];
          }
          if (typeof step['setting'] === 'string') {
            spacing.setting = step['setting'];
          }
          const guidance = text(step['guidance']);
          if (guidance !== undefined) {
            spacing.guidance = guidance;
          }
          const sourceSetting = text(value['sourceSetting']);
          if (sourceSetting !== undefined) {
            spacing.sourceSetting = sourceSetting;
          }
          return [spacing];
        }),
      );
    }),
  );
}

/** Every default spacing of the subjects, in the order given: one per method at each level. */
export function defaultSpacings(
  subjects: readonly SubjectRecords[],
  release: string,
): DefaultSpacing[] {
  return subjects.flatMap((subject) =>
    shownFacts(subject, 'default_spacing').flatMap((fact) => {
      const { method, withinRow, betweenRow } = object(fact['value']);
      const inRow = positiveRange(object(withinRow));
      const between = positiveRange(object(betweenRow));
      return (method === 'sown' || method === 'planted') && inRow && between
        ? [{ ...origin(subject, fact, release), method, withinRow: inRow, betweenRows: between }]
        : [];
    }),
  );
}

/**
 * Every yield in kg per m² planted of the subjects, in the order given (variety, crop, broader
 * crop), with its context notes, which say how the crop was grown.
 */
export function catalogYields(
  subjects: readonly SubjectRecords[],
  release: string,
): CatalogYield[] {
  return subjects.flatMap((subject) =>
    shownFacts(subject, 'yield').flatMap((fact) => {
      const value = object(fact['value']);
      const range = positiveRange(value);
      if (!range || value['unit'] !== 'kg/m2' || value['areaBasis'] !== 'planted-area') {
        return [];
      }
      const context = subject.related.get(String(fact['contextId']));
      const notes = texts(object(context?.['observation'])['qualifications']);
      const item: CatalogYield = {
        ...origin(subject, fact, release),
        ...range,
        massBasis:
          value['massBasis'] === 'total-fresh-before-grading'
            ? 'total-fresh-before-grading'
            : 'not-stated',
        places: geographicContextIds(context)
          .map((id) => text(subject.related.get(id)?.['name']))
          .filter((name) => name !== undefined),
        notes,
        usable: !notes.some((note) => isSoillessNote(typeof note === 'string' ? note : note.en)),
      };
      const harvestedPart = text(value['harvestedPart']);
      if (harvestedPart !== undefined) {
        item.harvestedPart = harvestedPart;
      }
      if (typeof value['timeBasis'] === 'string') {
        item.timeBasis = value['timeBasis'];
      }
      return [item];
    }),
  );
}

/**
 * Whether a context note says the crop grew in a growth chamber, in hydroponics or without
 * soil. Only the English "Growing system:" note counts: the catalog has no structured value
 * for it yet, and a structured field should replace this text rule (ADR-0025).
 */
export function isSoillessNote(note: string): boolean {
  return (
    /^growing system:/i.test(note) &&
    (/growth chamber|hydropon|rockwool|soilless/i.test(note) || /\bLED\b/.test(note))
  );
}

function shownFacts({ entries, related }: SubjectRecords, predicate: string): CatalogRecord[] {
  return entries
    .filter(({ kind, record }) =>
      isShownFact(kind, record, [predicate], related.get(String(record['reviewId']))),
    )
    .map(({ record }) => record)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function origin(
  { scope, subject, entries, related }: SubjectRecords,
  fact: CatalogRecord,
  release: string,
) {
  return {
    factId: fact.id,
    context: toContext(related.get(String(fact['contextId']))),
    scope,
    subjectId: subject.id,
    subjectNames: subjectNames(subject, entries),
    ...factSource(fact, related),
    release,
  };
}

/** A step's distance in cm; `undefined` without one or in a unit that is not a length. */
function distance(step: Fields, role: string): SpacingDistance | undefined {
  const dimension = array(step['dimensions'])
    .map(object)
    .find((item) => item['role'] === role);
  const quantity = object(dimension?.['quantity']);
  const range = positiveRange(quantity);
  const scale = centimetresPer[String(quantity['unit'])];
  if (!range || scale === undefined) {
    return undefined;
  }
  const result: SpacingDistance = {
    minimum: range.minimum * scale,
    maximum: range.maximum * scale,
  };
  if (quantity['approximate'] === true) {
    result.approximate = true;
  }
  const reference = text(dimension?.['reference']);
  if (reference !== undefined) {
    result.reference = reference;
  }
  return result;
}

/** An amount or a range above 0: an estimate divides by it. */
function positiveRange(value: Fields) {
  const minimum = value['amount'] ?? value['minimum'];
  const maximum = value['amount'] ?? value['maximum'];
  return typeof minimum === 'number' && typeof maximum === 'number' && minimum > 0 && maximum > 0
    ? { minimum, maximum }
    : undefined;
}
