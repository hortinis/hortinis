export type ReviewLocale = 'en' | 'fr';

type Fields = Record<string, unknown>;

const intlUnits: Record<string, string> = {
  '[degF]': 'fahrenheit',
  Cel: 'celsius',
  cm: 'centimeter',
  in: 'inch',
  ft: 'foot',
  '%': 'percent',
  min: 'minute',
  h: 'hour',
  d: 'day',
  wk: 'week',
  mo: 'month',
  kg: 'kilogram',
  lb: 'pound',
};

const unitSymbols: Record<string, string> = { 'kg/m2': 'kg/m²', m2: 'm²' };

const comparisons: Record<string, string> = {
  'at-least': '≥',
  'at-most': '≤',
  above: '>',
  below: '<',
  'more-than': '>',
  'less-than': '<',
};

// Shown without their key: they name what a step or observation is.
const bareKeys = new Set([
  'action',
  'material',
  'setting',
  'layout',
  'stage',
  'part',
  'operation',
  'harvestedPart',
  'massBasis',
  'areaBasis',
]);

// Ad-hoc review values carry their unit in the key, as in `ratingF` or `moundHeightCm`.
const keyUnits: [RegExp, string][] = [
  [/^(.*[a-z])F$/, 'fahrenheit'],
  [/^(.*[a-z])C$/, 'celsius'],
  [/^(.*[a-z])Cm$/, 'centimeter'],
  [/^(.*[a-z])(?:In|Inches)$|^()inches$/, 'inch'],
  [/^(.*[a-z])Hours$|^()hours$/, 'hour'],
  [/^(.*[a-z])Days$|^()days$/, 'day'],
  [/^(.*[a-z])Weeks$|^()weeks$/, 'week'],
  [/^(.*[a-z])Months$|^()months$/, 'month'],
  [/^(.*[a-z])Years$|^()years$/, 'year'],
  [/^(.*[a-z])Percent$/, 'percent'],
];

const keyOrder = ['dimensions', 'action', 'role', 'quantity', 'amount', 'minimum', 'maximum'];

const hiddenKeys = new Set([
  'evaluation',
  'sourceSetting',
  'applicabilityPath',
  'seriesRelationship',
]);

/** Readable lines for a review claim value, with units and localized guidance text. */
export function reviewValueLines(value: unknown, locale: ReviewLocale): string[] {
  const fields = asFields(value);
  if (!fields) {
    return [describe(value, locale)];
  }
  const { series, observations } = fields;
  if (Array.isArray(series)) {
    return series.flatMap((item: unknown, index) => {
      const steps = asFields(item)?.['steps'];
      const prefix = series.length > 1 ? `${index + 1}. ` : '';
      return Array.isArray(steps)
        ? steps.map((step: unknown) => prefix + describe(step, locale))
        : [];
    });
  }
  if (Array.isArray(observations)) {
    return observations.map((item: unknown) => describe(item, locale));
  }
  return [describe(fields, locale)];
}

/** Text fields that describe where a value applies rather than the value itself. */
export function reviewValueContext(value: unknown): { setting?: string; path: string[] } {
  const fields = asFields(value);
  const setting = fields?.['sourceSetting'];
  const path = fields?.['applicabilityPath'];
  return {
    setting: typeof setting === 'string' ? setting : undefined,
    path: Array.isArray(path) ? path.filter((item) => typeof item === 'string') : [],
  };
}

