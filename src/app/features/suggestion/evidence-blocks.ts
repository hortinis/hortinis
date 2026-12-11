import { Component, computed, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage, type Language } from '../../localization/app-language';
import { dateLocale, dayText, nearDay } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type MessageKey } from '../../localization/messages.en';
import { type PlantingTargetDetails } from '../activity';
import { displayName, plantNameText } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import {
  type CatalogAmount,
  type CatalogDuration,
  type CatalogEvidence,
  type CatalogTemperature,
  type CatalogText,
  type EvidenceContext,
  type EvidenceItem,
  type GuidanceStep,
  type Observation,
  type SowingRecord,
  type SowingTiming,
} from '../suggestion';

/** Catalog text in the app language, or as recorded with its language when known. */
interface Shown {
  text: string;
  language?: Language;
}

/** One limit of a guidance step or fact: a label and its value, shown as recorded. */
interface Limit {
  label: MessageKey;
  value: Shown;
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

/** How each `days_to_first_harvest` anchor reads; `unknown` has no start. */
const startKeys: Record<string, MessageKey> = {
  after_sowing: 'startSowing',
  after_emergence: 'startEmergence',
  after_transplant: 'startTransplant',
  after_planting: 'startPlanting',
};

/** How a qualified amount reads; a stated amount reads as it is. */
const qualifierKeys: Partial<Record<CatalogAmount['qualifier'], MessageKey>> = {
  approximate: 'amountAbout',
  'up-to': 'amountUpTo',
  average: 'amountAverage',
  'as-printed-inconsistent': 'amountInconsistent',
};

/**
 * The explanation of a suggestion, its three kinds of evidence kept apart: the gardener's
 * observation, variety guidance and crop guidance. Catalog text is shown as recorded with its
 * stage, setting, qualifications, source, review status and release; nothing is evaluated.
 */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-evidence-blocks',
  styleUrl: './evidence-blocks.scss',
  templateUrl: './evidence-blocks.html',
})
export class EvidenceBlocks {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  /** The soil check a watering suggestion rests on. */
  readonly observation = input<Observation>();
  readonly target = input.required<PlantingTargetDetails>();
  /** A sowing check's record: its "Your record" block, when shown. */
  readonly record = input<SowingRecord>();
  /** The catalog time a sowing check's due date comes from, and that date. */
  readonly timing = input<SowingTiming>();
  readonly dueOn = input<LocalDate>();
  /** The Dry checks counted in the suggestion and the first one's date. */
  readonly dryChecks = input(1);
  readonly firstObservedOn = input<LocalDate>();
  /** The catalog side, or `undefined` while it is read. */
  readonly catalog = input<CatalogEvidence>();
  /** The catalog could not be read; the observation still stands. */
  readonly failed = input(false);

  protected readonly items = computed(() => {
    const catalog = this.catalog();
    return catalog?.status === 'evidence' ? catalog.items : [];
  });

  /** "No Touchon guidance." when crop guidance exists but the catalog variety has none. */
  protected readonly missingVariety = computed(() => {
    const variety = this.target().variety;
    const items = this.items();
    if (variety?.source !== 'catalog' || !items.length) {
      return undefined;
    }
    return items.some(({ scope }) => scope === 'variety')
      ? undefined
      : plantNameText(variety, this.language.language()).text;
  });

  /** Why there is no catalog guidance, when there is none. */
  protected readonly noGuidance = computed(() => {
    const catalog = this.catalog();
    const crop = plantNameText(this.target().crop, this.language.language()).text;
    switch (catalog?.status) {
      case 'no-catalog':
        return this.language.text('noCatalogGuidance');
      case 'own-crop':
        return this.language.text('ownCropGuidance', { crop });
      case 'no-guidance':
        return this.language.text('noWateringGuidance', { crop });
      default:
        return undefined;
    }
  });

  /**
   * "Sown 10 June" with "Carrot · Touchon", or "Came up 13 May" with "Sown 8 May · Radish":
   * the gardener's record a sowing check is counted from.
   */
  protected readonly recordText = computed(() => {
    const record = this.record();
    if (!record) {
      return undefined;
    }
    const planting = plantingText(this.target(), this.language.language());
    const started = this.language.text(record.start === 'sown' ? 'sownOn' : 'plantedOn', {
      date: this.day(record.date),
    });
    return this.timing()?.from === 'came-up' && record.cameUpOn
      ? {
          title: this.language.text('cameUpOn', { date: this.day(record.cameUpOn) }),
          meta: `${started} · ${planting}`,
        }
      : { title: started, meta: planting };
  });

  /** "Today, 16 June · Carrot · Touchon". */
  protected readonly observationMeta = computed(() => {
    const observation = this.observation();
    if (!observation) {
      return '';
    }
    const date = observation.date;
    const today = this.today();
    const day = dayText(date, dateLocale(this.language.language()), today);
    const near = nearDay(date, today);
    const when = near ? this.language.text(`${near}Date`, { date: day }) : day;
    return `${when} · ${plantingText(this.target(), this.language.language())}`;
  });

