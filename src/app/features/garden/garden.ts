import { Component, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { Device, phoneDialogTop } from '../../utils/device';
import { type Garden as GardenModel } from '../garden';
import { SpaceService } from '../space/space-service';
import { TaskService } from '../task/task-service';
import { CreateGardenHandler } from './create-garden/create-garden-handler';
import { DeleteGarden, type DeleteGardenData } from './delete-garden';
import { GardenService } from './garden-service';

@Component({
  imports: [MatButton, MatIcon, MatIconButton],
  selector: 'hortinis-garden',
  styleUrl: './garden.scss',
  templateUrl: './garden.html',
})
export class Garden {
  protected readonly language = inject(AppLanguage);

  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly gardenService = inject(GardenService);
  private readonly spaceService = inject(SpaceService);
  private readonly taskService = inject(TaskService);
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected readonly gardens = this.gardenService.enabledGardens();
  protected readonly deletionFailed = signal(false);
  /** Ignores a second delete click while one is running, so one garden opens one dialog. */
  private deleting = false;

  protected async createGarden(): Promise<void> {
    await this.createGardenHandler.createGarden();
  }

  /**
   * Deletes a garden. A garden in use is deleted only after the user confirms; an empty one is
   * deleted at once. A garden is in use when it has a space or a task, open or done: plantings
   * and logged work always have a space, and a Done entry always belongs to a task. Focus then moves to the heading, since the
   * garden's button is gone.
   */
  protected async deleteGarden(garden: GardenModel): Promise<void> {
    if (this.deleting) {
      return;
    }
    this.deleting = true;
    this.deletionFailed.set(false);
    try {
      const inUse =
        (await this.spaceService.hasSpaces(garden.id)) ||
        (await this.taskService.hasTasks(garden.id));
      if (inUse && !(await this.confirm(garden))) {
        return;
      }
      const result = await this.gardenService.deleteGarden(garden.id);
      this.deletionFailed.set(!result.ok);
      this.heading().nativeElement.focus();
    } catch {
      this.deletionFailed.set(true);
    } finally {
      this.deleting = false;
    }
  }

  /** Resolves once the dialog has closed and returned focus to the delete button. */
  private async confirm(garden: GardenModel): Promise<boolean> {
    const dialog = this.dialog.open<DeleteGarden, DeleteGardenData, boolean>(DeleteGarden, {
      data: { name: garden.name },
      role: 'alertdialog',
      panelClass: 'hortinis-dialog',
      position: this.device.wide() ? undefined : { top: phoneDialogTop },
    });
    return (await firstValueFrom(dialog.afterClosed())) === true;
  }
}
