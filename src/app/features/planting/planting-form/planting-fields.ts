import {
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { MatAutocomplete, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import { MatOption, type MatOptionSelectionChange } from '@angular/material/core';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatDivider } from '@angular/material/divider';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatSelect } from '@angular/material/select';
import { AppLanguage, type Language } from '../../../localization/app-language';
import { type Space } from '../../space';
import { type CatalogNames, type PlantName } from '../../planting';
import { type CatalogSubject, type CropCatalogState } from '../crop-catalog';
import { displayName, searchNames } from '../crop-search.rule';
import { PastDateField } from './past-date-field';
import { type PlantingModel } from './planting-model';

/** At most this many catalog crops or varieties are offered at once. */
const optionLimit = 30;

/** A catalog crop or variety offered in an autocomplete, with the typed text in bold. */
interface NameOption<T> {
  subject: T;
  text: string;
  language: Language;
  before: string;
  match: string;
  after: string;
}

let nextId = 0;

/**
 * The fields of a planting: crop, variety, Sown or Planted, date and, when `spaces` is given,
 * the space. The parent owns the form and saves it.
 */
@Component({
  imports: [
    FormField,
    MatAutocomplete,
    MatAutocompleteTrigger,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatDivider,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    MatOption,
    MatSelect,
    MatSuffix,
    PastDateField,
  ],
  selector: 'hortinis-planting-fields',
  styleUrl: './planting-fields.scss',
  templateUrl: './planting-fields.html',
})
export class PlantingFields {
  protected readonly language = inject(AppLanguage);

  readonly fields = input.required<FieldTree<PlantingModel>>();
  /** The installed crops; `undefined` while they load or after a failed read. */
  readonly catalog = input<CropCatalogState>();
  /** The garden's spaces, offered when a planting may move. */
  readonly spaces = input<readonly Space[]>();

  protected readonly startLabelId = `planting-start-${nextId++}`;
  private readonly cropInput = viewChild.required<ElementRef<HTMLInputElement>>('cropInput');
  private readonly startElement = viewChild.required<ElementRef<HTMLElement>>('startGroup');

  protected readonly installed = computed(() => {
    const catalog = this.catalog();
    return catalog?.status === 'installed' ? catalog : undefined;
  });

  protected readonly cropOptions = computed(() => {
    const catalog = this.installed();
    return catalog ? this.options(catalog.crops, this.fields().cropText().value()) : [];
  });

  /** The catalog varieties of the chosen catalog crop. */
  protected readonly varieties = computed(() => {
    const crop = this.fields().crop().value();
    if (crop?.source !== 'catalog') {
      return undefined;
    }
    return (
      this.installed()?.crops.find(({ subjectId }) => subjectId === crop.subjectId)?.varieties ?? []
    );
  });

  protected readonly varietyOptions = computed(() =>
    this.options(this.varieties() ?? [], this.fields().varietyText().value()),
  );

  protected readonly cropQuery = computed(() => this.fields().cropText().value().trim());
  protected readonly varietyQuery = computed(() => this.fields().varietyText().value().trim());

  /** Whether a suggestion panel is open; the own-name mark waits until it closes. */
  protected readonly cropPanelOpen = signal(false);
  protected readonly varietyPanelOpen = signal(false);

  protected readonly ownCrop = computed(
    () =>
      !!this.installed() &&
      !this.cropPanelOpen() &&
      !this.fields().crop().value() &&
      !!this.cropQuery(),
  );
  protected readonly ownVariety = computed(
    () =>
      !!this.varieties()?.length &&
      !this.varietyPanelOpen() &&
      !this.fields().variety().value() &&
      !!this.varietyQuery(),
  );

  protected readonly startError = computed(() => {
    const start = this.fields().start();
    return start.touched() && start.invalid();
  });

  protected readonly dateLabel = computed(() => {
    const start = this.fields().start().value();
    return this.language.text(
      start === 'sown' ? 'sowingDate' : start === 'planted' ? 'plantingDate' : 'date',
    );
  });

  /** Moves focus to the first field with an error, after a refused save. */
  focusFirstInvalid(): void {
    const fields = this.fields();
    if (fields.cropText().invalid()) {
      this.cropInput().nativeElement.focus();
    } else if (fields.start().invalid()) {
      this.startElement().nativeElement.querySelector('button')?.focus();
    }
  }

  protected selectCrop(event: MatOptionSelectionChange, subject: CatalogSubject | null): void {
    const catalog = this.installed();
    if (!event.isUserInput) {
      return;
    }
    const fields = this.fields();
    const previous = fields.crop().value();
    const crop: PlantName | null =
      subject && catalog
        ? {
            source: 'catalog',
            subjectId: subject.subjectId,
            release: catalog.release,
            names: subject.names,
          }
        : null;
    if (crop?.subjectId !== (previous?.source === 'catalog' ? previous.subjectId : undefined)) {
      this.clearCatalogVariety();
    }
    fields.crop().value.set(crop);
  }

  protected cropTyped(): void {
    if (this.fields().crop().value()) {
      this.fields().crop().value.set(null);
      this.clearCatalogVariety();
    }
  }

  protected selectVariety(event: MatOptionSelectionChange, subject: CatalogSubject | null): void {
    const catalog = this.installed();
    if (event.isUserInput) {
      this.fields()
        .variety()
        .value.set(
          subject && catalog
            ? {
                source: 'catalog',
                subjectId: subject.subjectId,
                release: catalog.release,
                names: subject.names,
              }
            : null,
        );
    }
  }

  protected varietyTyped(): void {
    this.fields().variety().value.set(null);
  }

  protected tagLabel(language: Language): string {
    return this.language.text(language === 'en' ? 'englishName' : 'frenchName');
  }

  protected varietyCount(count: number): string {
    return this.language.text(
      this.language.plural(count, 'catalogVarietyCountOne', 'catalogVarietyCountOther'),
      { count: this.language.number(count) },
    );
  }

  private clearCatalogVariety(): void {
    const fields = this.fields();
    if (fields.variety().value()) {
      fields.variety().value.set(null);
      fields.varietyText().value.set('');
    }
  }

  private options<T extends { names: CatalogNames }>(
    subjects: readonly T[],
    query: string,
  ): NameOption<T>[] {
    const language = this.language.language();
    const wanted = query.trim().toLocaleLowerCase();
    return searchNames(subjects, query, language)
      .slice(0, optionLimit)
      .flatMap((subject) => {
        const name = displayName(subject.names, language);
        if (!name) {
          return [];
        }
        const index = wanted ? name.text.toLocaleLowerCase().indexOf(wanted) : -1;
        const end = index < 0 ? 0 : index + wanted.length;
        return [
          {
            subject,
            text: name.text,
            language: name.language,
            before: name.text.slice(0, Math.max(index, 0)),
            match: name.text.slice(Math.max(index, 0), end),
            after: name.text.slice(end),
          },
        ];
      });
  }
}
