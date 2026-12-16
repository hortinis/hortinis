import { Component, inject, signal } from '@angular/core';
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
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type CropProject } from '../crop-project';
import { type Planting } from '../planting';
import { PastDateField } from './planting-form/past-date-field';
import { plantingText } from './planting-form/planting-model';
import { PlantingService } from './planting-service';

export interface ClearPlantingData {
  readonly planting: Planting;
  readonly spaceName: string;
  /** Its open tasks, which leave Tasks while it is cleared. */
  readonly openTasks: number;
}

/** The day it was cleared and the crop projects that this made ready. */
export interface ClearPlantingResult {
  day: LocalDate;
  ready: CropProject[];
}

/**
 * Clear a finished planting, or change the day it was cleared: a day from its sowing or
 * planting day through today. It leaves the walk and the plan; its history stays.
 */
@Component({
  imports: [FormField, FormRoot, MatButton, MatDialogModule, MatIcon, PastDateField],
  selector: 'hortinis-clear-planting',
  styleUrl: './clear-planting.scss',
  templateUrl: './clear-planting.html',
})
export class ClearPlanting {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<ClearPlantingData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<ClearPlanting, ClearPlantingResult>>(MatDialogRef);
  private readonly plantings = inject(PlantingService);
  private readonly today = inject(Today).date;

  protected readonly planting = this.data.planting;
  protected readonly name = plantingText(this.planting, this.language.language());
  protected readonly changing = !!this.planting.cleared;
  protected readonly failed = signal(false);
  protected readonly gone = signal(false);

  private readonly model = signal<{ day: LocalDate }>({
    day: this.planting.cleared ?? this.today(),
  });
  protected readonly clearForm = form(
    this.model,
    schema<{ day: LocalDate }>((clear) => {
      validate(clear.day, ({ value }) =>
        value() < this.planting.date || value() > this.today()
          ? { kind: 'day-out-of-range', message: this.range() }
          : undefined,
      );
    }),
    {
      submission: {
        action: async (fields): Promise<ValidationError.WithOptionalFieldTree | undefined> => {
          this.failed.set(false);
          this.dialogRef.disableClose = true;
          const day = this.model().day;
          try {
            const result = await this.plantings.clear(this.planting.id, day);
            if (result.ok) {
              this.dialogRef.close({ day, ready: result.value });
            } else if (
              result.failure === 'date-in-future' ||
              result.failure === 'cleared-before-start'
            ) {
              return { kind: result.failure, fieldTree: fields.day, message: this.range() };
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

  protected started(): string {
    return this.language.text(this.planting.start === 'sown' ? 'sownOn' : 'plantedOn', {
      date: this.day(this.planting.date),
    });
  }

  protected hiddenTasks(): string {
    const count = this.data.openTasks;
    return this.language.text(
      this.language.plural(count, 'clearHidesTaskOne', 'clearHidesTaskOther'),
      { count: this.language.number(count) },
    );
  }

  /** "Choose a day from Mon 2 March (its start) to today." */
  protected range(): string {
    return this.language.text('clearDayRange', {
      date: dayText(
        this.planting.date,
        dateLocale(this.language.language()),
        this.today(),
        false,
        'short',
      ),
    });
  }

  private day(date: LocalDate): string {
    return dayText(date, dateLocale(this.language.language()), this.today());
  }
}
