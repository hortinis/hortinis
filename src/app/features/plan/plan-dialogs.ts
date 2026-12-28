import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device } from '../../utils/device';
import { sheetDialogConfig, shortDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type GardenSizeData, type GardenSizeResult } from './garden-size';
import { type LastFrostData, type LastFrostResult } from './last-frost';
import { type PlaceSpaceData, type PlaceSpaceResult } from './place-space';
import { type SpaceSheetData, type SpaceSheetResult } from './space-sheet';
import { type SunSheetData } from './sun-sheet';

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

  /** Last spring frost, by hand or looked up; resolves `true` once saved or removed. */
  async lastFrost(data: LastFrostData): Promise<boolean> {
    const { LastFrost: component } = await import('./last-frost');
    const wide = this.device.wide();
    const config = { ...sheetDialogConfig(wide, data), autoFocus: 'first-heading' };
    const ref = this.dialog.open<InstanceType<typeof component>, LastFrostData, LastFrostResult>(
      component,
      wide ? { ...config, width: '560px' } : config,
    );
    return (await firstValueFrom(ref.afterClosed())) === 'saved';
  }

  /** The sun of every space, each saved at once. */
  async sun(gardenId: HortinisUuid): Promise<void> {
    const { SunSheet: component } = await import('./sun-sheet');
    const ref = this.dialog.open<InstanceType<typeof component>, SunSheetData>(component, {
      ...sheetDialogConfig(this.device.wide(), { gardenId }),
      autoFocus: 'first-heading',
    });
    await firstValueFrom(ref.afterClosed());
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