export function describe(value: unknown, locale: ReviewLocale, key = ''): string {
  if (value === null || value === undefined) {
    return '—';
  }
  if (typeof value === 'number') {
    return new Intl.NumberFormat(locale).format(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (key === 'months') {
      return value.map((month) => monthName(month, locale)).join(', ');
    }
    return value
      .map((item: unknown) => describe(item, locale))
      .join(key === 'dimensions' ? ' × ' : ', ');
  }
  const fields = value as Fields;
  if (isLocalized(fields)) {
    return fields[locale];
  }
  if (isQuantity(fields)) {
    return quantity(fields, locale, key === 'quantity' ? undefined : fields['comparison']);
  }
  if (fields['kind'] === 'calendar-months' && Array.isArray(fields['months'])) {
    return describe(fields['months'], locale, 'months');
  }
  if (
    (fields['kind'] === 'after' || fields['kind'] === 'before') &&
    typeof fields['anchor'] === 'string'
  ) {
    // Timing relative to an event: "8–10 weeks before field transplanting".
    return [
      fields['interval'] ? describe(fields['interval'], locale) : '',
      fields['kind'],
      fields['anchor'],
    ]
      .filter(Boolean)
      .join(' ');
  }
  return measure(fields, locale);
}

function measure(fields: Fields, locale: ReviewLocale): string {
  const entries = Object.entries(fields).filter(([key]) => !hiddenKeys.has(key));
  const rank = (key: string) => {
    const index = keyOrder.indexOf(key);
    return key === 'guidance' ? 100 : index < 0 ? 50 : index;
  };
  entries.sort(([a], [b]) => rank(a) - rank(b));
  const parts: string[] = [];
  let lead = '';
  for (const [key, item] of entries) {
    if (key === 'comparison' && 'quantity' in fields) {
      continue;
    }
    if (key === 'role' && typeof item === 'string') {
      lead = item === 'action' ? '' : item;
      continue;
    }
    if (key === 'quantity') {
      const cmp = comparisons[String(fields['comparison'])];
      lead = [lead, cmp, describe(item, locale, key)].filter(Boolean).join(' ');
      continue;
    }
    if (lead) {
      parts.push(lead);
      lead = '';
    }
    const keyed = keyedQuantity(key, item, locale);
    if (keyed) {
      parts.push(keyed);
      continue;
    }
    const text = describe(item, locale, key);
    parts.push(
      bareKeys.has(key) || key === 'dimensions' || key === 'guidance'
        ? text
        : `${key}: ${text.includes(' · ') ? `(${text})` : text}`,
    );
  }
  if (lead) {
    parts.push(lead);
  }
  return parts.join(' · ');
}

function keyedQuantity(key: string, value: unknown, locale: ReviewLocale): string | undefined {
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || !values.every((item) => number(item) !== undefined)) {
    return undefined;
  }
  for (const [pattern, unit] of keyUnits) {
    const match = pattern.exec(key);
    if (match) {
      const format = unitFormat(locale, unit);
      const text = values.map((item) => format.format(item as number)).join(', ');
      const label = match[1] ?? match[2];
      return label ? `${label}: ${text}` : text;
    }
  }
  return undefined;
}

function quantity(fields: Fields, locale: ReviewLocale, comparison: unknown): string {
  const { unit, approximate, kind } = fields;
  const amount = number(fields['amount']);
  const minimum = number(fields['minimum']) ?? number(fields['min']);
  const maximum = number(fields['maximum']) ?? number(fields['max']);
  const intlUnit = typeof unit === 'string' ? intlUnits[unit] : undefined;
  const format = unitFormat(locale, intlUnit);
  let text =
    amount === undefined && minimum !== undefined && maximum !== undefined && minimum !== maximum
      ? `${new Intl.NumberFormat(locale).format(minimum)}–${format.format(maximum)}`
      : format.format(amount ?? minimum ?? maximum ?? 0);
  if (!intlUnit && typeof unit === 'string') {
    text += ` ${unitSymbols[unit] ?? unit}`;
  }
  const extras = Object.entries(fields)
    .filter(
      ([key]) =>
        ![
          'amount',
          'minimum',
          'maximum',
          'min',
          'max',
          'unit',
          'approximate',
          'comparison',
          'kind',
          'operator',
        ].includes(key),
    )
    .map(([key, item]) =>
      bareKeys.has(key) ? describe(item, locale) : `${key}: ${describe(item, locale)}`,
    );
  return [
    [
      typeof kind === 'string' ? kind : '',
      comparisons[String(comparison ?? fields['operator'])] ??
        (amount === undefined && minimum === undefined ? '≤' : '') +
          (amount === undefined && maximum === undefined ? '≥' : ''),
      approximate === true ? '≈' : '',
      text,
    ]
      .filter(Boolean)
      .join(' '),
    ...extras,
  ].join(' · ');
}

function unitFormat(locale: ReviewLocale, unit: string | undefined): Intl.NumberFormat {
  if (!unit) {
    return new Intl.NumberFormat(locale);
  }
  const long = ['minute', 'hour', 'day', 'week', 'month', 'year'].includes(unit);
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    unitDisplay: long ? 'long' : 'short',
  });
}

function isQuantity(fields: Fields): boolean {
  return (
    typeof fields['unit'] === 'string' &&
    ['amount', 'minimum', 'maximum', 'min', 'max'].some((key) => number(fields[key]) !== undefined)
  );
}

function isLocalized(fields: Fields): fields is { en: string; fr: string } {
  return (
    Object.keys(fields).length === 2 &&
    typeof fields['en'] === 'string' &&
    typeof fields['fr'] === 'string'
  );
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function monthName(month: unknown, locale: ReviewLocale): string {
  return typeof month === 'number' && Number.isInteger(month) && month >= 1 && month <= 12
    ? new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
        Date.UTC(2000, month - 1, 1),
      )
    : String(month);
}

function asFields(value: unknown): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : undefined;
}
