import {
  type Guide,
  type GuideCodeKind,
  type GuideDetail,
  type GuideItem,
  type GuidePart,
  type GuidePartGroup,
  type GuideQuantity,
  type GuideScopeGroup,
  type GuideSection,
  type GuideSectionId,
  type GuideTiming,
  type GuideValue,
} from '../guide';
import { type PlantName } from '../planting';
import { type CatalogText, type EvidenceScope, type GuidanceStep } from '../suggestion';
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
  toStep,
} from '../suggestion/catalog-evidence.rule';
import { celsius, inCelsius } from './celsius.rule';

type Fields = Readonly<Record<string, unknown>>;

/** What a fact's value gives an item: its parts and the details of the whole fact. */
type Projection = (value: Fields) => Pick<GuideItem, 'groups' | 'details'>;

/** The sections in the order shown, each with the fact it reads. */
const sections: readonly { id: GuideSectionId; predicate: string; project: Projection }[] = [
  { id: 'care', predicate: 'care_guidance', project: care },
  { id: 'watering', predicate: 'watering_guidance', project: watering },
  { id: 'harvest', predicate: 'harvest_guidance', project: harvest },
];

/** The facts the growing guide shows. Hortinis evaluates none of them (ADR-0025). */
export const guidePredicates: readonly string[] = sections.map(({ predicate }) => predicate);

/** Harvest and storage follows the order of the work; an unknown operation comes last. */
const operationOrder: readonly string[] = [
  'harvest-timing',
  'harvest-check',
  'harvest',
  'ripening',
  'surface-drying',
  'curing',
  'fresh-storage',
  'storage-rating',
  'overwintering',
  'maturity-class',
  'quality-observation',
];

/**
 * The growing guide of a catalog crop and an optional variety, from the records of the subjects
 * found in the snapshot (variety, crop, broader crop). Every eligible fact is shown as recorded,
 * apart from °F, which becomes °C.
 */
export function growingGuide(
  subjects: readonly SubjectRecords[],
  variety: PlantName | undefined,
  release: string,
): Guide {
  const found = (wanted: EvidenceScope) => subjects.some(({ scope }) => scope === wanted);
  const all = sections.map(({ id, predicate, project }): GuideSection => ({
    id,
    scopes: subjects.flatMap((subject) => {
      const group = scopeGroup(subject, predicate, project);
      return group.items.length ? [group] : [];
    }),
  }));
  const shown = all.filter(({ scopes }) => scopes.length);
  if (!shown.length) {
    return { status: found('crop') ? 'no-guidance' : 'not-in-catalog', release };
  }
  const guide: Guide = {
    status: 'guide',
    release,
    sections: shown,
    empty: all.filter(({ scopes }) => !scopes.length).map(({ id }) => id),
  };
  if (!found('crop')) {
    guide.note = 'missing-crop';
  } else if (variety?.source === 'own') {
    guide.note = 'own-variety';
  } else if (variety && !found('variety')) {
    guide.note = 'missing-variety';
  } else if (
    variety &&
    !shown.some(({ scopes }) => scopes.some(({ scope }) => scope === 'variety'))
  ) {
    guide.note = 'nothing-on-variety';
  }
  return guide;
}

function scopeGroup(
  { scope, subject, entries, related }: SubjectRecords,
  predicate: string,
  project: Projection,
): GuideScopeGroup {
  const order = (fact: CatalogRecord) => {
    const index = operationOrder.indexOf(String(object(fact['value'])['operation']));
    return index < 0 ? operationOrder.length : index;
  };
  return {
    scope,
    subjectId: subject.id,
    subjectNames: subjectNames(subject, entries),
    items: entries
      .filter(({ kind, record }) =>
        isShownFact(kind, record, [predicate], related.get(String(record['reviewId']))),
      )
      .map(({ record }) => record)
      .sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id))
      .map((fact) => {
        const { groups, details } = project(object(fact['value']));
        const context = toContext(related.get(String(fact['contextId'])));
        return {
          factId: fact.id,
          groups,
          details: Object.keys(context).length
            ? [...details, { label: 'context', value: { kind: 'context', context } }]
            : details,
          ...factSource(fact, related),
        };
      }),
  };
}

/** Care: actions in their groups, then observations. A fact has either or both. */
function care(value: Fields) {
  const groups: GuidePartGroup[] = array(value['groups'])
    .map(object)
    .map((group) => ({
      relationship: String(group['relationship']),
      parts: array(group['actions']).map((action) => careAction(object(action))),
    }));
  const observations = array(value['observations']).map(object).map(observation);
  if (observations.length) {
    groups.push({ relationship: 'independent', parts: observations });
  }
  return { groups, details: [...applies(value), ...tail(value)] };
}

