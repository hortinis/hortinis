import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage, type Language } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale } from '../../utils/day-text.rule';
import { Today } from '../../utils/today';
import { type ProjectWindow } from '../crop-project';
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
import { nextOccurrence } from './catalog-windows.rule';

/** The next occurrence of a catalog window whose dates the gardener asked to use. */
export interface UsedWindow {
  ruleId: string;
  window: ProjectWindow;
}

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
 * Hortinis judges none of them. `collapsible` starts it closed behind its heading; `useDates`
 * offers "Use these dates" on each window with calendar days.
 */
@Component({
  imports: [MatButton, MatIcon],
  selector: 'hortinis-catalog-windows',
  styleUrl: './catalog-windows.scss',
  templateUrl: './catalog-windows.html',
})
export class CatalogWindows {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;
  private readonly announcer = inject(LiveAnnouncer);

  /** `undefined` while they load. */
  readonly windows = input<Windows>();
  readonly failed = input(false);
  /** The crop as the gardener sees it, for "no windows" and "own crop". */
  readonly cropName = input('');
  readonly collapsible = input(false);
  readonly useDates = input(false);
  /** The window whose dates the parent's form holds now. */
  readonly used = input<UsedWindow | null>(null);
  readonly useWindow = output<UsedWindow>();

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

  protected isUsed(item: CatalogWindowItem): boolean {
    return this.used()?.ruleId === item.ruleId;
  }

  /** "Used: 15 Mar – 16 May 2027", always with its year. */
  protected usedText({ window }: UsedWindow): string {
    const day = (date: string) => new Date(`${date}T00:00:00Z`);
    const text = new Intl.DateTimeFormat(dateLocale(this.language.language()), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).formatRange(day(window.start), day(window.end));
    return this.language.text('datesUsed', { window: text });
  }

  protected useLabel(item: CatalogWindowItem, start: MonthDay, end: MonthDay): string {
    return this.language
      .text('useDatesFor', { window: this.days(start, end), place: this.place(item) })
      .replace(/, $/, '');
  }

  /** Hands over the window's next occurrence. The button stays, so it keeps focus. */
  protected use(item: CatalogWindowItem, start: MonthDay, end: MonthDay): void {
    if (this.isUsed(item)) {
      return;
    }
    const used = { ruleId: item.ruleId, window: nextOccurrence({ start, end }, this.today()) };
    this.useWindow.emit(used);
    void this.announcer.announce(this.usedText(used), 'polite');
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
