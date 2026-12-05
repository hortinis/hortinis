import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { AppLanguage } from '../../localization/app-language';

export interface DeleteGardenData {
  readonly name: string;
}

/** Asks before deleting a garden that is in use. Closes with `true` when the user confirms. */
@Component({
  imports: [MatButton, MatDialogModule],
  selector: 'hortinis-delete-garden',
  templateUrl: './delete-garden.html',
})
export class DeleteGarden {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<DeleteGardenData>(MAT_DIALOG_DATA);
}
