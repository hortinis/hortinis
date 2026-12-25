import { inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { Device, phoneDialogTop } from '../../utils/device';
import { type CropProject } from '../crop-project';
import { CropProjectService } from '../plan/crop-project-service';
import { secondProjectText } from '../plan/project-text';
import { type Planting, type PlantingUsage } from '../planting';
import { type Space } from '../space';
import { type AddPlanting, type AddPlantingData } from './add-planting';
import {
  type ClearPlanting,
  type ClearPlantingData,
  type ClearPlantingResult,
} from './clear-planting';
import {
  type ChangePlanting,
  type ChangePlantingData,
  type ChangePlantingResult,
} from './change-planting';
import { plantingText } from './planting-form/planting-model';
import { sheetDialogConfig, shortDialogConfig } from './planting-form/sheet-dialog';
import { PlantingService } from './planting-service';
import { type RemovePlanting, type RemovePlantingData } from './remove-planting';

/** How long a plain message stays, in milliseconds. */
const messageDuration = 5000;

/** How long a message with Undo stays, in milliseconds. */
const undoDuration = 6000;

/**
 * Adding, changing and removing a planting from any page, with the same dialogs and
 * messages. Dialogs load on demand, so the pages that open them do not carry the form code.
 */
@Service()
export class PlantingDialogs {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);
  private readonly snackBar = inject(MatSnackBar);
  private readonly language = inject(AppLanguage);
  private readonly plantings = inject(PlantingService);
  private readonly projects = inject(CropProjectService);

  /** Opens Add a planting for a space and resolves with the new planting, if any. */
  async add(space: Space): Promise<Planting | undefined> {
    const { AddPlanting: component } = await import('./add-planting');
    const dialog = this.dialog.open<AddPlanting, AddPlantingData, Planting>(
      component,
      sheetDialogConfig(this.device.wide(), { space }),
    );
    return firstValueFrom(dialog.afterClosed());
  }

  /**
   * Opens Change planting for a planting in the space named `spaceName`. A planting moved to
   * another space is announced with the name of that space; the page that opened it stays
   * where it is.
   */
  async change(planting: Planting, spaceName: string): Promise<Planting | undefined> {
    const { ChangePlanting: component } = await import('./change-planting');
    const dialog = this.dialog.open<ChangePlanting, ChangePlantingData, ChangePlantingResult>(
      component,
      sheetDialogConfig(this.device.wide(), { planting, spaceName }),
    );
    const result = await firstValueFrom(dialog.afterClosed());
    if (result && result.planting.spaceId !== planting.spaceId && result.spaceName) {
      this.message(
        this.language.text('plantingMoved', {
          name: plantingText(result.planting, this.language.language()),
          space: result.spaceName,
        }),
      );
    }
    return result?.planting;
  }

  /**
   * Removes a planting at once when only its Sown or Planted entry goes with it, and after a
   * confirmation when history entries or tasks do. The crop project it was recorded from opens
   * again; a second project that plans the rest of it stays, and the message says so unless it is
   * done too. Resolves with whether it was removed.
   */
  async remove(planting: Planting): Promise<boolean> {
    const name = plantingText(planting, this.language.language());
    let usage: PlantingUsage;
    try {
      usage = await this.plantings.usage(planting.id);
    } catch {
      this.message(this.language.text('plantingRemoveFailed'));
      return false;
    }
    let second: CropProject | undefined;
    try {
      second = await this.projects.remainderOfPlanting(planting.gardenId, planting.id);
    } catch {
      // It only adds a sentence to the message; the planting can be removed without it.
    }
    if (usage.historyEntries > 0 || usage.openTasks > 0) {
      const { RemovePlanting: component } = await import('./remove-planting');
      const dialog = this.dialog.open<RemovePlanting, RemovePlantingData, boolean>(component, {
        data: { name, text: this.usageText(usage) },
        panelClass: 'hortinis-dialog',
        position: this.device.wide() ? undefined : { top: phoneDialogTop },
      });
      if (!(await firstValueFrom(dialog.afterClosed()))) {
        return false;
      }
    }
    let removed = false;
    try {
      const result = await this.plantings.remove(planting.id);
      // A planting another tab already removed is gone all the same.
      removed = result.ok || result.failure === 'planting-unavailable';
    } catch {
      // Nothing was removed, as the message says.
    }
    this.message(
      removed && second && !second.recorded
        ? `${this.language.text('plantingRemovedShort')} ${secondProjectText(second, this.language)}`
        : this.language.text(removed ? 'plantingRemoved' : 'plantingRemoveFailed', { name }),
    );
    return removed;
  }

  /**
   * Clears a finished planting, or changes the day it was cleared, and says which crop
   * projects this made ready. Undo puts it back as it was; `undone` runs once it is.
   */
  async clear(
    planting: Planting,
    spaceName: string,
    undone?: () => void,
  ): Promise<ClearPlantingResult | undefined> {
    let openTasks = 0;
    try {
      openTasks = (await this.plantings.usage(planting.id)).openTasks;
    } catch {
      // The count is a hint only; the sheet works without it.
    }
    const { ClearPlanting: component } = await import('./clear-planting');
    const dialog = this.dialog.open<ClearPlanting, ClearPlantingData, ClearPlantingResult>(
      component,
      {
        ...shortDialogConfig(this.device.wide(), { planting, spaceName, openTasks }),
        width: this.device.wide() ? '560px' : '100vw',
      },
    );
    const result = await firstValueFrom(dialog.afterClosed());
    if (!result) {
      return undefined;
    }
    const language = this.language.language();
    const crop = plantingText(planting, language);
    const ready = result.ready.map((project) => plantingText(project, language));
    const text = ready.length
      ? this.language.text(
          this.language.plural(ready.length, 'clearedReadyOne', 'clearedReadyOther'),
          {
            crop,
            project: new Intl.ListFormat(language, { type: 'conjunction' }).format(ready),
          },
        )
      : this.language.text('clearedSnack', { crop });
    const message = this.snackBar.open(text, this.language.text('undo'), {
      duration: undoDuration,
      panelClass: 'hortinis-snackbar',
    });
    message.onAction().subscribe(() => {
      void (async () => {
        const previous = planting.cleared;
        const undo = previous
          ? await this.plantings.clear(planting.id, previous)
          : await this.plantings.unclear(planting.id);
        if (undo.ok) {
          undone?.();
        } else {
          this.message(this.language.text('undoFailed'));
        }
      })();
    });
    return result;
  }

  /** "Its 3 history entries and 1 task will be removed too." */
  private usageText({ historyEntries, openTasks }: PlantingUsage): string {
    const text = this.language;
    if (historyEntries + openTasks === 1) {
      return text.text(historyEntries ? 'removeOneEntry' : 'removeOneTask');
    }
    const entries = text.text(
      text.plural(historyEntries, 'historyEntryCountOne', 'historyEntryCountOther'),
      { count: text.number(historyEntries) },
    );
    const tasks = text.text(text.plural(openTasks, 'taskCountOne', 'taskCountOther'), {
      count: text.number(openTasks),
    });
    const items =
      historyEntries && openTasks
        ? text.text('bothItems', { first: entries, second: tasks })
        : historyEntries
          ? entries
          : tasks;
    return text.text('removeItems', { items });
  }

  private message(text: string): void {
    this.snackBar.open(text, undefined, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }
}
