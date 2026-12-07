import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  Injectable,
  input,
  model,
  viewChild,
} from '@angular/core';
import { type FormValueControl, type ValidationError } from '@angular/forms/signals';
import { MatIconButton } from '@angular/material/button';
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
import { MatError, MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dateOf, dayText } from '../../utils/day-text.rule';
import { type LocalDate, toLocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';

/** The display format of the field: "Sunday 14 June", with the year when it is another year. */
const dueInput = 'hortinis-due';

/** A native date adapter that writes the field's text in the app language. */
@Injectable()
class DueDayAdapter extends NativeDateAdapter {
  private readonly language = inject(AppLanguage);
  private readonly todayService = inject(Today);

  override format(date: Date, displayFormat: object | string): string {
    if (displayFormat !== dueInput) {
      return super.format(date, displayFormat as object);
    }
    const locale = dateLocale(this.language.language());
    const text = dayText(toLocalDate(date), locale, this.todayService.date(), false, 'long');
    // The field starts with the day: "Dimanche 14 juin".
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  }
}

/**
 * An optional due date, chosen with a datepicker that starts at today. The date itself opens
 * the calendar (click or Enter), and a clear button removes it. Bind it with `[formField]`. A task's stored past date stays shown until it is
 * changed; the form decides whether a date is allowed. The calendar follows the app language.
 */
@Component({
  imports: [
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatDatepickerToggleIcon,
    MatError,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatSuffix,
  ],
  providers: [
    { provide: DateAdapter, useClass: DueDayAdapter },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        ...MAT_NATIVE_DATE_FORMATS,
        display: { ...MAT_NATIVE_DATE_FORMATS.display, dateInput: dueInput },
      },
    },
    { provide: MAT_DATE_LOCALE, useFactory: () => dateLocale(inject(AppLanguage).language()) },
  ],
  selector: 'hortinis-due-date-field',
  styleUrl: './due-date-field.scss',
  templateUrl: './due-date-field.html',
})
export class DueDateField implements FormValueControl<LocalDate | null> {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;
  private readonly dateInput = viewChild.required<ElementRef<HTMLInputElement>>('dateInput');

  readonly value = model.required<LocalDate | null>();
  readonly touched = model(false);
  readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);

  protected readonly selected = computed(() => {
    const value = this.value();
    return value ? dateOf(value) : null;
  });
  protected readonly earliest = computed(() => dateOf(this.today()));
  protected readonly showError = computed(() => this.touched() && this.errors().length > 0);
  protected readonly errorState: ErrorStateMatcher = { isErrorState: () => this.showError() };
  private readonly matInput = viewChild.required(MatInput);

  constructor() {
    // The adapter's locale names months and weekdays; the input shows its date again on a change.
    const adapter = inject(DateAdapter);
    effect(() => adapter.setLocale(dateLocale(this.language.language())));

    // Without a forms control, Material's input reads its error state only when asked.
    afterRenderEffect(() => {
      this.showError();
      this.matInput().updateErrorState();
    });
  }

  /** Moves focus to the date, for the form's first invalid field. */
  focus(): void {
    this.dateInput().nativeElement.focus();
  }

  protected pick(date: Date | null): void {
    if (date) {
      this.value.set(toLocalDate(date));
      this.touched.set(true);
    }
  }

  protected clear(): void {
    this.value.set(null);
    this.touched.set(true);
  }
}
