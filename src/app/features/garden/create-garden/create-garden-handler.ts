import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { type Garden } from '../../garden';
import { CreateGarden, type CreateGardenResult } from './create-garden';

@Service()
export class CreateGardenHandler {
  private readonly dialog = inject(MatDialog);

  /** Opens the create-garden dialog and resolves with the new garden, or `undefined` if cancelled. */
  public async createGarden(): Promise<Garden | undefined> {
    const dialogRef = this.dialog.open<CreateGarden, undefined, CreateGardenResult>(CreateGarden, {
      panelClass: 'hortinis-dialog',
    });
    const result = await firstValueFrom(dialogRef.afterClosed());
    return result?.type === 'success' ? result.garden : undefined;
  }
}
