import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { AppLanguage } from '../../localization/app-language';

export interface RemovePlantingData {
  readonly name: string;
  readonly text: string;
}

/** Asks before removing a planting with history or tasks. Closes with `true` to remove it. */
@Component({
  imports: [MatButton, MatDialogModule],
  selector: 'hortinis-remove-planting',
  styleUrl: './remove-planting.scss',
  templateUrl: './remove-planting.html',
})
export class RemovePlanting {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<RemovePlantingData>(MAT_DIALOG_DATA);
}
