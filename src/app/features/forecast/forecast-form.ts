import {
  Component,
  computed,
  type ElementRef,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { type FieldTree, FormField, FormRoot, form } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Forecast, type ForecastInputError } from '../forecast';
import { ForecastService } from './forecast-service';
import {
  dayChip,
  forecastDayList,
  parseTemperature,
  shortDay,
  temperatureInput,
  toggleSign,
} from './forecast-text.rule';
import { lastForecastDay, validateForecast } from './forecast.rule';

export interface ForecastFormData {
  readonly gardenId: HortinisUuid;
  readonly gardenName: string;
  /** The forecast to edit, prefilled; without it, a new forecast. */
  readonly forecast?: Forecast;
  /** See an example, offered for a new forecast only. */
  readonly example?: () => Promise<void>;
}

/** `saved` once the forecast is saved. */
export type ForecastFormResult = 'saved' | undefined;

type FormError = ForecastInputError | 'not-a-number';

interface FormModel {
  date: string;
  low: string;
  high: string;
}

interface FieldError {
  field: keyof FormModel;
  kind: FormError;
}

const errorFields: Record<ForecastInputError, keyof FormModel> = {
  'date-out-of-range': 'date',
  'low-missing': 'low',
  'high-missing': 'high',
  'high-below-low': 'high',
};

const errorKeys: Record<FormError, MessageKey> = {
  'date-out-of-range': 'forecastDayError',
  'low-missing': 'forecastLowMissing',
  'high-missing': 'forecastHighMissing',
  'high-below-low': 'forecastHighBelowLow',
  'not-a-number': 'forecastNotANumber',
};

/**
 * Enter or Edit forecast: a day from today through today + 7, then the low and high in °C,
 * each with a ± key, as phone decimal keypads may have no minus key. A short sheet on a phone,
 * a 600 px dialog on a larger screen.
 */
@Component({
  imports: [
    FormField,
    FormRoot,
    MatButton,
    MatDialogModule,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatSuffix,
  ],
  selector: 'hortinis-forecast-form',
  styleUrl: './forecast-form.scss',
  templateUrl: './forecast-form.html',
})
export class ForecastForm {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<ForecastFormData>(MAT_DIALOG_DATA);

  private readonly dialog = inject<MatDialogRef<ForecastForm, ForecastFormResult>>(MatDialogRef);
  private readonly service = inject(ForecastService);
  private readonly today = inject(Today).date;
  private readonly dayButtons = viewChildren<ElementRef<HTMLButtonElement>>('dayButton');
  private readonly lowInput = viewChild.required<ElementRef<HTMLInputElement>>('lowInput');
  private readonly highInput = viewChild.required<ElementRef<HTMLInputElement>>('highInput');

  protected readonly days = computed(() => forecastDayList(this.today()));
  protected readonly failed = signal(false);
  /** A save is under way; a second tap waits for it. */
  private saving = false;

  private readonly model = signal(this.initialModel());
  protected readonly forecastForm = form(this.model, {
    submission: { action: async (fields) => this.submit(fields) },
  });

  protected readonly dayError = computed(() =>
    this.forecastForm.date().errors().length
      ? this.language.text('forecastDayError', {
          date: shortDay(lastForecastDay(this.today()), this.language.language()),
        })
      : undefined,
  );

  protected chip(day: LocalDate, index: number): { weekday: string; day: string } {
    const { weekday, day: date } = dayChip(day, this.language.language());
    if (index === 0) {
      return { weekday: this.language.text('forecastTodayChip'), day: date };
    }
    return { weekday: index === 1 ? this.language.text('tomorrow') : weekday, day: date };
  }

  protected shortDay(date: LocalDate): string {
    return shortDay(date, this.language.language());
  }

  protected errorText(kind: string): string {
    return this.language.text(errorKeys[kind as FormError]);
  }

  /** The chip in the tab order: the chosen day, or the first. */
  protected tabStop(day: LocalDate): boolean {
    const date = this.model().date;
    return this.days().includes(date as LocalDate) ? date === day : day === this.days()[0];
  }

  protected choose(day: LocalDate): void {
    this.model.update((model) => ({ ...model, date: day }));
  }

  /** Arrow keys, Home and End move between the days and choose them, as in a radio group. */
  protected dayKey(event: KeyboardEvent, index: number): void {
    const last = this.days().length - 1;
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: last,
    };
    const target = moves[event.key];
    if (target === undefined) {
      return;
    }
    event.preventDefault();
    const next = (target + last + 1) % (last + 1);
    const day = this.days()[next];
    if (day) {
      this.choose(day);
      this.dayButtons()[next]?.nativeElement.focus();
    }
  }

  protected toggleSign(field: 'low' | 'high'): void {
    this.model.update((model) => ({ ...model, [field]: toggleSign(model[field]) }));
  }

  protected async example(): Promise<void> {
    await this.data.example?.();
  }

  private initialModel(): FormModel {
    const forecast = this.data.forecast;
    const language = this.language.language();
    return forecast
      ? {
          date: forecast.date,
          low: temperatureInput(forecast.low, language),
          high: temperatureInput(forecast.high, language),
        }
      : { date: '', low: '', high: '' };
  }

  private async submit(fields: FieldTree<FormModel>) {
    if (this.saving) {
      return undefined;
    }
    this.failed.set(false);
    const language = this.language.language();
    const { date, low: lowText, high: highText } = this.model();
    const low = parseTemperature(lowText, language);
    const high = parseTemperature(highText, language);
    const input = { date: (date || undefined) as LocalDate | undefined, low, high };
    const errors = validateForecast(
      { ...input, low: low ?? null, high: high ?? null },
      this.today(),
    ).map((error): FieldError => {
      const field = errorFields[error];
      const notANumber = (field === 'low' ? low : high) === undefined && error.endsWith('missing');
      return { field, kind: notANumber ? 'not-a-number' : error };
    });
    if (errors.length) {
      return this.showErrors(fields, errors);
    }
    this.saving = true;
    // Escape and the backdrop wait while the forecast is written.
    this.dialog.disableClose = true;
    try {
      const result = await this.service.saveForecast(this.data.gardenId, input);
      if (result.ok) {
        this.dialog.close('saved');
        return undefined;
      }
      const failure = result.failure;
      if (failure in errorFields) {
        const kind = failure as ForecastInputError;
        return this.showErrors(fields, [{ field: errorFields[kind], kind }]);
      }
      this.failed.set(true);
    } catch {
      this.failed.set(true);
    } finally {
      this.saving = false;
      this.dialog.disableClose = false;
    }
    return undefined;
  }

  /** Puts each error beside its field and moves focus to the first field in error. */
  private showErrors(fields: FieldTree<FormModel>, errors: FieldError[]) {
    const first = errors[0]?.field;
    if (first === 'date') {
      const chosen = this.days().indexOf(this.model().date as LocalDate);
      this.dayButtons()[Math.max(chosen, 0)]?.nativeElement.focus();
    } else if (first === 'low') {
      this.lowInput().nativeElement.focus();
    } else {
      this.highInput().nativeElement.focus();
    }
    return errors.map(({ field, kind }) => ({ kind, fieldTree: fields[field] }));
  }
}
