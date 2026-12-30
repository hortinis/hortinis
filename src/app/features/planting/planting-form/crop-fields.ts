import { ScrollDispatcher } from '@angular/cdk/scrolling';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { MatAutocomplete, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import { MatOption, type MatOptionSelectionChange } from '@angular/material/core';
import { MatDivider } from '@angular/material/divider';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage, type Language } from '../../../localization/app-language';
import { type MessageKey } from '../../../localization/messages.en';
import { Device } from '../../../utils/device';
import { GuideLink } from '../../guide/guide-link';
import { type CatalogNames, type PlantName } from '../../planting';
import { type EvidencePlanting } from '../../suggestion/catalog-evidence';
import { type CatalogSubject, type CropCatalogState } from '../crop-catalog';
import { displayName, searchNames } from '../crop-search.rule';
import { plantingText } from './planting-model';

/** At most this many catalog crops or varieties are offered at once. */
const optionLimit = 30;

/** Material's own suggestion panel height; with less room below, the panel may open above. */
const stockPanelHeight = 256;
/** Space kept between the suggestion panel and the edge of the viewport. */
const panelMargin = 8;

/** A crop and variety as a form edits them. A typed name without a catalog choice is own. */
export interface CropNames {
  cropText: string;
  /** The catalog crop chosen for `cropText`, or `null` for an own name. */
  crop: PlantName | null;
  varietyText: string;
  /** The catalog variety chosen for `varietyText`, or `null` for an own name. */
  variety: PlantName | null;
}

/** A catalog crop or variety offered in an autocomplete, with the typed text in bold. */
interface NameOption<T> {
  subject: T;
  text: string;
  language: Language;
  before: string;
  match: string;
  after: string;
}

/**
 * The crop and variety fields: catalog search with the gardener's own name as a fallback.
 * Planting and crop project forms share them; the parent owns the form.
 */
@Component({
  host: { '(window:resize)': 'showPanel()' },
  imports: [
    FormField,
    GuideLink,
    MatAutocomplete,
    MatAutocompleteTrigger,
    MatDivider,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    MatOption,
    MatSuffix,
  ],
  selector: 'hortinis-crop-fields',
  styleUrl: './crop-fields.scss',
  templateUrl: './crop-fields.html',
})
export class CropFields {
  protected readonly language = inject(AppLanguage);
  private readonly device = inject(Device);
  private readonly injector = inject(Injector);

  readonly fields = input.required<FieldTree<CropNames>>();
  /** The installed crops; `undefined` while they load or after a failed read. */
  readonly catalog = input<CropCatalogState>();
  /** The message of a blank crop. */
  readonly blankMessage = input<MessageKey>('cropBlank');
  /** Offers the growing guide of the chosen catalog crop; Log work does not. */
  readonly guideLink = input(false);
  /** The crop and variety whose growing guide to open. */
  readonly openGuide = output<EvidencePlanting>();

  private readonly cropInput = viewChild.required<ElementRef<HTMLInputElement>>('cropInput');
  private readonly cropTrigger = viewChild.required<MatAutocompleteTrigger>('cropTrigger');
  private readonly cropField = viewChild.required<MatFormField>('cropField');
  private readonly varietyTrigger = viewChild.required<MatAutocompleteTrigger>('varietyTrigger');
  private readonly varietyField = viewChild.required<MatFormField>('varietyField');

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

  /** What the guide row opens: catalog choices only, and nothing without a catalog. */
  protected readonly guidePlanting = computed<EvidencePlanting | undefined>(() => {
    const crop = this.fields().crop().value();
    const variety = this.fields().variety().value();
    return this.guideLink() && crop && this.catalog()?.status !== 'none'
      ? { crop, ...(variety ? { variety } : {}) }
      : undefined;
  });

  /** Whether a suggestion panel is open; the own-name mark waits until it closes. */
  protected readonly cropPanelOpen = signal(false);
  protected readonly varietyPanelOpen = signal(false);

  /** Text typed while its list could not show, such as while the catalog loads. */
  private readonly cropTypedEarly = signal('');
  private readonly varietyTypedEarly = signal('');
  protected readonly cropFocused = signal(false);
  protected readonly varietyFocused = signal(false);

