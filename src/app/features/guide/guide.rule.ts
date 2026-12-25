import {
  type Guide,
  type GuideCode,
  type GuideCodeKind,
  type GuideDescription,
  type GuideDetail,
  type GuideItem,
  type GuideMonth,
  type GuidePart,
  type GuidePartGroup,
  type GuideQuantity,
  type GuideScopeGroup,
  type GuideSection,
  type GuideSectionId,
  type GuideTiming,
  type GuideTrait,
  type GuideValue,
} from '../guide';
import { type PlantName } from '../planting';
import { cropDescription } from '../planting/crop-description.rule';
import { type CatalogText, type EvidenceScope, type GuidanceStep } from '../suggestion';
import {
  array,
  type CatalogRecord,
  factSource,
  isShownFact,
  object,
  strings,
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
type Projection = (value: Fields) => Pick<GuideItem, 'groups' | 'details' | 'traits'>;

/**
 * The sections in the order shown, each with the fact it reads. `unshown` names facts on the same
 * subject that the guide does not show: with one of them, the section is not called empty.
 */
const sections: readonly {
  id: GuideSectionId;
  predicate: string;
  project: Projection;
  unshown?: readonly string[];
}[] = [
  { id: 'care', predicate: 'care_guidance', project: care, unshown: ['rotation_classification'] },
  { id: 'watering', predicate: 'watering_guidance', project: watering },
  { id: 'feeding', predicate: 'nutrition_guidance', project: feeding },
  { id: 'harvest', predicate: 'harvest_guidance', project: harvest },
  {
    id: 'spacing',
    predicate: 'default_spacing',
    project: spacing,
    unshown: ['establishment_guidance', 'spacing'],
  },
  {
    id: 'site',
    predicate: 'site_guidance',
    project: site,
    unshown: ['sun_requirement', 'soil_ph_range', 'soil_texture', 'drainage_requirement'],
  },
  { id: 'traits', predicate: 'variety_traits', project: traits },
];

/** The facts the growing guide reads. Hortinis evaluates none of them (ADR-0025). */
export const guidePredicates: readonly string[] = [
  'display_description',
  'cultivar_description',
  ...sections.flatMap(({ predicate, unshown = [] }) => [predicate, ...unshown]),
];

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
  const top = description(subjects);
  // A description alone still makes a guide: its closing line says there is no guidance.
  if (!shown.length && !top) {
    return { status: found('crop') ? 'no-guidance' : 'not-in-catalog', release };
  }
  const guide: Guide = {
    status: 'guide',
    release,
    sections: shown,
    // Traits tell varieties apart: a crop without a catalog variety does not miss them.
    empty: sections
      .filter(
        ({ id, unshown = [] }) =>
          !shown.some((section) => section.id === id) &&
          (id !== 'traits' || found('variety')) &&
          !subjects.some((subject) => hasFact(subject, unshown)),
      )
      .map(({ id }) => id),
  };
  if (top) {
    guide.description = top;
  }
  if (!found('crop')) {
    guide.note = 'missing-crop';
  } else if (variety?.source === 'own') {
    guide.note = 'own-variety';
  } else if (variety && !found('variety')) {
    guide.note = 'missing-variety';
  } else if (
    variety &&
    top?.scope !== 'variety' &&
    !shown.some(({ scopes }) => scopes.some(({ scope }) => scope === 'variety'))
  ) {
    guide.note = 'nothing-on-variety';
  }
  return guide;
}

function hasFact({ entries, related }: SubjectRecords, predicates: readonly string[]): boolean {
  return entries.some(({ kind, record }) =>
    isShownFact(kind, record, predicates, related.get(String(record['reviewId']))),
  );
}

