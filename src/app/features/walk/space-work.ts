import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCheckbox, type MatCheckboxChange } from '@angular/material/checkbox';
import { MatDivider } from '@angular/material/divider';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuContent, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { Device } from '../../utils/device';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { precautionWarning } from '../forecast/forecast.rule';
import { type ProjectView } from '../crop-project';
import {
  projectAmount,
  projectChip,
  projectLine,
  projectName,
  recordKey,
  startIcon,
} from '../plan/project-text';
import { type Planting } from '../planting';
import { plantingText } from '../planting/planting-form/planting-model';
import { type Suggestion } from '../suggestion';
import { suggestionIcon, suggestionTitle } from '../suggestion/suggestion-responses';
import { type Task } from '../task';

/** A due task the gardener ticked or unticked. */
export interface TaskToggle {
  task: Task;
  done: boolean;
}

/**
 * The work part of the walk's space card: Log work here and Add a planting, the tasks due
 * here and the space's plantings.
 */
@Component({
  imports: [
    MatButton,
    MatCheckbox,
    MatDivider,
    MatIcon,
    MatIconButton,
    MatMenu,
    MatMenuContent,
    MatMenuItem,
    MatMenuTrigger,
  ],
  selector: 'hortinis-space-work',
  styleUrl: './space-work.scss',
  templateUrl: './space-work.html',
})
export class SpaceWork {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  private readonly today = inject(Today).date;
  protected readonly precautionWarning = precautionWarning;

  /** The space's plantings, or `undefined` while they load. */
  readonly plantings = input<readonly Planting[]>();
  /** Open tasks due today or overdue here, with the ones just ticked. */
  readonly tasks = input<readonly Task[]>([]);
  /** Tasks ticked while their Undo message is shown. */
  readonly doneIds = input<ReadonlySet<HortinisUuid>>(new Set());
  /** Tasks being written; their checkboxes wait. */
  readonly pendingIds = input<ReadonlySet<HortinisUuid>>(new Set());
  /** The plantings or the due tasks could not be read. */
  readonly failed = input(false);
  /** The open suggestions of the space's plantings, marked under each planting's date. */
  readonly suggestions = input<readonly Suggestion[]>([]);
  /** Crop projects whose window has started here, not done. */
  readonly planned = input<readonly ProjectView[]>([]);

  /** Log work for a planting, or for the whole space with `null`. */
  readonly logWork = output<HortinisUuid | null>();
  readonly addPlanting = output();
  readonly openGuide = output<Planting>();
  readonly changePlanting = output<Planting>();
  readonly removePlanting = output<Planting>();
  readonly clearPlanting = output<Planting>();
  readonly recordProject = output<ProjectView>();
  readonly openProject = output<ProjectView>();
  readonly planCrop = output();
  readonly toggleTask = output<TaskToggle>();
  /** The suggestion mark of a planting, a button of its own on a larger screen. */
  readonly openSuggestion = output<Suggestion>();
  readonly retry = output();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly dueHeading = viewChild<ElementRef<HTMLElement>>('dueHeading');
  private readonly plantingsHeading = viewChild<ElementRef<HTMLElement>>('plantingsHeading');
  private readonly addButton = viewChild('addButton', { read: ElementRef<HTMLElement> });
  private readonly checkboxes = viewChildren(MatCheckbox);
  /** A planting removed or moved away whose row must be gone before focus moves on. */
  private readonly leftPlantingId = signal<HortinisUuid | null>(null);
  /** A task row leaving Due here while its checkbox has focus. */
  private readonly leavingTaskId = signal<HortinisUuid | null>(null);
  /** A task whose checkbox takes focus once its row is back. */
  private readonly focusTaskId = signal<HortinisUuid | null>(null);
  /** A planting whose row takes focus once the walk shows it. */
  private readonly focusPlantingId = signal<HortinisUuid | null>(null);
  /** A project leaving Planned here, and the rows after and before it, nearest first. */
  private readonly leavingProject = signal<{ id: HortinisUuid; next: HortinisUuid[] } | null>(null);
  /** A new planting whose row takes focus once the live read shows it. */
  private readonly newPlantingId = signal<HortinisUuid | null>(null);
  /** A project whose Record button takes focus once the walk shows it. */
  private readonly focusRecordId = signal<HortinisUuid | null>(null);

