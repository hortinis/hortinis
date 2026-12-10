import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device } from '../../../utils/device';
import { type WorkTarget } from '../../activity';
import { sheetDialogConfig } from '../../planting/planting-form/sheet-dialog';
import { type Space } from '../../space';
import { type LogWork, type LogWorkData } from './log-work';

@Service()
export class LogWorkHandler {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);

  /**
   * Opens Log work for a space with `target` chosen in For; with `harvest`, Harvest selected
   * and "Ready to harvest?" answered Yes. Resolves with whether work was logged; a planting
   * added in the dialog stays either way.
   */
  async logWork(space: Space, target: WorkTarget, harvest = false): Promise<boolean> {
    // Loaded on demand so the walk does not carry the form code.
    const { LogWork: component } = await import('./log-work');
    const dialog = this.dialog.open<LogWork, LogWorkData, boolean>(
      component,
      sheetDialogConfig(this.device.wide(), { space, target, ...(harvest ? { harvest } : {}) }),
    );
    return (await firstValueFrom(dialog.afterClosed())) ?? false;
  }
}