  /** "Latest of 2 dry checks since 13 June", or `''` for a single check. */
  protected readonly latestOf = computed(() => {
    const first = this.firstObservedOn();
    const count = this.dryChecks();
    if (count < 2 || !first) {
      return '';
    }
    const date = dayText(first, dateLocale(this.language.language()), this.today());
    return this.language.text('latestOfDry', { count: this.language.number(count), date });
  });

  /**
   * The limits a step's guidance holds under: its conditions, its trigger, its amount or
   * frequency, and its stage. Hortinis shows them and evaluates none.
   */
  protected stepLimits(step: GuidanceStep): Limit[] {
    const limits: Limit[] = [];
    const joined = (texts: CatalogText[]): Shown => {
      const shown = texts.map((text) => this.shown(text));
      const language = shown.every(({ language }) => language === shown[0]?.language)
        ? shown[0]?.language
        : undefined;
      return { text: shown.map(({ text }) => text).join(' · '), ...(language ? { language } : {}) };
    };
    if (step.allOfConditions.length) {
      limits.push({ label: 'whenLabel', value: joined(step.allOfConditions) });
    }
    if (step.anyOfConditions.length) {
      limits.push({ label: 'whenAnyLabel', value: joined(step.anyOfConditions) });
    }
    if (step.observationTrigger) {
      limits.push({ label: 'triggerLabel', value: this.shown(step.observationTrigger) });
    }
    const amount = this.amountText(step);
    if (amount) {
      limits.push({ label: step.amounts.length ? 'amountLabel' : 'howOftenLabel', value: amount });
    }
    if (step.stage) {
      limits.push({ label: 'stageLabel', value: this.shown(step.stage) });
    }
    return limits;
  }

  /** "Outdoors · In the ground · Commercial field", or `''` when the context is unknown. */
  protected contextText(context: EvidenceContext): string {
    return [context.growingSystem, context.soilOrContainer, context.productionSetting]
      .flatMap((value) => {
        const key = value && contextLabels[value];
        return key ? [this.language.text(key)] : [];
      })
      .join(' · ');
  }

  /**
   * "about 1 in · 25 mm per week (irrigation only)": the step's amounts in each unit the
   * source gives, with their timing, interval and water accounting, as written.
   */
  private amountText(step: GuidanceStep): Shown | undefined {
    const [first] = step.amounts;
    const parts: string[] = [];
    let language: Language | undefined;
    if (first) {
      // Each amount reads with its own qualifier and dimension: "about 25 mm · 2 L per plant".
      let text = step.amounts
        .map((amount) => this.amount(amount))
        .filter(Boolean)
        .join(' · ');
      const timing = step.amountTiming;
      if (timing?.kind === 'per-application') {
        const event = this.shown(timing.event);
        language = event.language;
        text = `${text} — ${event.text}`;
      } else if (timing) {
        const key = timing.kind === 'period-total' ? 'amountOverPeriod' : 'amountPerPeriod';
        text = this.language.text(key, { amount: text, period: this.period(timing.period) });
      }
      parts.push(text);
    }
    const interval = step.interval;
    if (interval) {
      parts.push(
        interval.kind === 'every'
          ? this.every(interval)
          : this.language.text('timesPerPeriod', {
              count: this.range(interval),
              period: this.language.text(interval.unit === 'd' ? 'periodDay' : 'periodWeek'),
            }),
      );
    }
    if (first && step.waterAccounting === 'irrigation-only') {
      parts.push(this.language.text('irrigationOnly'));
    } else if (first && step.waterAccounting === 'includes-rainfall') {
      parts.push(this.language.text('rainIncluded'));
    }
    return parts.length ? { text: parts.join(' '), ...(language ? { language } : {}) } : undefined;
  }

  /** "about 25 mm", "2 L per plant", or `''` when the source gives no figure. */
  private amount(amount: CatalogAmount): string {
    const value = this.range(amount);
    if (!value) {
      return '';
    }
    const key = unitKeys[amount.unit];
    let text = `${value} ${key ? this.language.text(key) : amount.unit}`;
    const qualifier = qualifierKeys[amount.qualifier];
    if (qualifier) {
      text = this.language.text(qualifier, { amount: text });
    }
    if (amount.dimension !== 'depth-over-area') {
      const per = amount.dimension === 'volume-per-plant' ? 'amountPerPlant' : 'amountPerContainer';
      text = this.language.text(per, { amount: text });
    }
    return text;
  }

  /** "25", "10–14", or `''` when the source gives no figure. */
  private range({
    value,
    minimum,
    maximum,
  }: {
    value?: number;
    minimum?: number;
    maximum?: number;
  }) {
    const number = (figure: number) => this.language.number(figure);
    if (value !== undefined) {
      return number(value);
    }
    if (minimum !== undefined && maximum !== undefined) {
      return `${number(minimum)}–${number(maximum)}`;
    }
    const one = minimum ?? maximum;
    return one === undefined ? '' : number(one);
  }

  /** "week", "2 weeks", "10–14 days". */
  private period(duration: CatalogDuration): string {
    const days = duration.unit === 'd';
    if (duration.value === 1) {
      return this.language.text(days ? 'periodDay' : 'periodWeek');
    }
    return this.language.text(days ? 'periodDays' : 'periodWeeks', { count: this.range(duration) });
  }

