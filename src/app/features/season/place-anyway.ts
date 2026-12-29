import { Component, inject } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type SeasonWhy } from './season-why-text';

/** The crop's needs in a sentence, and every space with its problems. */
export type PlaceAnywayData = ReturnType<SeasonWhy['anyway']>;

/**
 * Every space of the garden with its problems, for a crop that fits none. One tap places it and
 * closes with the space's ID; Back leaves it empty.
 */
@Component({
  imports: [MatButton, MatDialogModule, MatIcon, MatIconButton],
  selector: 'hortinis-place-anyway',
  styleUrl: './place-anyway.scss',
  templateUrl: './place-anyway.html',
})
export class PlaceAnyway {
  protected readonly language = inject(AppLanguage);
  protected readonly wide = inject(Device).wide;
  protected readonly data = inject<PlaceAnywayData>(MAT_DIALOG_DATA);
}
