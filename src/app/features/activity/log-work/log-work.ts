import {
  afterNextRender,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { form, FormField, FormRoot, hidden, validate } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import {
  MatChipAvatar,
  MatChipListbox,
  MatChipOption,
  type MatChipSelectionChange,
} from '@angular/material/chips';
import { MatOption } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatSelect, type MatSelectChange } from '@angular/material/select';
import { AppLanguage } from '../../../localization/app-language';
import { dateLocale, dayText, nearDay } from '../../../utils/day-text.rule';
import { Device } from '../../../utils/device';
import { type LocalDate } from '../../../utils/local-date.rule';
import { Today } from '../../../utils/today';
import { type HortinisUuid, generateUuidV7 } from '../../../utils/uuid-v7';
import { type LoggedWork, type WorkTarget } from '../../activity';
import { CropCatalog } from '../../planting/crop-catalog';
import { PastDateField } from '../../planting/planting-form/past-date-field';
import { PlantingFields } from '../../planting/planting-form/planting-fields';
import {
  newPlantingModel,
  plantingFieldError,
  plantingInput,
  plantingSchema,
  plantingText,
} from '../../planting/planting-form/planting-model';
import { PlantingService } from '../../planting/planting-service';
import { type Space } from '../../space';
import { ActivityService } from '../activity-service';
import { parseLitres } from '../litres.rule';

export interface LogWorkData {
  readonly space: Space;
  readonly target: WorkTarget;
}

type Activity = LoggedWork['kind'];

/** The For value of the whole space; any other value is a planting ID. */
const wholeSpace = 'space';
/** The For option that opens the Add a planting step. */
const addPlanting = 'add-planting';

interface WorkModel {
  activity: Activity | null;
  /** `wholeSpace` or the ID of a planting in the space. */
  target: string;
  date: LocalDate;
  litres: string;
  otherName: string;
  note: string;
}

/**
 * Dialog that logs work on a space or on one of its plantings. Its Add a planting step adds a
 * missing planting and returns to the work entry with the new planting chosen.
 */
@Component({
  imports: [
    FormField,
    FormRoot,
    MatButton,
    MatChipAvatar,
    MatChipListbox,
    MatChipOption,
    MatDialogModule,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatOption,
    MatSelect,
    MatSuffix,
    PastDateField,
    PlantingFields,
  ],
  selector: 'hortinis-log-work',
  styleUrl: './log-work.scss',
  templateUrl: './log-work.html',
})
export class LogWork {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly data = inject<LogWorkData>(MAT_DIALOG_DATA);

  private readonly dialog = inject<MatDialogRef<LogWork, boolean>>(MatDialogRef);
  private readonly activities = inject(ActivityService);
  private readonly plantingService = inject(PlantingService);
  private readonly today = inject(Today).date;
  private readonly injector = inject(Injector);

  protected readonly activityKinds = [
    { kind: 'watering', icon: 'water' },
    { kind: 'weeding', icon: 'weed' },
    { kind: 'feeding', icon: 'feed' },
    { kind: 'harvest', icon: 'harvest' },
    { kind: 'other', icon: 'other' },
  ] as const;
  protected readonly wholeSpace = wholeSpace;
  protected readonly addPlanting = addPlanting;

  private readonly plantingsResource = this.plantingService.plantings(() => this.data.space.id);
  /** This space's plantings: the only plantings For offers. */
  protected readonly plantings = computed(() =>
    this.plantingsResource.hasValue() ? (this.plantingsResource.value() ?? []) : [],
  );
  private readonly catalog = inject(CropCatalog).crops();
  protected readonly catalogState = computed(() =>
    this.catalog.hasValue() ? this.catalog.value() : undefined,
  );

  protected readonly step = signal<'work' | 'planting'>('work');
  /** A planting added in the step, marked under For while it stays chosen. */
  protected readonly newPlantingId = signal<HortinisUuid | null>(null);

