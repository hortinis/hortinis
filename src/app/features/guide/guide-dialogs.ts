import { inject, Service } from '@angular/core';
import { MatDialog, type MatDialogConfig } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device } from '../../utils/device';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { closeOnBack } from './close-watcher';
import { type GrowingGuideData } from './growing-guide';

/**
 * Opens the growing guide, loaded on demand: full screen on a phone, a sheet on the right of a
 * larger screen. It opens above any form or page and closes back to it.
 */
@Service()
export class GuideDialogs {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);

  /** Resolves once the guide is closed; focus is then back on what opened it. */
  async open(planting: Omit<GrowingGuideData, 'wide'>): Promise<void> {
    const wide = this.device.wide();
    const config: MatDialogConfig<GrowingGuideData> = {
      ...sheetDialogConfig(wide, { ...planting, wide }),
      autoFocus: '#guide-name',
      ariaLabelledBy: 'guide-title guide-name',
      ...(wide
        ? {
            panelClass: ['hortinis-dialog', 'hortinis-side-sheet'],
            width: '720px',
            maxWidth: '100vw',
            height: '100%',
            maxHeight: '100%',
            position: { top: '0', right: '0' },
          }
        : {}),
    };
    const { GrowingGuide: component } = await import('./growing-guide');
    const ref = this.dialog.open(component, config);
    const stopWatching = closeOnBack(() => ref.close());
    await firstValueFrom(ref.afterClosed());
    stopWatching();
  }
}
