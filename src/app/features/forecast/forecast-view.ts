import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type Forecast, type ForecastAlert, type PrecautionRow, type Warning } from '../forecast';
import { plantNameText } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import { ForecastService } from './forecast-service';
import { longDay, shortDay, temperatureText } from './forecast-text.rule';
import { FrostEvidence } from './frost-evidence';

export interface ForecastViewData {
  readonly gardenId: HortinisUuid;
  /** Hortinis's example: a frost tomorrow, never saved, with Add task disabled. */
  readonly example?: boolean;
  /**
   * Opens the form over the view: Edit forecast with the forecast, or a new forecast once it
   * has expired. Resolves `true` once a forecast is saved.
   */
  readonly enter?: (forecast?: Forecast) => Promise<boolean>;
}

/** How long the Task added message with Undo stays, in milliseconds. */
const undoDuration = 6000;

/** A frost or heat row's place in the view, by warning and planting. */
function rowKey(warning: Warning, row: PrecautionRow): string {
  return `${warning}:${row.target.plantingId}`;
}

/** Rows grouped under their space, in the order given. */
interface SpaceGroup {
  spaceId: HortinisUuid;
  name: string;
  rows: PrecautionRow[];
}

/**
 * The forecast view: the garden's forecast, its frost and heat alerts and the plantings they
 * list, each with Add task. Also the example, and an expired forecast. A full-height sheet on
 * a phone, a 940 px dialog on a larger screen. Hortinis states its thresholds, the catalog's
 * frost evidence as recorded and what Add task creates; it adds no advice of its own.
 */
@Component({
  imports: [FrostEvidence, MatButton, MatDialogModule, MatIcon, MatIconButton, NgTemplateOutlet],
  selector: 'hortinis-forecast-view',
  styleUrl: './forecast-view.scss',
  templateUrl: './forecast-view.html',
})
export class ForecastView {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly data = inject<ForecastViewData>(MAT_DIALOG_DATA);

