import { Component, computed, inject, Injectable, input, model } from '@angular/core';
import { type FormValueControl, type ValidationError } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import {
  DateAdapter,
  type ErrorStateMatcher,
  MAT_DATE_FORMATS,
  MAT_DATE_LOCALE,
  MAT_NATIVE_DATE_FORMATS,
  NativeDateAdapter,
} from '@angular/material/core';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
  MatDatepickerToggleIcon,
} from '@angular/material/datepicker';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../../localization/app-language';
import { dateLocale, dateOf, dayText, nearDay } from '../../../utils/day-text.rule';
import { addDays, type LocalDate, toLocalDate } from '../../../utils/local-date.rule';
import { Today } from '../../../utils/today';

/** The display format of the date field: "Today, 16 June", "Yesterday, 15 June", "12 May 2026". */
const dayInput = 'hortinis-day';

/** A native date adapter that writes the date field's text in the app language. */
@Injectable()
class DayAdapter extends NativeDateAdapter {
  private readonly language = inject(AppLanguage);
  private readonly todayService = inject(Today);

  override format(date: Date, displayFormat: object | string): string {
    if (displayFormat !== dayInput) {
      return super.format(date, displayFormat as object);
    }
    const day = toLocalDate(date);
    const today = this.todayService.date();
    const near = nearDay(day, today);
    const locale = dateLocale(this.language.language());
    const text = dayText(day, locale, today, !near);
    if (near) {
      return this.language.text(near === 'today' ? 'todayDate' : 'yesterdayDate', { date: text });
    }
    return text;
  }
}

/**
 * A day that is today or earlier, chosen with a datepicker or the Today and Yesterday
 * shortcuts. Bind it with `[formField]`. The calendar follows the app language; a dialog is
 * modal, so the language cannot change while it is open.
 */
@Component({
  imports: [
    MatButton,
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatDatepickerToggleIcon,
    MatError,
    MatHint,
    MatFormField,
    MatIcon,
    MatInput,
    MatLabel,
    MatSuffix,
  ],
  providers: [
    { provide: DateAdapter, useClass: DayAdapter },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        ...MAT_NATIVE_DATE_FORMATS,
        display: { ...MAT_NATIVE_DATE_FORMATS.display, dateInput: dayInput },
      },
    },
    { provide: MAT_DATE_LOCALE, useFactory: () => dateLocale(inject(AppLanguage).language()) },
  ],
  selector: 'hortinis-past-date-field',
  styleUrl: './past-date-field.scss',
  templateUrl: './past-date-field.html',
})
export class PastDateField implements FormValueControl<LocalDate> {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly value = model.required<LocalDate>();
  readonly touched = model(false);
  readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
  readonly label = input.required<string>();
  /** The earliest day allowed, when there is one; the calendar and Yesterday stop there. */
  readonly firstDay = input<LocalDate>();
  /** A line under the field, such as the range `firstDay` allows. */
  readonly hint = input<string>();

  protected readonly shortcuts = ['today', 'yesterday'] as const;
  protected readonly selected = computed(() => dateOf(this.value()));
  protected readonly latest = computed(() => dateOf(this.today()));
  protected readonly earliest = computed(() => {
    const min = this.firstDay();
    return min ? dateOf(min) : null;
  });
  protected readonly near = computed(() => nearDay(this.value(), this.today()));
  protected readonly showError = computed(() => this.touched() && this.errors().length > 0);
  protected readonly errorState: ErrorStateMatcher = { isErrorState: () => this.showError() };

  protected pick(date: Date | null): void {
    if (date) {
      this.value.set(toLocalDate(date));
      this.touched.set(true);
    }
  }

  /** A shortcut to a day before `firstDay` is disabled. */
  protected allowed(day: 'today' | 'yesterday'): boolean {
    const min = this.firstDay();
    return !min || day === 'today' || addDays(this.today(), -1) >= min;
  }

  protected shortcut(day: 'today' | 'yesterday'): void {
    const today = this.today();
    this.value.set(day === 'today' ? today : addDays(today, -1));
    this.touched.set(true);
  }
}
