import {
  Component,
  computed,
  afterRenderEffect,
  effect,
  type ElementRef,
  inject,
  Injectable,
  input,
  model,
  viewChild,
} from '@angular/core';
import { type FormValueControl, type ValidationError } from '@angular/forms/signals';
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

const windowInput = 'hortinis-window';

/** Writes "Fri 1 May", with the year when it is another year. */
@Injectable()
class WindowDayAdapter extends NativeDateAdapter {
  private readonly language = inject(AppLanguage);
  private readonly todayService = inject(Today);

  override format(date: Date, displayFormat: object | string): string {
    if (displayFormat !== windowInput) {
      return super.format(date, displayFormat as object);
    }
    const locale = dateLocale(this.language.language());
    const text = dayText(toLocalDate(date), locale, this.todayService.date(), false, 'short');
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  }
}

/**
 * A day of a crop project's window, past or future, chosen with a datepicker. Bind it with
 * `[formField]`; it shows the form's first error under it.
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
    MatInput,
    MatLabel,
    MatSuffix,
  ],
  providers: [
    { provide: DateAdapter, useClass: WindowDayAdapter },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        ...MAT_NATIVE_DATE_FORMATS,
        display: { ...MAT_NATIVE_DATE_FORMATS.display, dateInput: windowInput },
      },
    },
    { provide: MAT_DATE_LOCALE, useFactory: () => dateLocale(inject(AppLanguage).language()) },
  ],
  selector: 'hortinis-window-date-field',
  template: `
    <mat-form-field class="field" subscriptSizing="dynamic">
      <mat-label>{{ label() }}</mat-label>
      <input
        matInput
        #dateInput
        readonly
        [disabled]="disabled()"
        [matDatepicker]="picker"
        [value]="selected()"
        [errorStateMatcher]="errorState"
        (dateChange)="pick($event.value)"
        (click)="picker.open()"
        (keydown.enter)="$event.preventDefault(); picker.open()"
      />
      <mat-datepicker-toggle
        matIconSuffix
        [for]="picker"
        [disabled]="disabled()"
        [aria-label]="language.text('chooseDate')"
      >
        <mat-icon matDatepickerToggleIcon svgIcon="hortinis:calendar" />
      </mat-datepicker-toggle>
      <mat-datepicker #picker [startAt]="startAt()" />
      @if (showError()) {
        <mat-error>{{ errors()[0]?.message }}</mat-error>
      }
    </mat-form-field>
  `,
  styles: `
    :host {
      display: block;
    }

    .field {
      width: 100%;
    }
  `,
})
export class WindowDateField implements FormValueControl<LocalDate | null> {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;
  private readonly dateInput = viewChild.required<ElementRef<HTMLInputElement>>('dateInput');
  private readonly matInput = viewChild.required(MatInput);

  readonly value = model.required<LocalDate | null>();
  readonly touched = model(false);
  readonly disabled = input(false);
  readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
  readonly label = input.required<string>();
  /** Where the calendar opens without a value, such as the window's start. */
  readonly openAt = input<LocalDate | null>(null);

  protected readonly selected = computed(() => {
    const value = this.value();
    return value ? dateOf(value) : null;
  });
  protected readonly startAt = computed(() =>
    dateOf(this.value() ?? this.openAt() ?? this.today()),
  );
  protected readonly showError = computed(() => this.touched() && this.errors().length > 0);
  protected readonly errorState: ErrorStateMatcher = { isErrorState: () => this.showError() };

  constructor() {
    const adapter = inject(DateAdapter);
    effect(() => adapter.setLocale(dateLocale(this.language.language())));
    // Without a forms control, Material's input reads its error state only when asked.
    afterRenderEffect(() => {
      this.showError();
      this.matInput().updateErrorState();
    });
  }

  focus(): void {
    this.dateInput().nativeElement.focus();
  }

  protected pick(date: Date | null): void {
    if (date) {
      this.value.set(toLocalDate(date));
      this.touched.set(true);
    }
  }
}