function careAction(action: Fields): GuidePart {
  const anyTimings = array(action['anyOfTiming']).map((timing) => toTiming(object(timing)));
  return part('care', action['action'], action['method'], action['strength'], [
    ...textDetail('what', action['target']),
    ...textDetail('why', action['purpose']),
    ...codeDetail('method', 'method', action['methodKind']),
    ...textDetail('material', action['material']),
    ...textDetail('tool', action['tool']),
    ...textDetail('cut', action['cutPosition']),
    ...array(action['allOfTiming']).map((item): GuideDetail => {
      const timing = toTiming(object(item));
      return { label: timingLabel(timing.kind), value: { kind: 'timing', timings: [timing] } };
    }),
    ...(anyTimings.length
      ? [{ label: 'when-any', value: { kind: 'timing', timings: anyTimings } } as const]
      : []),
    ...textDetail('often', action['frequency']),
    ...quantityDetail('lasts', action['duration']),
    ...textDetail('where', action['placement']),
    ...dimensions(action),
    ...conditions(action),
    ...rating(action),
  ]);
}

function observation(value: Fields): GuidePart {
  return part('observation', value['kind'], value['text'], undefined, [
    ...textDetail('what', value['target']),
    ...codeDetail('about', 'care', value['relatedAction']),
    ...conditions(value),
  ]);
}

/** Watering: one part per step, read as the checks read it. */
function watering(value: Fields) {
  const parts = array(value['steps']).map((item) => {
    const step = toStep(object(item));
    return part('watering', step.role, step.guidance, undefined, [
      ...amountDetail(step),
      ...textDetail('stage', step.stage),
      ...conditions(object(step)),
      ...textDetail('trigger', step.observationTrigger),
    ]);
  });
  return {
    groups: [{ relationship: 'independent', parts }],
    details: [...applies(value), ...tail(value)],
  };
}

function amountDetail(step: GuidanceStep): GuideDetail[] {
  if (!step.amounts.length && !step.interval) {
    return [];
  }
  return [
    {
      label: step.amounts.length ? 'amount' : 'often',
      value: {
        kind: 'watering-amount',
        step:
          step.amountTiming?.kind === 'per-application'
            ? {
                ...step,
                amountTiming: {
                  ...step.amountTiming,
                  event: inCelsius(step.amountTiming.event),
                },
              }
            : step,
      },
    },
  ];
}

/** Harvest and storage: one part, the fact's guidance with its details. */
function harvest(value: Fields) {
  const details: GuideDetail[] = [
    ...codeDetail('part', 'part', value['part']),
    ...applies(value),
    ...rating(value),
    ...array(value['timing']).map((timing) => harvestTime(object(timing))),
    ...quantityDetail('temperature', value['temperature'], value['temperatureQualifier']),
    ...quantityDetail('humidity', value['relativeHumidity']),
    ...quantityDetail('diameter', value['diameter'], value['diameterQualifier']),
    ...dimensions(value),
    ...quantityDetail('spacing', value['spacing']),
    ...quantityDetail('sheets', value['minimumSheetSpacing'], 'minimum'),
    ...conditions(value),
    ...textDetail('first', value['preparation']),
    ...textDetail('signs', value['cues']),
    ...textDetail('why', value['purpose']),
    ...codeDetail('stage', 'stage', value['stage']),
  ];
  return {
    groups: [
      {
        relationship: 'independent',
        parts: [part('operation', value['operation'], value['guidance'], undefined, details)],
      },
    ],
    details: tail(value),
  };
}

/** The times whose start says something: the others always start alike or not at all. */
const startedTimes: readonly string[] = [
  'time-to-harvest',
  'time-to-maturity',
  'best-quality-window',
  'postharvest-treatment',
];

function harvestTime(timing: Fields): GuideDetail {
  const role = String(timing['role']);
  const value: GuideValue = {
    kind: 'quantity',
    quantity: toQuantity(object(timing['duration']), timing['qualifier']),
  };
  const condition = text(timing['condition']);
  if (condition !== undefined) {
    value.condition = inCelsius(condition);
  }
  return startedTimes.includes(role)
    ? { label: role, start: String(timing['start']), value }
    : { label: role, value };
}

function part(
  kind: GuideCodeKind,
  code: unknown,
  written: unknown,
  strength: unknown,
  details: GuideDetail[],
): GuidePart {
  const result: GuidePart = { title: { kind, code: String(code) }, details };
  const guidance = text(written);
  if (guidance !== undefined) {
    result.text = inCelsius(guidance);
  }
  if (typeof strength === 'string') {
    result.strength = strength;
  }
  return result;
}

/** A detail with one text or a list of texts; none when there is no text. */
function textDetail(label: string, value: unknown): GuideDetail[] {
  const one = text(value);
  const list = (one === undefined ? texts(value) : [one]).map(inCelsius);
  return list.length ? [{ label, value: { kind: 'texts', texts: list } }] : [];
}

