import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { disabled, form, FormField, schema } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatOption } from '@angular/material/core';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatSelect } from '@angular/material/select';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { AppLanguage } from '../../localization/app-language';
import { Today } from '../../utils/today';
import { CatalogWindows, type UsedWindow } from '../plan/catalog-windows';
import { windowText } from '../plan/project-text';
import { WindowDateField } from '../plan/window-date-field';
import { type CropCatalogState } from '../planting/crop-catalog';
import { plantNameText } from '../planting/crop-search.rule';
import { CropFields } from '../planting/planting-form/crop-fields';
import { type SeasonFacts, type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { type CatalogWindows as Windows } from '../suggestion';
import { joinedText } from '../suggestion/catalog-text';
import { SeasonAmount } from './season-amount';
import {
  modelRow,
  rowModel,
  sameRow,
  type SeasonCropModel,
  seasonCropSchema,
} from './season-crop-model';
import { projectWindows, spaceArea } from './season-draft.rule';
import { repeatOfText } from './season-text';
import { type ReasonAction, type SeasonWhy } from './season-why-text';
import { filledIn, wasFilled } from './season-why.rule';
import { ValueReason } from './value-reason';

const from = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, index) => first + index);

/**
 * One crop of the season draft: crop, space, Sow or Plant, dates, repeats and the amount. Every
 * valid change is handed over at once for the page to save; a field with an error keeps its last
 * saved value. Under each value stands where it comes from. A phone shows it full screen, a
 * larger screen beside the table.
 */
@Component({
  imports: [
    CatalogWindows,
    CropFields,
    FormField,
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatCheckbox,
    MatFormField,
    MatIcon,
    MatLabel,
    MatOption,
    MatSelect,
    MatSlideToggle,
    SeasonAmount,
    ValueReason,
    WindowDateField,
  ],
  selector: 'hortinis-season-crop',
  styleUrl: './season-crop.scss',
  templateUrl: './season-crop.html',
})
export class SeasonCrop {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly row = input.required<SeasonRow>();
  readonly spaces = input.required<readonly Space[]>();
  readonly catalog = input<CropCatalogState>();
  /** `undefined` while they load. */
  readonly windows = input<Windows>();
  readonly windowsFailed = input(false);
  readonly facts = input<SeasonFacts>();
  readonly factsFailed = input(false);
  /** The reasons of the draft in words. */
  readonly why = input.required<SeasonWhy>();
  readonly changeRow = output<SeasonRow>();
  readonly chooseSpacing = output();
  readonly addSpace = output();
  readonly placeAnyway = output();
  /** What a reason offers, such as setting the sun of a space. */
  readonly act = output<ReasonAction>();

  protected readonly repeatCounts = from(2, 12);
  protected readonly weeks = from(1, 12);

  /**
   * Follows the row, and keeps what is typed while the row says the same. Every save gives each
   * row a new copy: an unchanged one must not undo a choice not saved yet.
   */
  protected readonly model = linkedSignal<SeasonRow, SeasonCropModel>({
    source: this.row,
    computation: (row, previous) =>
      untracked(() => {
        const [spaces, language] = [this.spaces(), this.language.language()];
        return previous?.source.id === row.id &&
          (sameRow(previous.source, row) ||
            sameRow(modelRow(previous.value, row, spaces, language), row))
          ? previous.value
          : rowModel(row, spaces, language);
      }),
  });
  protected readonly cropForm = form(
    this.model,
    schema<SeasonCropModel>((crop) => {
      seasonCropSchema(crop, this.language);
      disabled(crop.windowStart, { when: ({ valueOf }) => valueOf(crop.noDate) });
      disabled(crop.windowEnd, { when: ({ valueOf }) => valueOf(crop.noDate) });
      disabled(crop.repeat, { when: () => !this.dated() });
    }),
  );

  protected readonly start = computed(() => this.model().start);
  /** Whether the row has a window, which a repeat shifts. */
  protected readonly dated = computed(() => {
    const dates = this.row().dates;
    return !!dates && dates !== 'no-date';
  });
  protected readonly space = computed(() =>
    this.spaces().find(({ id }) => id === this.model().spaceId),
  );
  protected readonly cropName = computed(
    () => plantNameText(this.row().crop, this.language.language()).text,
  );

