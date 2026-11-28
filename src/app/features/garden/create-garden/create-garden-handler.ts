import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { type Garden } from '../../garden';
import { CreateGarden, type CreateGardenData, type CreateGardenResult } from './create-garden';

@Service()
export class CreateGardenHandler {
  private readonly dialog = inject(MatDialog);

  /** Opens the create-garden dialog and resolves with the new garden, or `undefined` if cancelled. */
  public async createGarden(initial: boolean): Promise<Garden | undefined> {
    const dialogRef = this.dialog.open<CreateGarden, CreateGardenData, CreateGardenResult>(
      CreateGarden,
      {
        panelClass: 'hortinis-dialog',
        data: { initialConfiguration: initial },
      },
    );
    const result = await firstValueFrom(dialogRef.afterClosed());
    return result?.type === 'success' ? result.garden : undefined;
  }
}
