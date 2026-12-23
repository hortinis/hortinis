import { type AppLanguage, type Language } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import {
  type CatalogAmount,
  type CatalogDuration,
  type CatalogText,
  type EvidenceContext,
  type GuidanceStep,
} from '../suggestion';

/** Catalog text in the app language, or as recorded with its language when known. */
export interface Shown {
  text: string;
  language?: Language;
}

/** The label of each known cultivation context value. */
const contextLabels: Record<string, MessageKey> = {
  outdoor: 'contextOutdoor',
  unheated_shelter: 'contextUnheatedShelter',
  heated_greenhouse: 'contextHeatedGreenhouse',
  indoor: 'contextIndoor',
  indoor_or_undercover: 'contextIndoorOrUndercover',
  in_ground: 'contextInGround',
  container: 'contextContainer',
  raised_bed: 'contextRaisedBed',
  'home-garden': 'contextHomeGarden',
  'commercial-field': 'contextCommercialField',
};

/** How each unit code of the catalog reads; an unknown code is shown as recorded. */
const unitKeys: Record<string, MessageKey> = {
  mm: 'unitMm',
  cm: 'unitCm',
  '[in_i]': 'unitInch',
  L: 'unitLitre',
  mL: 'unitMillilitre',
};

/** How a qualified amount reads; a stated amount reads as it is. */
const qualifierKeys: Partial<Record<CatalogAmount['qualifier'], MessageKey>> = {
  approximate: 'amountAbout',
  'up-to': 'amountUpTo',
  average: 'amountAverage',
  'as-printed-inconsistent': 'amountInconsistent',
};

export function shownText(text: CatalogText, language: AppLanguage): Shown {
  if (typeof text === 'string') {
    return { text };
  }
  const current = language.language();
  return { text: text[current], language: current };
}

/** Texts on one line, with their language when they share it. */
export function joinedText(
  texts: readonly CatalogText[],
  language: AppLanguage,
  separator = ' · ',
): Shown {
  const shown = texts.map((text) => shownText(text, language));
  const common = shown[0]?.language;
  return {
    text: shown.map(({ text }) => text).join(separator),
    ...(common && shown.every((item) => item.language === common) ? { language: common } : {}),
  };
}

/** "Outdoors · In the ground · Commercial field", or `''` when the context is unknown. */
export function contextText(context: EvidenceContext, language: AppLanguage): string {
  return [context.growingSystem, context.soilOrContainer, context.productionSetting]
    .flatMap((value) => {
      const key = value && contextLabels[value];
      return key ? [language.text(key)] : [];
    })
    .join(' · ');
}

/**
 * "about 1 in · 25 mm per week (irrigation only)": a watering step's amounts in each unit the
 * source gives, with their timing, interval and water accounting, as written.
 */
export function amountText(step: GuidanceStep, language: AppLanguage): Shown | undefined {
  const [first] = step.amounts;
  const parts: string[] = [];
  let textLanguage: Language | undefined;
  if (first) {
    // Each amount reads with its own qualifier and dimension: "about 25 mm · 2 L per plant".
    let text = step.amounts
      .map((amount) => oneAmount(amount, language))
      .filter(Boolean)
      .join(' · ');
    const timing = step.amountTiming;
    if (timing?.kind === 'per-application') {
      const event = shownText(timing.event, language);
      textLanguage = event.language;
      text = `${text} — ${event.text}`;
    } else if (timing) {
      const key = timing.kind === 'period-total' ? 'amountOverPeriod' : 'amountPerPeriod';
      text = language.text(key, { amount: text, period: period(timing.period, language) });
    }
    parts.push(text);
  }
  const interval = step.interval;
  if (interval) {
    parts.push(
      interval.kind === 'every'
        ? every(interval, language)
        : language.text('timesPerPeriod', {
            count: range(interval, language),
            period: language.text(interval.unit === 'd' ? 'periodDay' : 'periodWeek'),
          }),
    );
  }
  if (first && step.waterAccounting === 'irrigation-only') {
    parts.push(language.text('irrigationOnly'));
  } else if (first && step.waterAccounting === 'includes-rainfall') {
    parts.push(language.text('rainIncluded'));
  }
  return parts.length
    ? { text: parts.join(' '), ...(textLanguage ? { language: textLanguage } : {}) }
    : undefined;
}

/** "about 25 mm", "2 L per plant", or `''` when the source gives no figure. */
function oneAmount(amount: CatalogAmount, language: AppLanguage): string {
  const value = range(amount, language);
  if (!value) {
    return '';
  }
  const key = unitKeys[amount.unit];
  let text = `${value} ${key ? language.text(key) : amount.unit}`;
  const qualifier = qualifierKeys[amount.qualifier];
  if (qualifier) {
    text = language.text(qualifier, { amount: text });
  }
  if (amount.dimension !== 'depth-over-area') {
    const per = amount.dimension === 'volume-per-plant' ? 'amountPerPlant' : 'amountPerContainer';
    text = language.text(per, { amount: text });
  }
  return text;
}

/** "25", "10–14", or `''` when the source gives no figure. */
function range(
  { value, minimum, maximum }: { value?: number; minimum?: number; maximum?: number },
  language: AppLanguage,
): string {
  if (value !== undefined) {
    return language.number(value);
  }
  if (minimum !== undefined && maximum !== undefined) {
    return `${language.number(minimum)}–${language.number(maximum)}`;
  }
  const one = minimum ?? maximum;
  return one === undefined ? '' : language.number(one);
}

/** "week", "2 weeks", "10–14 days". */
function period(duration: CatalogDuration, language: AppLanguage): string {
  const days = duration.unit === 'd';
  if (duration.value === 1) {
    return language.text(days ? 'periodDay' : 'periodWeek');
  }
  return language.text(days ? 'periodDays' : 'periodWeeks', { count: range(duration, language) });
}

/** "every week", "every 10–14 days". */
function every(duration: CatalogDuration, language: AppLanguage): string {
  const days = duration.unit === 'd';
  if (duration.value === 1) {
    return language.text(days ? 'everyDay' : 'everyWeek');
  }
  return language.text(days ? 'everyDays' : 'everyWeeks', { count: range(duration, language) });
}
