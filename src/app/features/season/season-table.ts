import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import {
  MatAutocomplete,
  type MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatOption } from '@angular/material/core';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { Today } from '../../utils/today';
import { goalText, windowText } from '../plan/project-text';
import { type PlantName } from '../planting';
import { type CropCatalogState } from '../planting/crop-catalog';
import { displayName, plantNameText, searchNames } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import { type Estimate, type SeasonRow } from '../season-draft';
import { type EntryKind } from './season-crop-model';
import {
  estimateText,
  methodText,
  repeatsText,
  type SeasonRowView,
  spaceAreaText,
} from './season-text';

/** The part of the editor a cell belongs to. */
export type SeasonField = 'crop' | 'space' | 'start' | 'dates' | 'amount';

interface ValueCell {
  kind: EntryKind;
  state: Estimate['kind'] | 'filled';
  text: string;
  label: string;
  sub: string;
}

/** At most this many catalog crops are offered at once. */
const optionLimit = 30;

/**
 * The season draft on a larger screen: every crop in a table, with a last line to type the next
 * one. The up and down arrows move between crops, Enter or a click on a cell edits the crop.
 */
@Component({
  imports: [
    FormField,
    MatAutocomplete,
    MatAutocompleteTrigger,
    MatButton,
    MatIcon,
    MatIconButton,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatOption,
    NgTemplateOutlet,
  ],
  selector: 'hortinis-season-table',
  styleUrl: './season-table.scss',
  templateUrl: './season-table.html',
})
export class SeasonTable {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;
  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');
  private readonly trigger = viewChild.required(MatAutocompleteTrigger);

  readonly rows = input.required<readonly SeasonRowView[]>();
  readonly selectedId = input<HortinisUuid | null>(null);
  readonly catalog = input<CropCatalogState>();
  readonly selectRow = output<SeasonRow>();
  /** Without a field, the first one missing. */
  readonly editRow = output<{ row: SeasonRow; field?: SeasonField }>();
  readonly removeRow = output<SeasonRow>();
  readonly chooseCrops = output();
  /** A catalog crop chosen from the list. */
  readonly addCrop = output<PlantName>();
  /** A name typed in full, from the catalog or the gardener's own. */
  readonly enterCrop = output<string>();

  /** The text typed, or for a moment the crop chosen: Material writes it before it says so. */
  protected readonly typed = form(signal<string | PlantName>(''));
  private readonly query = computed(() => {
    const typed = this.typed().value();
    return typeof typed === 'string' ? typed.trim() : '';
  });
  protected readonly options = computed(() => {
    const catalog = this.catalog();
    const query = this.query();
    const language = this.language.language();
    return catalog?.status === 'installed' && query
      ? searchNames(catalog.crops, query, language)
          .slice(0, optionLimit)
          .map((crop) => {
            const name: PlantName = {
              source: 'catalog',
              subjectId: crop.subjectId,
              release: catalog.release,
              names: crop.names,
            };
            return { id: crop.subjectId, name, shown: displayName(crop.names, language) };
          })
      : [];
  });

  protected readonly items = computed(() =>
    this.rows().map((view) => {
      const { row, space } = view;
      const { crop, variety, dates, repeat, start } = row;
      const language = this.language.language();
      return {
        row,
        name: plantingText(row, language),
        crop: plantNameText(crop, language).text,
        variety: variety
          ? plantNameText(variety, language).text
          : crop.source === 'own'
            ? this.language.text('ownName')
            : (view.marks.tag ?? ''),
        marks: view.marks,
        changed: view.changed,
        space: space?.name,
        spaceSub: spaceAreaText(space, this.language) ?? this.language.text('notOnPlan'),
        dates:
          dates === 'no-date'
            ? this.language.text('noDateYet')
            : dates && windowText(dates, this.language, this.today()),
        datesSub: [
          methodText(start, this.language),
          repeat && repeatsText(start, repeat, this.language),
        ]
          .filter(Boolean)
          .join(' · '),
        values: this.values(view),
      };
    }),
  );
  /** The one row Tab reaches; the arrows move between the others. */
  protected readonly tabStop = computed(() => {
    const [rows, id] = [this.rows(), this.selectedId()];
    return rows.some(({ row }) => row.id === id) ? id : rows[0]?.row.id;
  });

  protected move(event: Event, index: number, by: number): void {
    const next = this.rows()[index + by];
    event.preventDefault();
    if (next) {
      this.selectRow.emit(next.row);
      this.body()
        .nativeElement.querySelector<HTMLElement>(`[data-row="${next.row.id}"] .name`)
        ?.focus();
    }
  }

  protected chosen(event: MatAutocompleteSelectedEvent): void {
    this.clear();
    this.addCrop.emit(event.option.value as PlantName);
  }

  /** Enter: hands over the text as typed. The page finds its crop, once the catalog is read. */
  protected enter(event: Event): void {
    if (event.defaultPrevented || this.trigger().activeOption) {
      return;
    }
    event.preventDefault();
    const text = this.query();
    if (text) {
      this.clear();
      this.enterCrop.emit(text);
    }
  }

  protected optionText = (name: PlantName | string | null): string =>
    !name || typeof name === 'string'
      ? (name ?? '')
      : plantNameText(name, this.language.language()).text;

  private clear(): void {
    this.trigger().closePanel();
    this.typed().value.set('');
  }

  private values({ row, space, estimate, marks, areaBefore }: SeasonRowView): ValueCell[] {
    const { entry, start, repeat } = row;
    return (['count', 'area', 'harvest'] as const).map((kind) => {
      const mine = entry?.kind === kind || (kind === 'area' && entry?.kind === 'whole-space');
      // A green manure has an area only.
      const value = marks.green ? undefined : estimate?.[kind];
      const cell = (
        state: ValueCell['state'],
        text: string,
        word: string,
        sub = '',
      ): ValueCell => ({
        kind,
        state,
        text,
        label: state === 'missing' ? word : `${word}: ${text}`,
        sub,
      });
      if (mine) {
        const text =
          entry.kind === 'count'
            ? this.language.number(entry.amount)
            : entry.kind === 'whole-space'
              ? (spaceAreaText(space, this.language) ?? this.language.text('wholeSpace'))
              : goalText(entry, this.language);
        const unit = this.language
          .text(!start ? 'countColumn' : start === 'sown' ? 'seedsWord' : 'plantsWord')
          .toLocaleLowerCase();
        const sub = kind === 'count' ? `${unit}${repeat ? ` × ${repeat.count}` : ''}` : '';
        return marks.filled.has('entry')
          ? cell(
              'filled',
              text,
              this.language.text('filledIn'),
              areaBefore && this.language.text('wasValue', { value: areaBefore }),
            )
          : cell('entered', text, this.language.text('youEntered'), sub);
      }
      return value?.kind === 'estimated'
        ? cell(
            'estimated',
            estimateText(kind, value, this.language),
            this.language.text('estimateWord'),
            kind === 'count' ? this.language.text('plantsWord').toLocaleLowerCase() : '',
          )
        : cell('missing', '–', this.language.text('notEstimated'));
    });
  }
}
