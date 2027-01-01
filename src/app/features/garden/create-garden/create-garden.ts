import { Component, inject, signal } from '@angular/core';
import { AppLanguage } from '../../../localization/app-language';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { type CreateGardenInput, type Garden } from '../../garden';
import { GardenService } from '../garden-service';
import { form, pattern, required, FormRoot, FormField } from '@angular/forms/signals';

export interface CreateGardenData {
  /** Whether the browser will then ask the gardener to allow storage. */
  readonly storageQuestion: boolean;
}

export interface CreateGardenResult {
  readonly type: 'success';
  readonly garden: Garden;
}

@Component({
  imports: [
    MatButton,
    MatFormField,
    MatIcon,
    MatInput,
    MatDialogModule,
    MatLabel,
    FormRoot,
    FormField,
    MatError,
  ],
  selector: 'hortinis-create-garden',
  styleUrl: './create-garden.scss',
  templateUrl: './create-garden.html',
})
export class CreateGarden {
  protected readonly language = inject(AppLanguage);

  private readonly dialog = inject<MatDialogRef<CreateGarden, CreateGardenResult>>(MatDialogRef);
  private readonly gardens = inject(GardenService);

  protected readonly data = inject<CreateGardenData | null>(MAT_DIALOG_DATA);
  protected readonly creationFailed = signal(false);

  private readonly gardenModel = signal({
    name: this.language.text('defaultGardenName'),
  });
  protected readonly gardenForm = form(
    this.gardenModel,
    (schema) => {
      required(schema.name);
      pattern(schema.name, /\S/);
    },
    {
      submission: {
        action: async (fields) => {
          const name = fields().value().name.trim();
          const input: CreateGardenInput = {
            name: name,
          };

          this.creationFailed.set(false);
          // Escape and the backdrop cannot dismiss the dialog while the garden is being saved.
          this.dialog.disableClose = true;
          try {
            const garden = await this.gardens.createGarden(input);

            this.dialog.close({ type: 'success', garden });
          } catch {
            this.creationFailed.set(true);
          } finally {
            this.dialog.disableClose = false;
          }
        },
      },
    },
  );
}
