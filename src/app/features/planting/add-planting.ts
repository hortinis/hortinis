import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { form, FormRoot } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { Today } from '../../utils/today';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { GuideDialogs } from '../guide/guide-dialogs';
import { type Planting } from '../planting';
import { type Space } from '../space';
import { CropCatalog } from './crop-catalog';
import { PlantingFields } from './planting-form/planting-fields';
import {
  newPlantingModel,
  plantingFieldError,
  plantingInput,
  plantingSchema,
} from './planting-form/planting-model';
import { PlantingService } from './planting-service';

export interface AddPlantingData {
  readonly space: Space;
}

/** Dialog that adds a planting to a space and closes with it. */
@Component({
  imports: [FormRoot, MatButton, MatDialogModule, MatIcon, MatIconButton, PlantingFields],
  selector: 'hortinis-add-planting',
  styleUrl: './add-planting.scss',
  templateUrl: './add-planting.html',
})
export class AddPlanting {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly data = inject<AddPlantingData>(MAT_DIALOG_DATA);
  protected readonly guides = inject(GuideDialogs);

  private readonly dialog = inject<MatDialogRef<AddPlanting, Planting>>(MatDialogRef);
  private readonly plantings = inject(PlantingService);
  private readonly today = inject(Today).date;
  private readonly fieldsView = viewChild.required(PlantingFields);

  private readonly catalog = inject(CropCatalog).crops();
  /** The installed crops; a failed catalog read leaves plain typing. */
  protected readonly catalogState = computed(() =>
    this.catalog.hasValue() ? this.catalog.value() : undefined,
  );
  /** Generated once, so Save again never adds a second planting. */
  private readonly id = generateUuidV7();

  protected readonly failed = signal(false);
  /** The garden or the space is gone: adding cannot succeed, so only Close remains. */
  protected readonly gone = signal<'gardenUnavailable' | 'spaceUnavailable' | null>(null);

  private readonly model = signal(newPlantingModel(this.data.space.id, this.today()));
  protected readonly plantingForm = form(
    this.model,
    plantingSchema(this.today, this.language.language),
    {
      submission: {
        action: async (fields) => {
          this.failed.set(false);
          // Escape and the backdrop cannot dismiss the dialog while the planting is being saved.
          this.dialog.disableClose = true;
          try {
            const result = await this.plantings.add(
              this.data.space.gardenId,
              this.id,
              plantingInput(this.model(), this.language.language()),
            );
            if (result.ok) {
              this.dialog.close(result.value);
              return undefined;
            }
            const error = plantingFieldError(result.failure, fields);
            if (!error) {
              this.gone.set(
                result.failure === 'garden-unavailable' ? 'gardenUnavailable' : 'spaceUnavailable',
              );
            }
            return error;
          } catch {
            this.failed.set(true);
            return undefined;
          } finally {
            this.dialog.disableClose = false;
          }
        },
        onInvalid: () => this.fieldsView().focusFirstInvalid(),
      },
    },
  );
}
