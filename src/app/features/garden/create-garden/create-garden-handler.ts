import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device } from '../../../utils/device';
import { type Garden } from '../../garden';
import { type CreateGarden, type CreateGardenResult } from './create-garden';

@Service()
export class CreateGardenHandler {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);

  /** Opens the create-garden dialog and resolves with the new garden, or `undefined` if cancelled. */
  public async createGarden(): Promise<Garden | undefined> {
    // Loaded on demand so the start page does not carry the form code.
    const { CreateGarden: dialog } = await import('./create-garden');
    const dialogRef = this.dialog.open<CreateGarden, undefined, CreateGardenResult>(dialog, {
      panelClass: 'hortinis-dialog',
      // Near the top on a phone, so the on-screen keyboard leaves the field visible.
      position: this.device.wide() ? undefined : { top: '40px' },
    });
    const result = await firstValueFrom(dialogRef.afterClosed());
    return result?.type === 'success' ? result.garden : undefined;
  }
}
