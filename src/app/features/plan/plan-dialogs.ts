import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device } from '../../utils/device';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type GardenSizeData, type GardenSizeResult } from './garden-size';
import { type PlaceSpaceData, type PlaceSpaceResult } from './place-space';
import { type SpaceSheetData, type SpaceSheetResult } from './space-sheet';

/** A short sheet at the bottom of a phone screen, a small dialog on a larger one. */
function shortConfig<D>(wide: boolean, data: D) {
  return {
    data,
    autoFocus: 'first-heading',
    panelClass: wide ? 'hortinis-dialog' : ['hortinis-dialog', 'hortinis-bottom-dialog'],
    width: wide ? '480px' : '100vw',
    maxWidth: wide ? undefined : '100vw',
    maxHeight: 'calc(100dvh - 48px)',
    position: wide ? undefined : { bottom: '0' },
  };
}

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
    const config = { ...shortConfig(false, data), autoFocus: '[data-focus="space"]' };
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
      shortConfig(this.device.wide(), data),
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