  protected readonly empty = computed(() => this.plantings()?.length === 0);

  /** Each planting's suggestions with their titles and icons, by planting ID. */
  protected readonly marks = computed(() => {
    const marks = new Map<
      HortinisUuid,
      { suggestion: Suggestion; title: string; icon: string }[]
    >();
    for (const suggestion of this.suggestions()) {
      const title = suggestionTitle(suggestion, this.language);
      marks.set(suggestion.plantingId, [
        ...(marks.get(suggestion.plantingId) ?? []),
        { suggestion, title, icon: suggestionIcon(suggestion) },
      ]);
    }
    return marks;
  });

  constructor() {
    afterRenderEffect(() => {
      const left = this.leftPlantingId();
      const plantings = this.plantings();
      if (left && plantings && !plantings.some(({ id }) => id === left)) {
        this.leftPlantingId.set(null);
        this.focusPlantings();
      }
    });
    afterRenderEffect(() => {
      const leaving = this.leavingTaskId();
      const tasks = this.tasks();
      if (leaving && !tasks.some(({ id }) => id === leaving)) {
        this.leavingTaskId.set(null);
        if (tasks.length) {
          this.dueHeading()?.nativeElement.focus();
        } else {
          this.focusPlantings();
        }
      }
    });
    afterRenderEffect(() => {
      const id = this.focusPlantingId();
      const plantings = this.plantings();
      if (!id || !plantings) {
        return;
      }
      this.focusPlantingId.set(null);
      const row = this.host.nativeElement.querySelector(`[data-planting="${id}"]`);
      // The row's first button: Log work on a phone and on a larger screen alike.
      const button = row?.querySelector<HTMLElement>('.planting__main, button[matButton]');
      if (button) {
        button.focus();
      } else {
        this.focusPlantings();
      }
    });
    afterRenderEffect(() => {
      const leaving = this.leavingProject();
      const planned = this.planned();
      if (!leaving || planned.some(({ project }) => project.id === leaving.id)) {
        return;
      }
      this.leavingProject.set(null);
      const host = this.host.nativeElement;
      const next = leaving.next
        .map((id) => host.querySelector<HTMLElement>(`[data-project="${id}"]`))
        .find((element) => !!element);
      if (next) {
        next.focus();
      } else {
        this.focusPlantings();
      }
    });
    afterRenderEffect(() => {
      const id = this.newPlantingId();
      if (id && this.plantings()?.some((planting) => planting.id === id)) {
        this.newPlantingId.set(null);
        this.focusPlantingId.set(id);
      }
    });
    afterRenderEffect(() => {
      const id = this.focusRecordId();
      this.planned();
      const button =
        id && this.host.nativeElement.querySelector<HTMLElement>(`[data-record="${id}"]`);
      if (button) {
        this.focusRecordId.set(null);
        button.focus();
      }
    });
    afterRenderEffect(() => {
      const taskId = this.focusTaskId();
      const checkbox = this.checkboxes().find(({ value }) => value === taskId);
      if (taskId && checkbox) {
        this.focusTaskId.set(null);
        checkbox.focus();
      }
    });
  }

  /**
   * Moves focus to a planting's row, for example after its suggestion was answered and its
   * mark is gone; to Plantings when the row is gone too.
   */
  focusPlanting(id: HortinisUuid): void {
    this.focusPlantingId.set(id);
  }

  /** Moves focus to a planting's menu button. The menu item that had it is gone. */
  focusMenu(id: HortinisUuid): void {
    this.host.nativeElement
      .querySelector<HTMLElement>(`[data-planting="${id}"] [aria-haspopup="menu"]`)
      ?.focus();
  }

