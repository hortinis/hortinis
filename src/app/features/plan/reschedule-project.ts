import { Component, computed, inject, signal, viewChild } from '@angular/core';
import {
  disabled,
  form,
  FormField,
  FormRoot,
  schema,
  validate,
  type ValidationError,
} from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CropProject, type ProjectView, type ProjectWindow } from '../crop-project';
import { CropProjectService } from './crop-project-service';
import { projectName, windowText } from './project-text';
import { WindowDateField } from './window-date-field';

export interface RescheduleProjectData {
  readonly gardenId: HortinisUuid;
  readonly view: ProjectView;
}

interface WindowModel {
  start: LocalDate | null;
  end: LocalDate | null;
  noDate: boolean;
}

/**
 * Reschedule: a new window, or No date yet. The window it had stays on the project as an
 * earlier window; the same window closes without writing.
 */
@Component({
  imports: [FormField, FormRoot, MatButton, MatCheckbox, MatDialogModule, MatIcon, WindowDateField],
  selector: 'hortinis-reschedule-project',
  styleUrl: './reschedule-project.scss',
  templateUrl: './reschedule-project.html',
})
export class RescheduleProject {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<RescheduleProjectData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<RescheduleProject, CropProject>>(MatDialogRef);
  private readonly projects = inject(CropProjectService);
  private readonly today = inject(Today).date;
  private readonly startField = viewChild<WindowDateField>('startField');
  private readonly endField = viewChild<WindowDateField>('endField');

  protected readonly project = this.data.view.project;
  protected readonly name = projectName(this.project, this.language);
  protected readonly now = computed(() =>
    windowText(this.project.window, this.language, this.today()),
  );
  protected readonly failed = signal(false);
  protected readonly gone = signal(false);

  protected readonly model = signal<WindowModel>({
    start: this.project.window?.start ?? null,
    end: this.project.window?.end ?? null,
    noDate: !this.project.window,
  });
  protected readonly windowForm = form(
    this.model,
    schema<WindowModel>((window) => {
      disabled(window.start, { when: ({ valueOf }) => valueOf(window.noDate) });
      disabled(window.end, { when: ({ valueOf }) => valueOf(window.noDate) });
      validate(window.start, ({ value }) =>
        value()
          ? undefined
          : { kind: 'start-missing', message: this.language.text('windowStartMissing') },
      );
      validate(window.end, ({ value, valueOf }) => {
        const end = value();
        const start = valueOf(window.start);
        if (!end) {
          return { kind: 'end-missing', message: this.language.text('windowEndMissing') };
        }
        return start && end < start
          ? { kind: 'window-reversed', message: this.language.text('windowReversed') }
          : undefined;
      });
    }),
    {
      submission: {
        action: async (fields): Promise<ValidationError.WithOptionalFieldTree | undefined> => {
          const window = this.window();
          const current = this.project.window;
          if (window?.start === current?.start && window?.end === current?.end) {
            this.dialogRef.close();
            return undefined;
          }
          this.failed.set(false);
          this.dialogRef.disableClose = true;
          try {
            const result = await this.projects.reschedule(
              this.data.gardenId,
              this.project.id,
              window,
            );
            if (result.ok) {
              this.dialogRef.close(result.value);
            } else if (result.failure === 'window-reversed') {
              return {
                kind: result.failure,
                fieldTree: fields.end,
                message: this.language.text('windowReversed'),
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
        onInvalid: () => {
          if (this.windowForm.start().invalid()) {
            this.startField()?.focus();
          } else {
            this.endField()?.focus();
          }
        },
      },
    },
  );

  private window(): ProjectWindow | undefined {
    const { start, end, noDate } = this.model();
    return !noDate && start && end ? { start, end } : undefined;
  }
}
