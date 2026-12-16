import { Component, computed, inject, input, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage, type Language } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale } from '../../utils/day-text.rule';
import { displayName } from '../planting/crop-search.rule';
import {
  type CatalogText,
  type CatalogWindowItem,
  type CatalogWindows as Windows,
  type EvidenceContext,
  type MonthDay,
  type WindowAction,
  type WindowCondition,
} from '../suggestion';

interface Shown {
  text: string;
  language?: Language;
}

const actionKeys: Record<WindowAction, MessageKey> = {
  sow_indoors_or_undercover: 'actionSowIndoors',
  establish_outdoors: 'actionEstablish',
  direct_sow: 'actionDirectSow',
  transplant: 'actionTransplant',
  start_indoors: 'actionStartIndoors',
  plant: 'actionPlant',
};

const systemKeys: Record<NonNullable<EvidenceContext['growingSystem']>, MessageKey> = {
  outdoor: 'contextOutdoor',
  unheated_shelter: 'contextUnheatedShelter',
  heated_greenhouse: 'contextHeatedGreenhouse',
  indoor: 'contextIndoor',
  indoor_or_undercover: 'contextIndoorOrUndercover',
};

let nextId = 0;

/**
 * The catalog's sowing and planting windows for a crop, each shown as written with its regions,
 * growing system, scope, source, review status and release (ADR-0025), or why there are none.
 * Hortinis evaluates none of them. `collapsible` starts it closed behind its heading.
 */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-catalog-windows',
  styleUrl: './catalog-windows.scss',
  templateUrl: './catalog-windows.html',
})
export class CatalogWindows {
  protected readonly language = inject(AppLanguage);

  /** `undefined` while they load. */
  readonly windows = input<Windows>();
  readonly failed = input(false);
  /** The crop as the gardener sees it, for "no windows" and "own crop". */
  readonly cropName = input('');
  readonly collapsible = input(false);

  protected readonly id = `catalog-windows-${nextId++}`;
  protected readonly open = signal(false);
  protected readonly items = computed(() => {
    const windows = this.windows();
    return windows?.status === 'windows' ? windows.items : [];
  });
  protected readonly count = computed(() =>
    this.language.text(
      this.language.plural(this.items().length, 'catalogWindowCountOne', 'catalogWindowCountOther'),
      { count: this.language.number(this.items().length) },
    ),
  );

  protected action(item: CatalogWindowItem): string {
    return this.language.text(actionKeys[item.action]);
  }

  protected days(start: MonthDay, end: MonthDay): string {
    const format = new Intl.DateTimeFormat(dateLocale(this.language.language()), {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
    // A leap year, so 29 February stays 29 February.
    const day = ({ month, day }: MonthDay) =>
      format.format(new Date(Date.UTC(2000, month - 1, day)));
    return this.language.text('windowDays', { start: day(start), end: day(end) });
  }

  protected conditionText(condition: WindowCondition): Shown {
    if (condition.kind === 'observation') {
      return this.shown(condition.guidance);
    }
    const number = (value: number) => this.language.number(value);
    if (condition.kind === 'air-temperature') {
      return {
        text: this.language.text('conditionAir', { value: number(condition.reliablyAbove) }),
      };
    }
    const { atLeast, atMost } = condition;
    const value =
      atLeast !== undefined && atMost !== undefined
        ? this.language.text('temperatureValue', {
            value: this.language.text('rangeTo', {
              minimum: number(atLeast),
              maximum: number(atMost),
            }),
          })
        : atLeast !== undefined
          ? this.language.text('temperatureAtLeast', { value: number(atLeast) })
          : this.language.text('temperatureUpTo', { value: number(atMost ?? 0) });
    return { text: this.language.text('conditionSoil', { value }) };
  }

  /** "France (Bordeaux) · Outdoors". */
  protected place(item: CatalogWindowItem): string {
    const regions = item.regions.map((region) => this.shown(region).text);
    const system = item.growingSystem ? [this.language.text(systemKeys[item.growingSystem])] : [];
    return [...regions, ...system].join(' · ');
  }

  protected scope(item: CatalogWindowItem): string {
    return this.language.text(
      item.scope === 'variety'
        ? 'scopeVariety'
        : item.scope === 'crop'
          ? 'scopeCrop'
          : 'scopeBroaderCrop',
    );
  }

  protected subject(item: CatalogWindowItem): Shown {
    return displayName(item.subjectNames, this.language.language()) ?? { text: item.subjectId };
  }

  protected shown(text: CatalogText): Shown {
    if (typeof text === 'string') {
      return { text };
    }
    const language = this.language.language();
    return { text: text[language], language };
  }
}