  /** Whether the focused field still holds that text, so its list opens once it can. */
  private readonly cropWaiting = computed(
    () =>
      this.cropFocused() &&
      !!this.cropQuery() &&
      this.fields().cropText().value() === this.cropTypedEarly() &&
      !this.fields().crop().value(),
  );
  private readonly varietyWaiting = computed(
    () =>
      this.varietyFocused() &&
      !!this.varietyQuery() &&
      this.fields().varietyText().value() === this.varietyTypedEarly() &&
      !this.fields().variety().value(),
  );

  protected readonly ownCrop = computed(
    () =>
      !!this.installed() &&
      !this.cropPanelOpen() &&
      !this.cropWaiting() &&
      !this.fields().crop().value() &&
      !!this.cropQuery(),
  );
  protected readonly ownVariety = computed(
    () =>
      !!this.varieties()?.length &&
      !this.varietyPanelOpen() &&
      !this.varietyWaiting() &&
      !this.fields().variety().value() &&
      !!this.varietyQuery(),
  );

  constructor() {
    // Scrolling the form moves the panel with its field.
    inject(ScrollDispatcher)
      .scrolled(0)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.fitPanel());
    // Descriptions can arrive while the panel is open and make it taller.
    afterRenderEffect(() => {
      this.catalog();
      untracked(() => this.fitPanel());
    });
    // Material opens a list only on focus, input or a click, so a list that arrives after the
    // text was typed is opened here, once the render has enabled it.
    afterRenderEffect(() => {
      if (this.cropWaiting() && this.installed()) {
        untracked(() => this.cropTrigger().openPanel());
      }
      if (this.varietyWaiting() && this.varieties()?.length) {
        untracked(() => this.varietyTrigger().openPanel());
      }
    });
  }

  /** Focuses the crop when it has an error; `false` when it has none. */
  focusIfInvalid(): boolean {
    if (this.fields().cropText().invalid()) {
      this.cropInput().nativeElement.focus();
      return true;
    }
    return false;
  }

  protected cropOpened(): void {
    this.cropPanelOpen.set(true);
    this.cropTypedEarly.set('');
    this.showPanel();
  }

  protected varietyOpened(): void {
    this.varietyPanelOpen.set(true);
    this.varietyTypedEarly.set('');
    this.showPanel();
  }

  /**
   * Fits the open suggestion panel once it is rendered. On a phone its field first scrolls to
   * the top of the form, also when the on-screen keyboard resizes the window.
   */
  protected showPanel(): void {
    afterNextRender(
      () => {
        const origin = this.openPanel()?.origin;
        const form = origin?.closest('mat-dialog-content');
        if (origin && form && !this.device.wide()) {
          form.scrollTop += origin.getBoundingClientRect().top - form.getBoundingClientRect().top;
        }
        this.fitPanel();
      },
      { injector: this.injector },
    );
  }

  /**
   * Lets the open suggestion panel use the height below its field, down to the on-screen
   * keyboard, or the height above when there is little below and more above.
   */
  private fitPanel(): void {
    const open = this.openPanel();
    if (!open) {
      return;
    }
    const { top, bottom } = open.origin.getBoundingClientRect();
    const below = window.innerHeight - bottom - panelMargin;
    const height = below < stockPanelHeight ? Math.max(below, top - panelMargin) : below;
    open.panel.style.maxHeight = `${height}px`;
    open.trigger.updatePosition();
  }

  /** The open suggestion panel, its trigger and the field box it hangs from. */
  private openPanel() {
    const [trigger, field] = this.varietyPanelOpen()
      ? [this.varietyTrigger(), this.varietyField()]
      : [this.cropTrigger(), this.cropField()];
    const panel = trigger.autocomplete.panel as ElementRef<HTMLElement> | undefined;
    return trigger.panelOpen && panel
      ? {
          trigger,
          panel: panel.nativeElement,
          origin: field.getConnectedOverlayOrigin().nativeElement as HTMLElement,
        }
      : undefined;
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

  protected cropTyped(text: string): void {
    this.cropTypedEarly.set(this.installed() || this.cropPanelOpen() ? '' : text);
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

  protected varietyTyped(text: string): void {
    this.varietyTypedEarly.set(this.varieties()?.length || this.varietyPanelOpen() ? '' : text);
    this.fields().variety().value.set(null);
  }

  protected guideName(planting: EvidencePlanting): string {
    return plantingText(planting, this.language.language());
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