  /** Generated when the dialog opens, so Save again never logs the work twice. */
  private readonly id = generateUuidV7();
  protected readonly failed = signal(false);
  /** The garden or the space is gone: logging cannot succeed, so only Close remains. */
  protected readonly gone = signal<'gardenUnavailable' | 'spaceUnavailable' | null>(null);
  protected readonly plantingGone = signal(false);

  private readonly model = signal<WorkModel>({
    activity: null,
    target: this.data.target.kind === 'space' ? wholeSpace : this.data.target.plantingId,
    date: this.today(),
    litres: '',
    otherName: '',
    note: '',
  });
  protected readonly workForm = form(
    this.model,
    (work) => {
      validate(work.activity, ({ value }) => (value() ? undefined : { kind: 'activity-required' }));
      hidden(work.otherName, { when: ({ valueOf }) => valueOf(work.activity) !== 'other' });
      validate(work.otherName, ({ value }) =>
        value().trim() ? undefined : { kind: 'other-name-blank' },
      );
      hidden(work.litres, { when: ({ valueOf }) => valueOf(work.activity) !== 'watering' });
      validate(work.litres, ({ value }) =>
        parseLitres(value()).valid ? undefined : { kind: 'litres-invalid' },
      );
      validate(work.date, ({ value }) =>
        value() > this.today() ? { kind: 'date-in-future' } : undefined,
      );
    },
    {
      submission: {
        action: async (fields) => {
          this.failed.set(false);
          this.plantingGone.set(false);
          try {
            const result = await this.activities.logWork(
              this.data.space.gardenId,
              this.id,
              this.workInput(),
            );
            if (result.ok) {
              this.dialog.close(true);
              return undefined;
            }
            switch (result.failure) {
              case 'other-name-blank':
                return { kind: result.failure, fieldTree: fields.otherName };
              case 'litres-invalid':
                return { kind: result.failure, fieldTree: fields.litres };
              case 'date-in-future':
                return { kind: result.failure, fieldTree: fields.date };
              case 'planting-unavailable':
                this.plantingGone.set(true);
                return undefined;
              case 'garden-unavailable':
                this.gone.set('gardenUnavailable');
                return undefined;
              default:
                this.gone.set('spaceUnavailable');
                return undefined;
            }
          } catch {
            this.failed.set(true);
            afterNextRender(() => this.alert()?.nativeElement.focus(), {
              injector: this.injector,
            });
            return undefined;
          }
        },
        onInvalid: () => this.focusFirstInvalid(),
      },
    },
  );

  private readonly plantingId = signal(generateUuidV7());
  private readonly plantingModel = signal(newPlantingModel(this.data.space.id, this.today()));
  protected readonly plantingForm = form(this.plantingModel, plantingSchema(this.today), {
    submission: {
      action: async (fields) => {
        this.failed.set(false);
        try {
          const result = await this.plantingService.add(
            this.data.space.gardenId,
            this.plantingId(),
            plantingInput(this.plantingModel()),
          );
          if (result.ok) {
            this.newPlantingId.set(result.value.id);
            this.workForm.target().value.set(result.value.id);
            this.showWork();
            return undefined;
          }
          const error = plantingFieldError(result.failure, fields);
          if (!error) {
            this.gone.set(
              result.failure === 'garden-unavailable' ? 'gardenUnavailable' : 'spaceUnavailable',
            );
          }
          return error;
        } catch {
          this.failed.set(true);
          return undefined;
        }
      },
      onInvalid: () => this.plantingFields()?.focusFirstInvalid(),
    },
  });

  private readonly chips = viewChild(MatChipListbox);
  private readonly forSelect = viewChild(MatSelect);
  private readonly stepTitle = viewChild<ElementRef<HTMLElement>>('stepTitle');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');
  private readonly plantingFields = viewChild(PlantingFields);

  protected readonly submitting = computed(
    () => this.workForm().submitting() || this.plantingForm().submitting(),
  );

