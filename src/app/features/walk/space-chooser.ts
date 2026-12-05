import { Component, inject, type Signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatDivider } from '@angular/material/divider';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Space } from '../space';

/** Live values from the walk, so the open sheet follows changes. */
export interface SpaceChooserData {
  readonly gardenName: Signal<string>;
  readonly spaces: Signal<readonly Space[]>;
  readonly currentId: Signal<HortinisUuid | undefined>;
}

/** The chosen space, or `'add'` to add one. Dismissing the sheet returns `undefined`. */
export type SpaceChooserResult = Space | 'add';

/** Phone bottom sheet listing a garden's spaces in walk order. */
@Component({
  imports: [MatButton, MatDivider, MatIcon],
  selector: 'hortinis-space-chooser',
  styleUrl: './space-chooser.scss',
  templateUrl: './space-chooser.html',
})
export class SpaceChooser {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<SpaceChooserData>(MAT_BOTTOM_SHEET_DATA);

  private readonly sheet =
    inject<MatBottomSheetRef<SpaceChooser, SpaceChooserResult>>(MatBottomSheetRef);

  protected choose(result: SpaceChooserResult): void {
    this.sheet.dismiss(result);
  }
}
