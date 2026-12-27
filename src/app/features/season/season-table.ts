import {
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import {
  MatAutocomplete,
  type MatAutocompleteSelectedEvent,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import { MatIconButton } from '@angular/material/button';
import { MatOption } from '@angular/material/core';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { Today } from '../../utils/today';
import { goalText, windowText } from '../plan/project-text';
import { type PlantName } from '../planting';
import { type CropCatalogState } from '../planting/crop-catalog';
import {
  displayName,
  normalizeName,
  plantNameText,
  searchNames,
} from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import { type Estimate, type SeasonRow } from '../season-draft';
import { type EntryKind } from './season-crop-model';
import { estimateText, repeatsText, type SeasonRowView, spaceAreaText } from './season-text';

/** The part of the editor a cell belongs to. */
export type SeasonField = 'crop' | 'space' | 'dates' | 'amount';

interface ValueCell {
  kind: EntryKind;
  state: Estimate['kind'];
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
    MatIcon,
    MatIconButton,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatOption,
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
  /** `undefined` while it loads, or when it cannot be read. */
  readonly catalog = input<CropCatalogState>();
  readonly catalogFailed = input(false);
  readonly selectRow = output<SeasonRow>();
  /** Without a field, the first one missing. */
  readonly editRow = output<{ row: SeasonRow; field?: SeasonField }>();
  readonly removeRow = output<SeasonRow>();
  readonly addCrop = output<PlantName>();

  protected readonly typed = form(signal(''));
  /** The text Enter was pressed on before the catalog could say whether it has that crop. */
  private readonly entered = signal<string | null>(null);
  protected readonly options = computed(() => {
    const catalog = this.catalog();
    const query = this.typed().value();
    const language = this.language.language();
    return catalog?.status === 'installed' && query.trim()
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
            : '',
        space: space?.name,
        spaceSub: spaceAreaText(space, this.language) ?? this.language.text('notOnPlan'),
        dates:
          dates === 'no-date'
            ? this.language.text('noDateYet')
            : dates && windowText(dates, this.language, this.today()),
        datesSub: [
          this.language.text(start === 'sown' ? 'sowAction' : 'plantAction'),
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

  constructor() {
    // Adds the crop entered too early once the catalog is read, unless the text has changed.
    effect(() => {
      const entered = this.entered();
      if (entered !== null && (this.catalog() || this.catalogFailed())) {
        untracked(() => {
          this.entered.set(null);
          if (this.typed().value() === entered) {
            this.addTyped();
          }
        });
      }
    });
  }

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
    this.add(event.option.value as PlantName);
  }

  /**
   * Enter: the catalog crop of that exact name, or else the gardener's own. While the catalog
   * loads the text waits in the line.
   */
  protected enter(event: Event): void {
    if (event.defaultPrevented || this.trigger().activeOption) {
      return;
    }
    event.preventDefault();
    if (this.catalog() || this.catalogFailed()) {
      this.addTyped();
    } else {
      this.entered.set(this.typed().value());
    }
  }

  private addTyped(): void {
    const text = this.typed().value().trim();
    if (text) {
      const wanted = normalizeName(text);
      const exact = this.options().find(({ name }) =>
        [name.names.en, name.names.fr].some((known) => known && normalizeName(known) === wanted),
      );
      this.add(exact?.name ?? { source: 'own', name: text });
    }
  }

  protected optionText = (name: PlantName | string | null): string =>
    !name || typeof name === 'string'
      ? (name ?? '')
      : plantNameText(name, this.language.language()).text;

  private add(name: PlantName): void {
    this.trigger().closePanel();
    this.typed().value.set('');
    this.addCrop.emit(name);
  }

  private values({ row, space, estimate }: SeasonRowView): ValueCell[] {
    const { entry, start, repeat } = row;
    return (['count', 'area', 'harvest'] as const).map((kind) => {
      const mine = entry?.kind === kind || (kind === 'area' && entry?.kind === 'whole-space');
      const value = estimate?.[kind];
      const cell = (state: Estimate['kind'], text: string, word: string, sub = ''): ValueCell => ({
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
          .text(start === 'sown' ? 'seedsWord' : 'plantsWord')
          .toLocaleLowerCase();
        const sub = kind === 'count' ? `${unit}${repeat ? ` × ${repeat.count}` : ''}` : '';
        return cell('entered', text, this.language.text('youEntered'), sub);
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