  /** "Watering · Basil · Patio container · Today · 2 L", or `undefined` before a choice. */
  protected readonly summary = computed(() => {
    const work = this.model();
    if (!work.activity) {
      return undefined;
    }
    const text = this.language;
    const name = work.otherName.trim();
    const parts = [work.activity === 'other' && name ? name : text.text(work.activity)];
    const planting = this.plantings().find(({ id }) => id === work.target);
    if (planting) {
      parts.push(plantingText(planting, text.language()));
    }
    parts.push(this.data.space.name, this.dateText(work.date));
    const litres = parseLitres(work.litres);
    if (work.activity === 'watering' && litres.valid && litres.litres !== undefined) {
      parts.push(text.text('litresAmount', { amount: text.number(litres.litres) }));
    }
    return parts.join(' · ');
  });

  protected readonly summaryIcon = computed(
    () => this.activityKinds.find(({ kind }) => kind === this.model().activity)?.icon ?? 'info',
  );

  constructor() {
    // Escape and the backdrop leave the step first, then close the dialog; never while saving.
    this.dialog.disableClose = true;
    this.dialog.keydownEvents().subscribe((event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.dismiss();
      }
    });
    this.dialog.backdropClick().subscribe(() => this.dismiss());
  }

  protected chooseActivity(kind: Activity, change: MatChipSelectionChange): void {
    const activity = this.workForm.activity().value;
    if (change.selected) {
      activity.set(kind);
    } else if (change.isUserInput && activity() === kind) {
      activity.set(null);
    }
  }

  protected chooseTarget(change: MatSelectChange<string>): void {
    if (change.value === addPlanting) {
      // "Add a planting…" is not a target: the select keeps the previous one.
      change.source.value = this.model().target;
      this.showStep();
    } else {
      this.workForm.target().value.set(change.value);
    }
  }

  protected plantingName(id: string): string {
    const planting = this.plantings().find((candidate) => candidate.id === id);
    return planting ? plantingText(planting, this.language.language()) : '';
  }

  protected activityName(): string {
    const activity = this.model().activity;
    return activity ? this.language.text(activity) : '';
  }

  protected close(): void {
    if (!this.submitting()) {
      this.dialog.close(false);
    }
  }

  /** Leaves the step unchanged, back to the work entry; not while the planting is saved. */
  protected leaveStep(): void {
    if (!this.plantingForm().submitting()) {
      this.showWork();
    }
  }

  private showWork(): void {
    this.failed.set(false);
    this.step.set('work');
    afterNextRender(() => this.forSelect()?.focus(), { injector: this.injector });
  }

  private showStep(): void {
    this.failed.set(false);
    this.plantingId.set(generateUuidV7());
    this.plantingForm().reset(newPlantingModel(this.data.space.id, this.today()));
    this.step.set('planting');
    afterNextRender(() => this.stepTitle()?.nativeElement.focus(), { injector: this.injector });
  }

  private dismiss(): void {
    if (this.step() === 'planting') {
      this.leaveStep();
    } else {
      this.close();
    }
  }

  private focusFirstInvalid(): void {
    if (this.workForm.activity().invalid()) {
      this.chips()?.focus();
    } else {
      this.workForm().errorSummary()[0]?.fieldTree().focusBoundControl();
    }
  }

  private dateText(date: LocalDate): string {
    const today = this.today();
    const near = nearDay(date, today);
    return near
      ? this.language.text(near)
      : dayText(date, dateLocale(this.language.language()), today);
  }

  private workInput() {
    const work = this.model();
    let logged: LoggedWork;
    if (work.activity === 'watering') {
      const litres = parseLitres(work.litres);
      logged =
        litres.valid && litres.litres !== undefined
          ? { kind: 'watering', litres: litres.litres }
          : { kind: 'watering' };
    } else if (work.activity === 'other') {
      logged = { kind: 'other', name: work.otherName };
    } else {
      logged = { kind: work.activity ?? 'weeding' };
    }
    const target: WorkTarget =
      work.target === wholeSpace
        ? { kind: 'space', spaceId: this.data.space.id }
        : { kind: 'planting', plantingId: work.target as HortinisUuid };
    const note = work.note.trim();
    return { work: logged, target, date: work.date, ...(note ? { note } : {}) };
  }
}
