import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { form, FormRoot } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { Today } from '../../utils/today';
import { GuideDialogs } from '../guide/guide-dialogs';
import { type Planting } from '../planting';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { CropCatalog } from './crop-catalog';
import { PlantingFields } from './planting-form/planting-fields';
import {
  plantingFieldError,
  plantingInput,
  plantingModel,
  plantingSchema,
} from './planting-form/planting-model';
import { PlantingService } from './planting-service';

export interface ChangePlantingData {
  readonly planting: Planting;
  /** The name of the planting's space, offered alone until the garden's spaces are read. */
  readonly spaceName: string;
}

/** The changed planting with the name of its space, which may be a new one. */
export interface ChangePlantingResult {
  readonly planting: Planting;
  readonly spaceName: string;
}

/** Dialog that changes a planting's crop, variety, Sown or Planted, date, amount or space. */
@Component({
  imports: [FormRoot, MatButton, MatDialogModule, MatIcon, MatIconButton, PlantingFields],
  selector: 'hortinis-change-planting',
  styleUrl: './add-planting.scss',
  templateUrl: './change-planting.html',
})
export class ChangePlanting {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly guides = inject(GuideDialogs);

  private readonly data = inject<ChangePlantingData>(MAT_DIALOG_DATA);
  private readonly dialog =
    inject<MatDialogRef<ChangePlanting, ChangePlantingResult>>(MatDialogRef);
  private readonly plantings = inject(PlantingService);
  private readonly today = inject(Today).date;
  private readonly fieldsView = viewChild.required(PlantingFields);

  private readonly catalog = inject(CropCatalog).crops();
  protected readonly catalogState = computed(() =>
    this.catalog.hasValue() ? this.catalog.value() : undefined,
  );
  private readonly spacesResource = inject(SpaceService).spaces(() => this.data.planting.gardenId);
  /** The garden's spaces, or the planting's own space alone while they load or after a failed read. */
  protected readonly spaces = computed<readonly Space[]>(() => {
    const spaces = this.spacesResource.hasValue() ? this.spacesResource.value() : undefined;
    const { planting, spaceName } = this.data;
    return spaces?.length
      ? spaces
      : [{ id: planting.spaceId, gardenId: planting.gardenId, name: spaceName }];
  });

  protected readonly failed = signal(false);
  /** The garden or the planting is gone: changing cannot succeed, so only Close remains. */
  protected readonly gone = signal<'gardenUnavailable' | 'plantingUnavailable' | null>(null);
  /** The chosen space was deleted meanwhile; another one can still be chosen. */
  protected readonly spaceGone = signal(false);

  private readonly model = signal(plantingModel(this.data.planting, this.language.language()));
  /** A cleared planting starts on or before its cleared day. */
  protected readonly cleared = this.data.planting.cleared;
  protected readonly plantingForm = form(
    this.model,
    plantingSchema(this.today, this.language.language, this.cleared),
    {
      submission: {
        action: async (fields) => {
          this.failed.set(false);
          this.spaceGone.set(false);
          this.dialog.disableClose = true;
          try {
            const result = await this.plantings.change(
              this.data.planting.id,
              plantingInput(this.model(), this.language.language()),
            );
            if (result.ok) {
              const planting = result.value;
              const space = this.spaces().find(({ id }) => id === planting.spaceId);
              this.dialog.close({ planting, spaceName: space?.name ?? '' });
              return undefined;
            }
            if (result.failure === 'space-unavailable') {
              this.spaceGone.set(true);
              return undefined;
            }
            const error = plantingFieldError(result.failure, fields);
            if (!error) {
              this.gone.set(
                result.failure === 'garden-unavailable'
                  ? 'gardenUnavailable'
                  : 'plantingUnavailable',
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
