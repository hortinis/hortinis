import { type AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale } from '../../utils/day-text.rule';
import {
  type GuideCode,
  type GuideCodeKind,
  type GuideDetail,
  type GuideQuantity,
  type GuideTiming,
} from '../guide';
import {
  amountText,
  contextText,
  joinedText,
  type Shown,
  shownText,
} from '../suggestion/catalog-text';
import {
  careActionKeys,
  labelKeys,
  methodKeys,
  observationKeys,
  operationKeys,
  partKeys,
  qualifierKeys,
  stageKeys,
  startKeys,
  unitKeys,
  wateringRoleKeys,
} from './guide-labels';

const codeKeys: Record<GuideCodeKind, Readonly<Record<string, MessageKey>>> = {
  care: careActionKeys,
  observation: observationKeys,
  method: methodKeys,
  watering: wateringRoleKeys,
  operation: operationKeys,
  stage: stageKeys,
  part: partKeys,
};

/** The value of a detail: its text, what follows it, and whether it is in French only. */
export interface DetailText extends Shown {
  after?: string;
  french?: boolean;
}

/** The label of a code, or the code as recorded when Hortinis has no label for it. */
export function codeText({ kind, code }: GuideCode, language: AppLanguage): string {
  const key = codeKeys[kind][code];
  return key ? language.text(key) : code;
}

/** "On:", or "Sowing to harvest:" for a time counted from an event. */
export function detailLabel({ label, start }: GuideDetail, language: AppLanguage): string {
  if (start !== undefined && (label === 'time-to-harvest' || label === 'time-to-maturity')) {
    const harvest = label === 'time-to-harvest';
    if (start === 'unknown') {
      return language.text(harvest ? 'guideLabelToHarvestUnknown' : 'guideLabelToMaturityUnknown');
    }
    const key = startKeys[start];
    return language.text(harvest ? 'guideToHarvest' : 'guideToMaturity', {
      start: key ? language.text(key) : start,
    });
  }
  const key = labelKeys[label];
  return key ? language.text(key) : `${label}:`;
}

export function detailText(detail: GuideDetail, language: AppLanguage): DetailText {
  const { value } = detail;
  switch (value.kind) {
    case 'texts':
      return joinedText(value.texts, language, value.path ? ' › ' : ' · ');
    case 'code':
      return { text: codeText(value.code, language) };
    case 'quantity': {
      const text = withStart(detail, quantityText(value.quantity, language), language);
      return {
        text: value.condition ? `${text} · ${shownText(value.condition, language).text}` : text,
      };
    }
    case 'timing':
      return timingsText(value.timings, language);
    case 'rating': {
      const shown = shownText(value.text, language);
      const french = value.french && language.language() === 'en';
      return {
        ...shown,
        ...(french ? { language: 'fr', french } : {}),
        ...(value.score === undefined ? {} : { after: `(${language.number(value.score)})` }),
      };
    }
    case 'watering-amount':
      return amountText(value.step, language) ?? { text: '' };
    case 'context':
      return { text: contextText(value.context, language) };
  }
}

/** "2 weeks, counted from harvest", for a time whose label does not name its start. */
function withStart({ label, start }: GuideDetail, time: string, language: AppLanguage): string {
  if (start === undefined || label === 'time-to-harvest' || label === 'time-to-maturity') {
    return time;
  }
  if (start === 'unknown') {
    return language.text('guideStartNotStated', { v: time });
  }
  const key = startKeys[start];
  const event = key ? language.text(key) : start;
  return language.text('guideCountedFrom', {
    v: time,
    start: event.charAt(0).toLowerCase() + event.slice(1),
  });
}

/** One timing as "flowering (6 weeks)", or alternatives, each saying Before or After. */
function timingsText(timings: readonly GuideTiming[], language: AppLanguage): Shown {
  const one = (timing: GuideTiming): string => {
    const months = timing.months.map((month) =>
      new Intl.DateTimeFormat(dateLocale(language.language()), {
        month: 'long',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(2000, month - 1, 1))),
    );
    const text = [...timing.texts.map((item) => shownText(item, language).text), months.join(', ')]
      .filter(Boolean)
      .join(' · ');
    const interval = timing.interval ? quantityText(timing.interval, language) : '';
    return text && interval ? `${text} (${interval})` : text || interval;
  };
  if (timings.length === 1) {
    return { text: timings.map(one).join('') };
  }
  const event: Record<string, MessageKey> = {
    before: 'guideLabelBefore',
    after: 'guideLabelAfter',
    'elapsed-from': 'guideLabelAfter',
  };
  return {
    text: timings
      .map((timing) => {
        const key = event[timing.kind];
        return key ? `${language.text(key)} ${one(timing)}` : one(timing);
      })
      .join(' · '),
  };
}

/** Qualifiers that say by themselves which limit a single figure is. */
const limitQualifiers: readonly string[] = ['as-little-as', 'target-or-smaller'];

/** "about 2–3 weeks", "6 months at most (estimate)", "10 cm at least", "−1 to 0 °C" or "3" for a count. */
function quantityText(quantity: GuideQuantity, language: AppLanguage): string {
  const { minimum, maximum, unit, qualifier } = quantity;
  const number = (value: number) => language.number(value).replace('-', '−');
  const range = minimum !== undefined && maximum !== undefined && minimum !== maximum;
  const largest = maximum ?? minimum ?? 0;
  const figure = range
    ? minimum < 0
      ? language.text('rangeTo', { minimum: number(minimum), maximum: number(maximum) })
      : `${number(minimum)}–${number(maximum)}`
    : number(largest);
  const qualifierKey = qualifier === undefined ? undefined : qualifierKeys[qualifier];
  let text: string;
  if (
    unit === 'Cel' &&
    qualifier === undefined &&
    !(minimum !== undefined && maximum !== undefined)
  ) {
    const key = maximum === undefined ? 'temperatureAtLeast' : 'temperatureUpTo';
    return language.text(key, { value: figure });
  } else if (unit === 'Cel') {
    text = language.text('temperatureValue', { value: figure });
  } else if (unit === '%') {
    text = language.text('guidePercent', { v: figure });
  } else if (unit === 'count') {
    text = figure;
  } else {
    const keys = unitKeys[unit];
    text = keys
      ? language.text(language.plural(largest, keys[0], keys[1]), { v: figure })
      : `${figure} ${unit}`;
  }
  const limit = minimum === undefined || maximum === undefined;
  if (limit && !(qualifier !== undefined && limitQualifiers.includes(qualifier))) {
    text = language.text(minimum === undefined ? 'guideAtMost' : 'guideAtLeast', { v: text });
  }
  if (qualifierKey) {
    return language.text(qualifierKey, { v: text });
  }
  return qualifier === undefined ? text : `${text} (${qualifier})`;
}
