import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device, phoneDialogTop } from '../../../utils/device';
import { StorageProtection } from '../../app-shell/storage-protection';
import { type Garden } from '../../garden';
import { CurrentGarden } from '../current-garden';
import { type CreateGarden, type CreateGardenData, type CreateGardenResult } from './create-garden';

@Service()
export class CreateGardenHandler {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);
  private readonly gardens = inject(CurrentGarden).list;
  private readonly storage = inject(StorageProtection);

  /**
   * Opens the create-garden dialog and resolves with the new garden, or `undefined` if cancelled.
   * The first garden is what the browser is asked to protect.
   */
  public async createGarden(): Promise<Garden | undefined> {
    // Loaded on demand so the start page does not carry the form code.
    const { CreateGarden: dialog } = await import('./create-garden');
    const first = this.gardens()?.length === 0;
    const dialogRef = this.dialog.open<CreateGarden, CreateGardenData, CreateGardenResult>(dialog, {
      data: { storageQuestion: first && this.storage.asksGardener },
      panelClass: 'hortinis-dialog',
      position: this.device.wide() ? undefined : { top: phoneDialogTop },
    });
    const result = await firstValueFrom(dialogRef.afterClosed());
    if (result && first) {
      void this.storage.protect();
    }
    return result?.garden;
  }
}
