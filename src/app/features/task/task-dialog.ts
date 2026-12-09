import { Component, computed, inject, type Signal } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { AppLanguage } from '../../localization/app-language';
import { type GardenPlanting } from '../planting';
import { type Space } from '../space';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { SuggestionService } from '../suggestion/suggestion-service';
import { taskWhy } from '../suggestion/why-task';
import { type Task } from '../task';
import { type SaveTask, TaskForm } from './task-form';

export interface TaskDialogData {
  /** The task to change, or `undefined` to add one. */
  readonly task?: Task;
  /** Signals, so the open form follows the live lists. */
  readonly spaces: Signal<readonly Space[]>;
  readonly plantings: Signal<readonly GardenPlanting[]>;
  readonly save: SaveTask;
}

/** `saved` after a successful save; `delete` when the gardener chose Delete. */
export type TaskDialogResult = 'saved' | 'delete';

/** Add a task and Change task on a phone: a small dialog placed high, above the keyboard. */
@Component({
  imports: [MatDialogContent, MatDialogTitle, TaskForm],
  selector: 'hortinis-task-dialog',
  styleUrl: './task-dialog.scss',
  templateUrl: './task-dialog.html',
})
export class TaskDialog {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<TaskDialogData>(MAT_DIALOG_DATA);
  private readonly dialog = inject<MatDialogRef<TaskDialog, TaskDialogResult>>(MatDialogRef);

  private readonly suggestion = inject(SuggestionService).taskSuggestion(
    () => this.data.task?.gardenId,
    () => this.data.task?.id,
  );
  // Read for the plant the copy was saved for, so only a catalog change differs from it.
  private readonly liveEvidence = inject(CatalogEvidenceService).evidence(() =>
    this.suggestion.hasValue() ? this.suggestion.value()?.evidence?.planting : undefined,
  );
  /** Why this task, for a task made from a suggestion. */
  protected readonly why = computed(() => taskWhy(this.suggestion, this.liveEvidence));

  /** Saves through the page; Escape and the backdrop wait while the task is written. */
  protected readonly save: SaveTask = async (input) => {
    this.dialog.disableClose = true;
    try {
      const result = await this.data.save(input);
      if (result.ok) {
        this.dialog.close('saved');
      }
      return result;
    } finally {
      this.dialog.disableClose = false;
    }
  };

  protected close(result?: TaskDialogResult): void {
    this.dialog.close(result);
  }
}