  /**
   * Moves focus to Plantings, or Add a planting for an empty space, once the row of a removed
   * or moved planting is gone.
   */
  plantingLeft(id: HortinisUuid): void {
    this.leftPlantingId.set(id);
  }

  /**
   * Keeps focus on the card when a task's row leaves Due here while its checkbox has focus:
   * focus moves to Due here, or to Plantings once Due here is gone.
   */
  taskLeaving(id: HortinisUuid): void {
    // A ticked row's checkbox input carries the task ID as its value.
    const active = this.host.nativeElement.querySelector<HTMLInputElement>('.task input:focus');
    if (active?.value === id) {
      this.leavingTaskId.set(id);
    }
  }

  /**
   * Once a deleted or recorded project leaves Planned here, moves focus to the next project,
   * or the previous one, or Plantings. `ids` is the list as it was when the project opened.
   */
  projectLeft(id: HortinisUuid, ids: readonly HortinisUuid[]): void {
    const index = ids.indexOf(id);
    this.leavingProject.set({
      id,
      next: [...ids.slice(index + 1), ...ids.slice(0, Math.max(index, 0)).reverse()],
    });
  }

  /** Moves focus to a planting just added, once the walk shows its row. */
  focusNewPlanting(id: HortinisUuid): void {
    this.newPlantingId.set(id);
  }

  /** Moves focus to a planned project's Record button, for example once it is ready. */
  focusRecord(id: HortinisUuid): void {
    this.focusRecordId.set(id);
  }

  /** Moves focus to a task's checkbox, after Undo. */
  focusTask(id: HortinisUuid): void {
    this.focusTaskId.set(id);
  }

  private focusPlantings(): void {
    const plantings = this.plantings();
    (plantings?.length ? this.plantingsHeading() : this.addButton())?.nativeElement.focus();
  }

  /**
   * The checkbox shows the stored state, not the tap: the walk ticks it once the task is
   * ticked, and a write that fails at once leaves it as it was.
   */
  protected toggled(task: Task, change: MatCheckboxChange): void {
    change.source.checked = this.doneIds().has(task.id);
    this.toggleTask.emit({ task, done: change.checked });
  }

  /** "Mark done: Water Lettuce. Records Watering." for a task made from a suggestion. */
  protected markDone(task: Task): string {
    return this.language.text(task.suggestionId ? 'markDoneWatering' : 'markDone', {
      title: task.title,
    });
  }

  protected projectName(view: ProjectView): string {
    return projectName(view.project, this.language);
  }

  /** The window, the amount and the repeat; a waiting project leaves out its window. */
  protected projectLine(view: ProjectView, waiting: boolean): string {
    return [
      waiting ? '' : projectLine(view, this.language, this.today()),
      projectAmount(view, this.language),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  protected projectChip(view: ProjectView) {
    return projectChip(view, this.language, this.today());
  }

  protected recordText(view: ProjectView): string {
    return this.language.text(recordKey(view.project));
  }

  protected recordLabel(view: ProjectView): string {
    return this.language.text('recordFor', {
      action: this.recordText(view),
      crop: this.projectName(view),
    });
  }

  protected projectIcon(view: ProjectView): string {
    return startIcon(view.project);
  }

  protected plantingName(planting: Planting): string {
    return plantingText(planting, this.language.language());
  }

  protected started(planting: Planting): string {
    return this.language.text(planting.start === 'sown' ? 'sownOn' : 'plantedOn', {
      date: this.day(planting.date),
    });
  }

  protected taskTarget(task: Task): string {
    const target = task.target;
    if (!target) {
      return '';
    }
    return target.kind === 'space'
      ? this.language.text('wholeSpace')
      : plantingText(target, this.language.language());
  }

  protected overdue(task: Task): boolean {
    return !!task.due && task.due < this.today();
  }

  protected due(task: Task): string {
    if (!task.due || !this.overdue(task)) {
      return this.language.text('today');
    }
    return this.language.text('dueOn', { date: this.day(task.due) });
  }

  private day(date: Planting['date']): string {
    return dayText(date, dateLocale(this.language.language()), this.today());
  }
}
