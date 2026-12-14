import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { AppLanguage } from '../../localization/app-language';
import { type GardenSize } from '../garden';
import { PlantingService } from '../planting/planting-service';
import { type PlanSpace } from './garden-plan';
import { SpaceDetail } from './space-detail';

export interface SpaceSheetData {
  readonly space: PlanSpace;
  readonly size?: GardenSize;
}

/** What the gardener chose: place the space on the plan, or open it in the walk. */
export type SpaceSheetResult = 'place' | 'walk' | undefined;

/** What a space holds, in a sheet at the bottom of a phone screen. */
@Component({
  imports: [MatDialogModule, SpaceDetail],
  selector: 'hortinis-space-sheet',
  styleUrl: './space-sheet.scss',
  template: `
    <mat-dialog-content class="body">
      <hortinis-space-detail
        headingId="space-sheet-heading"
        [space]="data.space"
        [size]="data.size"
        [plantings]="plantings.hasValue() ? plantings.value() : undefined"
        (place)="close('place')"
        (openWalk)="close('walk')"
      />
      @if (plantings.error()) {
        <p class="failed" role="alert">{{ language.text('spaceWorkFailed') }}</p>
      }
    </mat-dialog-content>
  `,
})
export class SpaceSheet {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<SpaceSheetData>(MAT_DIALOG_DATA);
  private readonly dialog = inject<MatDialogRef<SpaceSheet, SpaceSheetResult>>(MatDialogRef);

  protected readonly plantings = inject(PlantingService).plantings(() => this.data.space.id);

  protected close(result: SpaceSheetResult): void {
    this.dialog.close(result);
  }
}
