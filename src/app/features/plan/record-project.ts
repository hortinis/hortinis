import { Component, computed, inject, signal } from '@angular/core';
import {
  form,
  FormField,
  FormRoot,
  schema,
  validate,
  type ValidationError,
} from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type ProjectView } from '../crop-project';
import { type Planting } from '../planting';
import { PastDateField } from '../planting/planting-form/past-date-field';
import { plantingText } from '../planting/planting-form/planting-model';
import { CropProjectService } from './crop-project-service';
import { listText, projectName, recordKey, shortDay, startIcon } from './project-text';

export interface RecordProjectData {
  readonly gardenId: HortinisUuid;
  readonly view: ProjectView;
}

/** The planting, and whether this dialog added it or the project was already recorded. */
export interface RecordProjectResult {
  readonly planting: Planting;
  readonly added: boolean;
}

/**
 * Record sowing or Record planting: the day, today or before, adds the real planting in the
 * project's space and makes the project done. Repeated taps write once.
 */
@Component({
  imports: [FormField, FormRoot, MatButton, MatDialogModule, MatIcon, PastDateField],
  selector: 'hortinis-record-project',
  styleUrl: './record-project.scss',
  templateUrl: './record-project.html',
})
export class RecordProject {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<RecordProjectData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<RecordProject, RecordProjectResult>>(MatDialogRef);
  private readonly projects = inject(CropProjectService);
  private readonly today = inject(Today).date;

  /** Generated once, so recording again never adds a second planting. */
  private readonly plantingId = generateUuidV7();
  protected readonly project = this.data.view.project;
  protected readonly sow = this.project.start === 'sown';
  protected readonly recordKey = recordKey(this.project);
  protected readonly icon = startIcon(this.project);
  protected readonly name = projectName(this.project, this.language);
  protected readonly failed = signal(false);
  protected readonly gone = signal(false);

  private readonly model = signal<{ day: LocalDate }>({ day: this.today() });
  protected readonly recordForm = form(
    this.model,
    schema<{ day: LocalDate }>((record) => {
      validate(record.day, ({ value }) =>
        value() > this.today()
          ? { kind: 'date-in-future', message: this.language.text('dateInFuture') }
          : undefined,
      );
    }),
    {
      submission: {
        action: async (fields): Promise<ValidationError.WithOptionalFieldTree | undefined> => {
          this.failed.set(false);
          this.dialogRef.disableClose = true;
          try {
            const result = await this.projects.record(
              this.data.gardenId,
              this.project.id,
              this.plantingId,
              this.model().day,
            );
            if (result.ok) {
              // Recorded already, here or in another tab, it returns that planting instead.
              this.dialogRef.close({
                planting: result.value,
                added: result.value.id === this.plantingId,
              });
            } else if (result.failure === 'date-in-future') {
              return {
                kind: result.failure,
                fieldTree: fields.day,
                message: this.language.text('dateInFuture'),
              };
            } else {
              this.gone.set(true);
            }
          } catch {
            this.failed.set(true);
          } finally {
            this.dialogRef.disableClose = false;
          }
          return undefined;
        },
      },
    },
  );

  /** The plantings it waits for that recording leaves in the space. */
  protected readonly stillThere = computed(() => {
    const wait = this.data.view.status.wait;
    if (wait.kind !== 'waiting') {
      return '';
    }
    const names = wait.plantings.map((p) => plantingText(p, this.language.language()));
    return this.language.text(
      this.language.plural(names.length, 'stillThereOne', 'stillThereOther'),
      { list: listText(names, this.language), space: this.data.view.spaceName },
    );
  });

  protected readonly summary = computed(() =>
    this.language.text(this.sow ? 'recordSummarySown' : 'recordSummaryPlanted', {
      crop: this.name,
      space: this.data.view.spaceName,
      date: shortDay(this.model().day, this.language, this.today()),
    }),
  );
}
