import { Component, inject } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { SpaceService } from '../space/space-service';
import { SunField } from './sun-field';
import { SunSaving } from './sun-saving';

export interface SunSheetData {
  readonly gardenId: HortinisUuid;
}

/**
 * The sun of every space of a garden, each saved as soon as it is chosen. Full screen on a
 * phone, a dialog on a larger screen.
 */
@Component({
  imports: [MatButton, MatDialogModule, MatIcon, MatIconButton, SunField],
  selector: 'hortinis-sun-sheet',
  styleUrl: './sun-sheet.scss',
  templateUrl: './sun-sheet.html',
})
export class SunSheet {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly data = inject<SunSheetData>(MAT_DIALOG_DATA);
  protected readonly spaces = inject(SpaceService).spaces(() => this.data.gardenId);
  protected readonly saving = inject(SunSaving);

  constructor() {
    this.saving.forget();
  }
}