  private readonly dialog = inject<MatDialogRef<ForecastView>>(MatDialogRef);
  private readonly service = inject(ForecastService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly today = inject(Today).date;

  protected readonly read = this.data.example
    ? this.service.example(() => this.data.gardenId)
    : this.service.evaluation(() => this.data.gardenId);
  protected readonly evaluation = computed(() => this.read.value());

  /** The forecast shown, current or expired. */
  protected readonly forecast = computed(() => {
    const evaluation = this.evaluation();
    return evaluation && evaluation.status !== 'no-forecast' ? evaluation.forecast : undefined;
  });
  protected readonly frost = computed(() => this.alert('frost'));
  protected readonly heat = computed(() => this.alert('heat'));
  protected readonly noPlantings = computed(() => {
    const evaluation = this.evaluation();
    return evaluation?.status === 'current' && evaluation.plantings === 0;
  });
  protected readonly noCatalog = computed(() => {
    const evaluation = this.evaluation();
    return evaluation?.status === 'current' && evaluation.catalog === null;
  });

  protected readonly sensitiveRows = computed(
    () => this.frost()?.rows.filter((row) => row.frost?.kind === 'sensitive') ?? [],
  );
  /** Rows whose task was added before the catalog classed the planting as hardy. */
  protected readonly hardyRows = computed(
    () => this.frost()?.rows.filter((row) => row.frost?.kind === 'hardy') ?? [],
  );
  protected readonly unknownRows = computed(
    () => this.frost()?.rows.filter((row) => row.frost?.kind === 'not-known') ?? [],
  );
  protected readonly hardyLine = computed(() => {
    const hardy = this.frost()?.hardy ?? [];
    if (!hardy.length) {
      return undefined;
    }
    const language = this.language.language();
    // Each planting by its crop and variety, each name once.
    const names = [...new Set(hardy.map(({ target }) => plantingText(target, language)))];
    const list = new Intl.ListFormat(language, { style: 'long', type: 'conjunction' }).format(
      names,
    );
    return this.language.text('frostHardyLine', { list });
  });
  protected readonly heatSpaces = computed(() => {
    const groups: SpaceGroup[] = [];
    for (const row of this.heat()?.rows ?? []) {
      const last = groups.at(-1);
      if (last?.spaceId === row.target.spaceId) {
        last.rows.push(row);
      } else {
        groups.push({ spaceId: row.target.spaceId, name: row.target.spaceName, rows: [row] });
      }
    }
    return groups;
  });

  /** Rows whose task is being written. */
  protected readonly pending = signal<ReadonlySet<string>>(new Set());
  /** Rows whose last Add task failed. */
  protected readonly failed = signal<ReadonlySet<string>>(new Set());
  /** The task ID of a row's add, kept through a retry so it writes once. */
  private readonly taskIds = new Map<string, HortinisUuid>();
  /** What takes focus once shown: the forecast date, a row's added line or its Add task. */
  private readonly focusTarget = signal<{ target: string } | null>({ target: 'date' });

  constructor() {
    afterRenderEffect(() => {
      const focus = this.focusTarget();
      this.evaluation();
      if (focus) {
        const element = untracked(() =>
          this.host.nativeElement.querySelector<HTMLElement>(`[data-focus="${focus.target}"]`),
        );
        if (element) {
          this.focusTarget.set(null);
          element.focus();
        }
      }
    });
  }

  protected key = rowKey;

  protected longDay(date: LocalDate): string {
    return longDay(date, this.language.language());
  }

  protected shortDay(date: LocalDate): string {
    return shortDay(date, this.language.language());
  }

  protected temperature(value: number): string {
    return temperatureText(value, this.language.language());
  }

  /** "today", "Fri 8 May" or "le ven. 8 mai". */
  protected dueText(due: LocalDate): string {
    return due === this.today()
      ? this.language.text('forecastDueToday')
      : this.language.text('forecastDueOn', { date: this.shortDay(due) });
  }

  protected plantingName(row: PrecautionRow): string {
    return plantingText(row.target, this.language.language());
  }

  protected taskTitle(warning: Warning, row: PrecautionRow): string {
    const crop = plantNameText(row.target.crop, this.language.language()).text;
    return this.language.text(warning === 'frost' ? 'protectFromFrost' : 'checkSoilNearRoots', {
      crop,
    });
  }

  /** Why a row's frost sensitivity is not known; nothing with no catalog, said once above. */
  protected unknownText(row: PrecautionRow): string | undefined {
    const frost = row.frost;
    if (frost?.kind !== 'not-known' || frost.reason === 'no-catalog') {
      return undefined;
    }
    const crop = plantNameText(row.target.crop, this.language.language()).text;
    return this.language.text(frost.reason === 'own-crop' ? 'frostOwnCrop' : 'frostNotSaid', {
      crop,
    });
  }

  protected addedText(row: PrecautionRow): string {
    const due = row.added?.due;
    return due
      ? this.language.text('precautionAdded', { due: this.dueText(due) })
      : this.language.text('precautionAddedNoDue');
  }

  /** Adds a row's precaution task once; the row shows Task added from the live read. */
  protected async add(warning: Warning, row: PrecautionRow): Promise<void> {
    const forecast = this.forecast();
    const key = rowKey(warning, row);
    if (!forecast || this.data.example || this.pending().has(key)) {
      return;
    }
    this.pending.update((keys) => new Set([...keys, key]));
    this.failed.update((keys) => new Set([...keys].filter((failed) => failed !== key)));
    const taskId = this.taskIds.get(key) ?? generateUuidV7();
    this.taskIds.set(key, taskId);
    let added = false;
    try {
      const result = await this.service.addPrecautionTask(
        forecast,
        row.target.plantingId,
        warning,
        taskId,
        this.taskTitle(warning, row),
      );
      if (result.ok) {
        added = true;
        this.taskIds.delete(key);
        this.focusTarget.set({ target: `added-${key}` });
        this.offerUndo(key, result.value.precautionId, result.value.taskId, result.value.due);
      }
    } catch {
      // Shown as the row's failure.
    } finally {
      this.pending.update((keys) => new Set([...keys].filter((pending) => pending !== key)));
    }
    if (!added) {
      this.failed.update((keys) => new Set([...keys, key]));
    }
  }

  /** Moves to an alert's section when both apply. */
  protected jump(warning: Warning): void {
    const heading = this.host.nativeElement.querySelector<HTMLElement>(`#forecast-${warning}`);
    heading?.scrollIntoView({ block: 'start' });
    heading?.focus();
  }

  /** Edit forecast, or a new forecast after it expired; focus returns to the date once saved. */
  protected async enter(forecast?: Forecast): Promise<void> {
    if (await this.data.enter?.(forecast)) {
      const date = this.host.nativeElement.querySelector<HTMLElement>('[data-focus="date"]');
      // The dialog's first focus may have taken the heading's tabindex away again.
      date?.setAttribute('tabindex', '-1');
      date?.focus();
    }
  }

  protected close(): void {
    this.dialog.close();
  }

  private offerUndo(key: string, precautionId: string, taskId: HortinisUuid, due?: LocalDate) {
    const message = this.snackBar.open(
      due
        ? this.language.text('precautionAddedSnack', { due: this.dueText(due) })
        : this.language.text('precautionAddedSnackNoDue'),
      this.language.text('undo'),
      { duration: undoDuration, panelClass: 'hortinis-snackbar' },
    );
    message.onAction().subscribe(() => {
      void this.service
        .undoAddPrecautionTask(this.data.gardenId, precautionId, taskId)
        .then((result) => {
          if (result.ok) {
            this.focusTarget.set({ target: `add-${key}` });
          } else {
            this.undoFailed();
          }
        })
        .catch(() => this.undoFailed());
    });
  }

  /** The task stays, as when another tab marked it done meanwhile. */
  private undoFailed(): void {
    this.snackBar.open(this.language.text('undoFailed'), undefined, {
      duration: undoDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  private alert(warning: Warning): ForecastAlert | undefined {
    const evaluation = this.evaluation();
    return evaluation?.status === 'current'
      ? evaluation.alerts.find((alert) => alert.warning === warning)
      : undefined;
  }
}