function codeDetail(label: string, kind: GuideCodeKind, code: unknown): GuideDetail[] {
  return typeof code === 'string' ? [{ label, value: { kind: 'code', code: { kind, code } } }] : [];
}

function quantityDetail(label: string, value: unknown, qualifier?: unknown): GuideDetail[] {
  return value === undefined
    ? []
    : [{ label, value: { kind: 'quantity', quantity: toQuantity(object(value), qualifier) } }];
}

function dimensions(value: Fields): GuideDetail[] {
  return array(value['dimensions'])
    .map(object)
    .map(({ measure, value: amount, unit, relation }) => ({
      label: String(measure),
      value: { kind: 'quantity', quantity: toQuantity({ amount, unit }, relation) },
    }));
}

function conditions(value: Fields): GuideDetail[] {
  return [
    ...textDetail('conditions', value['allOfConditions']),
    ...textDetail('when-any', value['anyOfConditions']),
  ];
}

/** Whom the guidance applies to: its path, which starts with its applicability when both exist. */
function applies(value: Fields): GuideDetail[] {
  const path = texts(value['applicabilityPath']);
  const own = text(value['applicability']);
  const repeated = path.some((step) => JSON.stringify(step) === JSON.stringify(own));
  const all: CatalogText[] = own === undefined || repeated ? path : [own, ...path];
  return all.length
    ? [{ label: 'applies', value: { kind: 'texts', texts: all.map(inCelsius), path: true } }]
    : [];
}

function tail(value: Fields): GuideDetail[] {
  return [
    ...textDetail('setting', value['sourceSetting']),
    ...texts(value['qualifications']).flatMap((qualification) =>
      textDetail('qualification', qualification),
    ),
  ];
}

function rating(value: Fields): GuideDetail[] {
  const { label, scheme, score } = object(value['rating']);
  const name = text(label);
  if (name === undefined) {
    return [];
  }
  const scale = text(scheme);
  const french = frenchOnly(name, scale);
  const details: GuideDetail[] = [
    {
      label: 'rating',
      value: {
        kind: 'rating',
        text: inCelsius(name),
        ...(typeof score === 'number' ? { score } : {}),
        french: french.label,
      },
    },
  ];
  if (scale !== undefined) {
    details.push({
      label: 'scale',
      value: { kind: 'rating', text: inCelsius(scale), french: french.scheme },
    });
  }
  return details;
}

/**
 * Temporary, until the catalog translates its SEMAE ratings: whether a rating's label or scale
 * is recorded in French only, so the English guide marks it "FR".
 */
export function frenchOnly(
  label: CatalogText,
  scheme: CatalogText | undefined,
): { label: boolean; scheme: boolean } {
  const scale = typeof scheme === 'string' ? scheme : (scheme?.en ?? '');
  const oneLanguage = typeof label === 'string' || label.en === label.fr;
  return {
    label: scale.startsWith('SEMAE') && oneLanguage,
    scheme: scale === 'SEMAE aptitude à la conservation',
  };
}

function toTiming(timing: Fields): GuideTiming {
  const result: GuideTiming = {
    kind: String(timing['kind']),
    texts: [text(timing['anchor']), text(timing['cue'])]
      .filter((item) => item !== undefined)
      .map(inCelsius),
    months: array(timing['months']).filter((month) => typeof month === 'number'),
  };
  if (timing['interval'] !== undefined) {
    result.interval = toQuantity(object(timing['interval']));
  }
  return result;
}

function timingLabel(kind: string): string {
  switch (kind) {
    case 'before':
      return 'before';
    case 'after':
    case 'elapsed-from':
      return 'after';
    case 'succession':
      return 'repeat';
    default:
      return 'when';
  }
}

/**
 * A quantity from a single amount or a range. `minimum` and `maximum` as a qualifier make the
 * amount one limit; an `upper-limit` says no more than its maximum does.
 */
function toQuantity(value: Fields, qualifier?: unknown): GuideQuantity {
  const fahrenheit = value['unit'] === '[degF]' || value['unit'] === 'degF';
  const number = (field: string) => {
    const figure = value[field];
    return typeof figure === 'number' ? (fahrenheit ? celsius(figure) : figure) : undefined;
  };
  const amount = number('amount') ?? number('value');
  const minimum = qualifier === 'maximum' ? undefined : (amount ?? number('minimum'));
  const maximum = qualifier === 'minimum' ? undefined : (amount ?? number('maximum'));
  const result: GuideQuantity = { unit: fahrenheit ? 'Cel' : String(value['unit']) };
  if (minimum !== undefined) {
    result.minimum = minimum;
  }
  if (maximum !== undefined) {
    result.maximum = maximum;
  }
  const plain: readonly unknown[] = ['minimum', 'maximum', 'exact', 'upper-limit'];
  if (typeof qualifier === 'string' && !plain.includes(qualifier)) {
    result.qualifier = qualifier;
  }
  return result;
}
