import { Component, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormField, FormRoot, form } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';

export interface AddSpaceData {
  readonly gardenId: HortinisUuid;
}

/** Dialog that adds a space to a garden and closes with the new space. */
@Component({
  imports: [
    FormField,
    FormRoot,
    MatButton,
    MatDialogModule,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
  ],
  selector: 'hortinis-add-space',
  styleUrl: './add-space.scss',
  templateUrl: './add-space.html',
})
export class AddSpace {
  protected readonly language = inject(AppLanguage);

  private readonly dialog = inject<MatDialogRef<AddSpace, Space>>(MatDialogRef);
  private readonly data = inject<AddSpaceData>(MAT_DIALOG_DATA);
  private readonly spaces = inject(SpaceService);
  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('nameInput');

  protected readonly failed = signal(false);
  /** The garden was deleted or disabled: adding cannot succeed, so only Close remains. */
  protected readonly gardenGone = signal(false);

  private readonly model = signal({ name: '' });
  protected readonly spaceForm = form(this.model, {
    submission: {
      action: async (fields) => {
        this.failed.set(false);
        // Escape and the backdrop cannot dismiss the dialog while the space is being saved.
        this.dialog.disableClose = true;
        try {
          const result = await this.spaces.createSpace(this.data.gardenId, {
            name: fields.name().value(),
          });
          if (result.ok) {
            this.dialog.close(result.value);
            return undefined;
          }
          if (result.failure === 'garden-unavailable') {
            this.gardenGone.set(true);
            return undefined;
          }
          this.nameInput().nativeElement.focus();
          return { kind: result.failure, fieldTree: fields.name };
        } catch {
          this.failed.set(true);
          return undefined;
        } finally {
          this.dialog.disableClose = false;
        }
      },
    },
  });
}
