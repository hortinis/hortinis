import { Component, computed, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage, type Language } from '../../localization/app-language';
import { dateLocale, dayText, nearDay } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type PlantingTargetDetails } from '../activity';
import { displayName, plantNameText } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import {
  type CatalogEvidence,
  type CatalogText,
  type EvidenceItem,
  type Observation,
} from '../suggestion';

/** Catalog text in the app language, or as recorded with its language when known. */
interface Shown {
  text: string;
  language?: Language;
}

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

  readonly observation = input.required<Observation>();
  readonly target = input.required<PlantingTargetDetails>();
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

  /** "Today, 16 June · Carrot · Touchon". */
  protected readonly observationMeta = computed(() => {
    const date = this.observation().date;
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