  /** "every week", "every 10–14 days". */
  private every(duration: CatalogDuration): string {
    const days = duration.unit === 'd';
    if (duration.value === 1) {
      return this.language.text(days ? 'everyDay' : 'everyWeek');
    }
    return this.language.text(days ? 'everyDays' : 'everyWeeks', { count: this.range(duration) });
  }

  /**
   * The value a sowing fact gives, as the app writes it: "Germination: 4 days at 26 °C" or
   * "First harvest 65 to 90 days after planting out."; `''` for harvest guidance, whose own
   * text is quoted instead.
   */
  protected valueText(item: EvidenceItem): string {
    const germination = item.germination;
    if (item.predicate === 'germination_profile' && germination) {
      const count = this.rangeText(germination);
      const time = count ? this.timeText('d', count) : '';
      const temperature = this.temperature(germination.temperature);
      if (!time) {
        return temperature ? this.language.text('germinationTime', { time: temperature }) : '';
      }
      return temperature
        ? this.language.text('germinationAt', { time, temperature })
        : this.language.text('germinationTime', { time });
    }
    const [time] = item.harvestTimes ?? [];
    if (item.predicate === 'days_to_first_harvest' && time) {
      const amount = this.timeText(time.unit, this.rangeText(time));
      const start = startKeys[time.start];
      return start
        ? this.language.text('firstHarvestAfter', {
            time: amount,
            start: this.language.text(start),
          })
        : this.language.text('firstHarvestTime', { time: amount });
    }
    return '';
  }

  /** The conditions a harvest fact or its times hold under, shown and never evaluated. */
  protected conditions(item: EvidenceItem): Shown[] {
    return [
      ...(item.conditions ?? []),
      ...(item.harvestTimes ?? []).flatMap(({ condition }) => (condition ? [condition] : [])),
    ].map((text) => this.shown(text));
  }

  /** "Due 14 June: sown 10 June + 4 days." on the item the due date comes from. */
  protected dueLine(item: EvidenceItem): string {
    const timing = this.timing();
    const dueOn = this.dueOn();
    if (!timing || !dueOn || timing.factId !== item.factId) {
      return '';
    }
    const when = this.language.text(dueOn > this.today() ? 'fromDate' : 'dueOnDate', {
      date: this.day(dueOn),
    });
    const key = {
      sown: 'countedFromSowing',
      planted: 'countedFromPlanting',
      'came-up': 'countedFromCameUp',
    } as const;
    return this.language.text(key[timing.from], {
      when,
      start: this.day(timing.startOn),
      time: this.timeText(timing.unit, this.language.number(timing.amount)),
    });
  }

  /** "4 days", "6 weeks", or the amount with its unit code for hours and months. */
  private timeText(unit: string, count: string): string {
    if (unit === 'd') {
      return this.language.text('periodDays', { count });
    }
    return unit === 'wk' ? this.language.text('periodWeeks', { count }) : `${count} ${unit}`;
  }

  /** "26 °C", "18 to 24 °C", "10 °C or more" or "up to 30 °C"; `''` without a temperature. */
  private temperature(temperature: CatalogTemperature | undefined): string {
    if (!temperature) {
      return '';
    }
    const number = (value: number) => this.language.number(value);
    const { optimum, minimum, maximum } = temperature;
    if (optimum !== undefined) {
      return this.language.text('temperatureValue', { value: number(optimum) });
    }
    if (minimum !== undefined && maximum !== undefined) {
      return this.language.text('temperatureValue', {
        value: this.language.text('rangeTo', {
          minimum: number(minimum),
          maximum: number(maximum),
        }),
      });
    }
    if (minimum !== undefined) {
      return this.language.text('temperatureAtLeast', { value: number(minimum) });
    }
    return maximum === undefined
      ? ''
      : this.language.text('temperatureUpTo', { value: number(maximum) });
  }

  /** "120 to 150", "4", or `''` when the source gives no figure. */
  private rangeText({ minimum, maximum }: { minimum?: number; maximum?: number }): string {
    const number = (value: number) => this.language.number(value);
    if (minimum !== undefined && maximum !== undefined && minimum !== maximum) {
      return this.language.text('rangeTo', { minimum: number(minimum), maximum: number(maximum) });
    }
    const one = minimum ?? maximum;
    return one === undefined ? '' : number(one);
  }

  private day(date: LocalDate): string {
    return dayText(date, dateLocale(this.language.language()), this.today());
  }

  protected shown(text: CatalogText): Shown {
    if (typeof text === 'string') {
      return { text };
    }
    const language = this.language.language();
    return { text: text[language], language };
  }

  protected subjectName(item: EvidenceItem): Shown {
    return displayName(item.subjectNames, this.language.language()) ?? { text: item.subjectId };
  }

  /** The text in typographic quotes of the app language. */
  protected quoted(text: string): string {
    return this.language.language() === 'fr' ? `« ${text} »` : `“${text}”`;
  }
}