/** The variety's own description, or else the crop's; never the broader crop's. */
function description(subjects: readonly SubjectRecords[]): GuideDescription | undefined {
  for (const { scope, subject, entries, related } of subjects) {
    const facts = entries.filter(({ kind }) => kind === 'plant-fact').map(({ record }) => record);
    const found = scope === 'broader-crop' ? undefined : cropDescription(facts, related);
    if (found) {
      return {
        text: inCelsius(found.text),
        scope,
        subjectId: subject.id,
        subjectNames: subjectNames(subject, entries),
        ...factSource(found.fact, related),
      };
    }
  }
  return undefined;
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
        const { groups, details, traits } = project(object(fact['value']));
        const context = toContext(related.get(String(fact['contextId'])));
        return {
          factId: fact.id,
          groups,
          ...(traits ? { traits } : {}),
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
    ...codesDetail('method', 'method', action['methodKind']),
    ...textDetail('material', action['material']),
    ...textDetail('tool', action['tool']),
    ...textDetail('cut', action['cutPosition']),
    ...timingDetails(array(action['allOfTiming'])),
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
    ...codesDetail('about', 'care', value['relatedAction']),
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

/**
 * Feeding: the actions with their amounts as the source gives them. Rates the catalog could not
 * resolve (`unresolvedSourceRates`) are left out.
 */
function feeding(value: Fields) {
  return {
    groups: [
      {
        relationship: String(value['relationship']),
        parts: array(value['actions']).map((action) => feedingAction(object(action))),
      },
    ],
    details: [...applies(value), ...tail(value)],
  };
}

function feedingAction(action: Fields): GuidePart {
  const strength =
    action['action'] === 'supplemental-feed-unnecessary' ? 'unnecessary' : action['strength'];
  const total = object(action['total']);
  const first = object(action['first']);
  const remainder = object(action['remainder']);
  const limit = object(action['limit']);
  const placement = object(action['placement']);
  const nutrition = (label: string, codes: unknown) => codesDetail(label, 'nutrition', codes);
  // What to avoid must not read as a product to use.
  const product = action['action'] === 'avoid-excess-nutrient' ? 'avoid' : 'product';
  return part('feeding', action['action'], action['method'], strength, [
    ...textDetail(product, action['product']),
    ...textDetail(product, action['productOptions']),
    ...nutrition('product', action['material']),
    ...array(action['formulationExamples'])
      .map(object)
      .flatMap(({ sourceGrade, soilTexture }) => nutrition('product', [sourceGrade, soilTexture])),
    ...nutrition('sources', action['preferredSources']),
    ...textDetail('allowed', action['allowedInputs']),
    ...textDetail('not-allowed', action['excludedInputs']),
    ...nutrition('nutrient', action['nutrient'] ?? action['nutrients'] ?? total['nutrient']),
    ...nutrition('level', action['fertilityLevel']),
    ...sourceAmounts('amount', object(action['amount'])),
    ...(action['dose'] === undefined ? [] : nutrition('amount', `dose:${String(action['dose'])}`)),
    ...sourceAmounts('total', total),
    ...amountsDetail(
      'limit',
      action['limit'] === undefined
        ? []
        : [toQuantity(object(limit['quantity']), limit['relation'])],
      limit['period'],
    ),
    ...amountsDetail(
      'first-dose',
      typeof first['fractionOfTotal'] === 'number'
        ? [toQuantity({ amount: first['fractionOfTotal'] * 100, unit: '%' })]
        : [],
      'share',
    ),
    ...timingDetails([first['timing']]),
    ...amountsDetail(
      'then',
      array(remainder['applicationOptions']).map((amount) => toQuantity({ amount, unit: '1' })),
      remainder['method'],
    ),
    ...quantityDetail('interval', remainder['repeatInterval']),
    ...array(action['phases']).map(phase),
    ...textOrCode('why', action['purpose']),
    ...textDetail('where', action['placement']),
    ...nutrition('where', placement['locations']),
    ...amountsDetail(
      'where',
      array(placement['soilBetweenProductAndSeedPiece']).map((depth) => toQuantity(object(depth))),
      'soil-between',
    ),
    ...timingDetails([...array(action['allOfTiming']), action['timing']]),
    ...textOrCode('often', action['frequency']),
    ...quantityDetail('interval', action['interval'], action['intervalLimit']),
    ...nutrition('when', action['when']),
    ...nutrition('when', action['riskCondition']),
    ...conditions(action),
    ...textDetail('adjust', action['adjustFor']),
    ...nutrition('needs', action['prerequisites']),
    ...nutrition('tests', action['tests']),
    ...nutrition('effects', action['effects']),
    ...textDetail('risk', action['risk']),
    ...nutrition('caution', action['cautions']),
    ...codesDetail('soil', 'site', action['soil']),
    ...codesDetail('place', 'site', action['setting']),
  ]);
}

/** The codes the schema has in place of a feeding purpose or frequency. */
const feedingCodes: readonly unknown[] = ['allow-decomposition', 'increase-yield', 'uncommon'];

/** A feeding purpose or frequency: a code, or catalog text, which may be one plain string. */
function textOrCode(label: string, value: unknown): GuideDetail[] {
  return feedingCodes.includes(value)
    ? codesDetail(label, 'nutrition', value)
    : textDetail(label, value);
}

/** An amount in each unit the source prints: "about 7 g · 0.25 oz". */
function sourceAmounts(label: string, amount: Fields): GuideDetail[] {
  const quantities = array(amount['original']).map((original, index) =>
    toQuantity({
      ...object(original),
      ...(index === 0 ? { approximate: amount['approximate'] } : {}),
    }),
  );
  return amountsDetail(label, quantities, amount['per']);
}

function amountsDetail(label: string, quantities: GuideQuantity[], phrase: unknown): GuideDetail[] {
  return quantities.length
    ? [{ label, value: { kind: 'amounts', quantities, phrase: String(phrase) } }]
    : [];
}

function phase(value: unknown): GuideDetail {
  const { formulation, from, through } = object(value);
  const month = (at: unknown): GuideMonth => ({
    month: Number(object(at)['month']),
    part: String(object(at)['part']),
  });
  return {
    label: 'by-season',
    value: {
      kind: 'phase',
      product: { kind: 'nutrition', code: String(formulation) },
      from: month(from),
      through: month(through),
    },
  };
}

/** Spacing: the default for one method, in the row and between rows. */
function spacing(value: Fields) {
  const details = [
    ...quantityDetail('within-row', value['withinRow']),
    ...quantityDetail('between-row', value['betweenRow']),
  ];
  return {
    groups: [
      {
        relationship: 'independent',
        parts: [part('start', value['method'], undefined, undefined, details)],
      },
    ],
    details: [],
  };
}

/** Site: one part per option, each with its role and what makes it up. */
function site(value: Fields) {
  const parts = array(value['options']).map((item) => {
    const option = object(item);
    const prefixed = (field: string, prefix: string) =>
      option[field] === undefined ? [] : [`${prefix}:${String(option[field])}`];
    const codes = (...fields: string[]) => strings(fields.map((field) => option[field]));
    const sun = option['minimumSunHoursPerDay'];
    return part('role', option['role'], option['qualification'], undefined, [
      ...codesDetail('light', 'site', option['light']),
      ...amountsDetail(
        'sun',
        sun === undefined ? [] : [toQuantity({ amount: sun, unit: 'h' }, 'minimum')],
        'day',
      ),
      ...codesDetail('place', 'site', [
        ...codes('setting', 'structureType', 'exposure', 'warmth'),
        ...prefixed('humidity', 'humidity'),
      ]),
      ...codesDetail('soil', 'site', [
        ...codes('texture', 'material', 'soilDescription', 'substrate', 'structure', 'stones'),
        ...codes('depth', 'drainage', 'moisture', 'fertility'),
        ...prefixed('organicMatter', 'organic'),
        ...codes('soilTemperature'),
      ]),
      ...quantityDetail('clay', option['clayContent']),
      ...codesDetail('ph', 'site', option['phClass']),
      ...(option['phRange'] === undefined
        ? []
        : quantityDetail('ph', { ...object(option['phRange']), unit: 'count' })),
      ...codesDetail('choose', 'site', option['selectionCriteria']),
      ...textDetail('applies', option['appliesWhen']),
    ]);
  });
  return { groups: [{ relationship: 'independent', parts }], details: [] };
}

/** Variety traits: label and value rows. */
function traits(value: Fields) {
  return { groups: [], details: [], traits: array(value['traits']).map(object).map(toTrait) };
}

function toTrait(value: Fields): GuideTrait {
  const label = text(value['label']);
  const written = text(value['text']);
  const [rated, scale] = rating(value);
  const result: GuideTrait = {
    name:
      label === undefined
        ? { kind: 'trait', code: String(value['trait']) }
        : { kind: 'label', text: label },
    values: [
      ...(written === undefined
        ? []
        : [{ kind: 'texts', texts: [inCelsius(written)] } satisfies GuideValue]),
      ...quantityDetail('value', value['quantity'], value['qualifier']).map(({ value }) => value),
      ...(rated ? [rated.value] : []),
      ...codesDetail('value', 'stature', value['stature']).map(({ value }) => value),
    ],
  };
  if (typeof value['part'] === 'string') {
    result.part = { kind: 'part', code: value['part'] };
  }
  if (scale) {
    result.scale = scale.value;
  }
  if (typeof value['comparedWith'] === 'string') {
    result.comparedWith = value['comparedWith'];
  }
  return result;
}

/** Harvest and storage: one part, the fact's guidance with its details. */
function harvest(value: Fields) {
  const details: GuideDetail[] = [
    ...codesDetail('part', 'part', value['part']),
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
    ...codesDetail('stage', 'stage', value['stage']),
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

/** A detail with one code or a list of codes; none when there is no code. */
function codesDetail(label: string, kind: GuideCodeKind, value: unknown): GuideDetail[] {
  const codes = strings(Array.isArray(value) ? value : [value]).map((code): GuideCode => ({
    kind,
    code,
  }));
  return codes.length ? [{ label, value: { kind: 'codes', codes } }] : [];
}

/** One detail per timing that must hold, labelled Before, After, Repeat or When. */
function timingDetails(values: readonly unknown[]): GuideDetail[] {
  return values
    .filter((value) => value !== undefined)
    .map((value) => {
      const timing = toTiming(object(value));
      return { label: timingLabel(timing.kind), value: { kind: 'timing', timings: [timing] } };
    });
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
        ...(typeof score === 'number' && String(score) !== name ? { score } : {}),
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
  const upTo = qualifier === 'maximum' || qualifier === 'up-to';
  const atLeast = qualifier === 'minimum' || qualifier === 'at-least';
  const minimum = upTo ? undefined : (amount ?? number('minimum'));
  const maximum = atLeast ? undefined : (amount ?? number('maximum'));
  const unit = value['unit'] === '1' ? 'count' : String(value['unit']);
  const result: GuideQuantity = { unit: fahrenheit ? 'Cel' : unit };
  if (minimum !== undefined) {
    result.minimum = minimum;
  }
  if (maximum !== undefined) {
    result.maximum = maximum;
  }
  const plain: readonly unknown[] = [
    'minimum',
    'maximum',
    'exact',
    'upper-limit',
    'up-to',
    'at-least',
  ];
  if (typeof qualifier === 'string' && !plain.includes(qualifier)) {
    result.qualifier = qualifier;
  } else if (value['approximate'] === true) {
    result.qualifier = 'approximate';
  }
  return result;
}
