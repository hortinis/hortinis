import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device } from '../../utils/device';
import { sheetDialogConfig, shortDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type GardenSizeData, type GardenSizeResult } from './garden-size';
import { type PlaceSpaceData, type PlaceSpaceResult } from './place-space';
import { type SpaceSheetData, type SpaceSheetResult } from './space-sheet';

/**
 * Opens the Plan page's dialogs, loaded on demand. Each returns focus to what opened it when
 * it closes.
 */
@Service()
export class PlanDialogs {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);

  /** What a space holds, in a phone sheet. */
  async space(data: SpaceSheetData): Promise<SpaceSheetResult> {
    const { SpaceSheet: component } = await import('./space-sheet');
    const config = { ...shortDialogConfig(false, data), autoFocus: '[data-focus="space"]' };
    const ref = this.dialog.open<InstanceType<typeof component>, SpaceSheetData, SpaceSheetResult>(
      component,
      { ...config, ariaLabelledBy: 'space-sheet-heading' },
    );
    return firstValueFrom(ref.afterClosed());
  }

  /** Garden size; resolves `true` once saved. */
  async size(data: GardenSizeData): Promise<boolean> {
    const { GardenSize: component } = await import('./garden-size');
    const ref = this.dialog.open<InstanceType<typeof component>, GardenSizeData, GardenSizeResult>(
      component,
      shortDialogConfig(this.device.wide(), data),
    );
    return (await firstValueFrom(ref.afterClosed())) === 'saved';
  }

  /** Place a space, full screen on a phone. */
  async place(data: PlaceSpaceData): Promise<PlaceSpaceResult> {
    const { PlaceSpace: component } = await import('./place-space');
    const ref = this.dialog.open<InstanceType<typeof component>, PlaceSpaceData, PlaceSpaceResult>(
      component,
      { ...sheetDialogConfig(false, data), autoFocus: 'first-heading' },
    );
    return firstValueFrom(ref.afterClosed());
  }
}
