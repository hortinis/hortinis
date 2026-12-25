import {
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatOption } from '@angular/material/core';
import { MatSelect } from '@angular/material/select';
import { AppLanguage } from '../../../localization/app-language';
import { type LocalDate } from '../../../utils/local-date.rule';
import { type Space } from '../../space';
import { type EvidencePlanting } from '../../suggestion/catalog-evidence';
import { type CropCatalogState } from '../crop-catalog';
import { CropFields } from './crop-fields';
import { PastDateField } from './past-date-field';
import { type PlantingModel } from './planting-model';

let nextId = 0;

/**
 * The fields of a planting: crop, variety, Sown or Planted, date, amount and, when `spaces` is given,
 * the space. The parent owns the form and saves it.
 */
@Component({
  imports: [
    CropFields,
    FormField,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    MatOption,
    MatSelect,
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
  /** A cleared planting's cleared day, the latest its date may be. */
  readonly lastDay = input<LocalDate>();
  /** Offers the growing guide of the chosen catalog crop. */
  readonly guideLink = input(false);
  /** The crop and variety whose growing guide to open. */
  readonly openGuide = output<EvidencePlanting>();

  protected readonly startLabelId = `planting-start-${nextId++}`;
  private readonly cropFields = viewChild.required(CropFields);
  private readonly startElement = viewChild.required<ElementRef<HTMLElement>>('startGroup');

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

  protected readonly amountLabel = computed(() => {
    const start = this.fields().start().value();
    return this.language.text(
      start === 'sown'
        ? 'seedsToSowField'
        : start === 'planted'
          ? 'plantsField'
          : 'seedsOrPlantsField',
    );
  });

  /** Moves focus to the first field with an error, after a refused save. */
  focusFirstInvalid(): void {
    const fields = this.fields();
    if (this.cropFields().focusIfInvalid()) {
      return;
    }
    if (fields.start().invalid()) {
      this.startElement().nativeElement.querySelector('button')?.focus();
    } else if (fields.amount().invalid()) {
      fields.amount().focusBoundControl();
    }
  }
}
