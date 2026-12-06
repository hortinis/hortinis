import {
  afterRenderEffect,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuContent, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { Device } from '../../utils/device';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Planting } from '../planting';
import { plantingText } from '../planting/planting-form/planting-model';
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

  /** The space's plantings, or `undefined` while they load. */
  readonly plantings = input<readonly Planting[]>();
  /** Open tasks due today or overdue here, with the ones just ticked. */
  readonly tasks = input<readonly Task[]>([]);
  /** Tasks ticked while their Undo message is shown. */
  readonly doneIds = input<ReadonlySet<HortinisUuid>>(new Set());
  /** The plantings or the due tasks could not be read. */
  readonly failed = input(false);

  /** Log work for a planting, or for the whole space with `null`. */
  readonly logWork = output<HortinisUuid | null>();
  readonly addPlanting = output();
  readonly changePlanting = output<Planting>();
  readonly removePlanting = output<Planting>();
  readonly toggleTask = output<TaskToggle>();
  readonly retry = output();

  private readonly plantingsHeading = viewChild<ElementRef<HTMLElement>>('plantingsHeading');
  private readonly addButton = viewChild<ElementRef<HTMLElement>>('addButton');
  private readonly checkboxes = viewChildren(MatCheckbox);
  /** A removed planting whose row must be gone before focus moves on. */
  private readonly removedId = signal<HortinisUuid | null>(null);
  /** A task whose checkbox takes focus once its row is back. */
  private readonly focusTaskId = signal<HortinisUuid | null>(null);

  protected readonly empty = computed(() => this.plantings()?.length === 0);

  constructor() {
    afterRenderEffect(() => {
      const removed = this.removedId();
      const plantings = this.plantings();
      if (removed && plantings && !plantings.some(({ id }) => id === removed)) {
        this.removedId.set(null);
        (plantings.length ? this.plantingsHeading() : this.addButton())?.nativeElement.focus();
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

  /** Moves focus to Plantings, or Add a planting for an empty space, once the row is gone. */
  plantingRemoved(id: HortinisUuid): void {
    this.removedId.set(id);
  }

  /** Moves focus to a task's checkbox, after Undo. */
  focusTask(id: HortinisUuid): void {
    this.focusTaskId.set(id);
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