  private readonly lastUsed = signal<UsedWindow | null>(null);
  /** The catalog window used, while the form still holds its dates. */
  protected readonly usedWindow = computed(() => {
    const used = this.lastUsed();
    const { windowStart, windowEnd, noDate } = this.model();
    return !noDate && used?.window.start === windowStart && used?.window.end === windowEnd
      ? used
      : null;
  });
  /** "From the catalog window for France (Bordeaux). Change them freely." */
  protected readonly usedNote = computed(() => {
    const [windows, used] = [this.windows(), this.usedWindow()];
    const item =
      windows?.status === 'windows' && windows.items.find(({ ruleId }) => ruleId === used?.ruleId);
    return item && item.regions.length
      ? this.language.text('datesFromWindow', {
          place: joinedText(item.regions, this.language, ', ').text,
        })
      : undefined;
  });

  /** "Sowing 2 of 4" with its dates, for each repeat. */
  protected readonly repeats = computed(() => {
    const row = this.row();
    const windows = row.repeat ? projectWindows(row) : [];
    return windows.map((window, index) => ({
      name: repeatOfText(row.start, index + 1, windows.length, this.language),
      window: windowText(window, this.language, this.today()),
    }));
  });

  /** Where each value comes from, or why it is empty. */
  protected readonly reasons = computed(() => {
    const [why, row] = [this.why(), this.row()];
    return {
      space: why.space(row),
      start: why.method(row),
      dates: why.dates(row),
      repeat: why.repeat(row),
      entry: why.amount(row),
    };
  });
  protected readonly filled = computed(() => new Set(filledIn(this.row())));
  /** A run keeps what the gardener entered. */
  protected readonly kept = computed(() => wasFilled(this.row()));
  protected readonly green = computed(() => this.why().isGreen(this.row()));
  protected readonly between = computed(() =>
    this.green() ? this.why().between(this.row()) : undefined,
  );
  protected readonly unplanned = computed(() => this.why().unplanned(this.row()));
  protected readonly usualMethod = computed(() => this.why().usualMethod(this.row()));
  protected readonly placedNote = computed(() => this.why().placedNote(this.row()));
  protected readonly repeatNote = computed(() => this.why().repeatNote(this.row()));
  protected readonly amountNote = computed(() => this.why().amountNote(this.row()));

  /** The seedlings of a planted crop with indoor sowing dates in the catalog. */
  protected readonly seedlings = computed(() => {
    const [why, row] = [this.why(), this.row()];
    const indoors = why.indoors(row);
    if (!indoors) {
      return undefined;
    }
    return indoors === 'over'
      ? { over: this.language.text('seedlingsOver', { crop: this.cropName() }) }
      : {
          task: why.seedlingsTitle(row),
          due: why.dueText(indoors),
          reason: why.seedlings(row, indoors),
        };
  });

  constructor() {
    // Saves each valid change through the page (IndexedDB is outside Angular, ADR-0024).
    effect(() => {
      const next = this.pending(this.row());
      if (!sameRow(next, this.row())) {
        untracked(() => this.changeRow.emit(next));
      }
    });
  }

  /**
   * The row to save for what the form holds now, over `saved`. The page also reads it before the
   * crop leaves the screen, when the form may not have rendered its last change.
   */
  pending(saved: SeasonRow): SeasonRow {
    return modelRow(this.model(), saved, this.spaces(), this.language.language());
  }

  /**
   * An erased name goes back to the last crop chosen in the catalog, or the one this editor
   * opened with. An own name may be half typed, so it never becomes the one to go back to.
   */
  protected startNaming(): void {
    const { crop, variety } = this.row();
    if (crop.source === 'own' || variety?.source === 'own') {
      return;
    }
    this.model.update((model) => ({
      ...model,
      before: { crop, ...(variety ? { variety } : {}) },
    }));
  }

  /** A date changed: an error of the window shows at once, whichever date has it. */
  protected datePicked(): void {
    this.cropForm.windowStart().markAsTouched();
    this.cropForm.windowEnd().markAsTouched();
  }

  /** "Use these dates" fills the window. It never changes Sow or Plant. */
  protected useWindow(used: UsedWindow): void {
    this.lastUsed.set(used);
    this.model.update((model) => ({
      ...model,
      windowStart: used.window.start,
      windowEnd: used.window.end,
      noDate: false,
    }));
  }

  /** A whole-space entry follows the space. */
  protected spaceChanged(): void {
    const area = spaceArea(this.space());
    this.model.update((model) =>
      model.whole
        ? {
            ...model,
            area:
              area === undefined
                ? ''
                : new Intl.NumberFormat(this.language.language(), { useGrouping: false }).format(
                    area,
                  ),
          }
        : model,
    );
  }
}
