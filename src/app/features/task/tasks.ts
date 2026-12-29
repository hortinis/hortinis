import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DOCUMENT,
  effect,
  type ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButton, MatFabButton } from '@angular/material/button';
import { MatCheckbox, type MatCheckboxChange } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import {
  MatSnackBar,
  type MatSnackBarRef,
  type TextOnlySnackBar,
} from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale, dayText, nearDay } from '../../utils/day-text.rule';
import { Device, phoneDialogTop } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { keepFocusInfo } from '../../utils/routing';
import { Today } from '../../utils/today';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { targetText } from '../activity/target-text.rule';
import { type Garden } from '../garden';
import { CreateGardenHandler } from '../garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../garden/current-garden';
import { ForecastDialogs } from '../forecast/forecast-dialogs';
import { ForecastLine } from '../forecast/forecast-line';
import { ForecastService } from '../forecast/forecast-service';
import { precautionWarning } from '../forecast/forecast.rule';
import { GardenSwitcher } from '../garden/garden-switcher/garden-switcher';
import { plantNameText } from '../planting/crop-search.rule';
import { type ProjectView } from '../crop-project';
import { CropProjectService } from '../plan/crop-project-service';
import { ProjectDialogs } from '../plan/project-dialogs';
import {
  projectAmount,
  projectChip,
  projectName,
  startIcon,
  windowText,
} from '../plan/project-text';
import { PlantingService } from '../planting/planting-service';
import { SpaceService } from '../space/space-service';
import { type Dismissal, type Suggestion } from '../suggestion';
import { CameUp, type NextHarvest, type SaveCameUp } from '../suggestion/came-up';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { RecordWatering, type SaveWatering } from '../suggestion/record-watering';
import { Reminders } from '../suggestion/reminders';
import { RemindDate, type SaveReminder } from '../suggestion/remind-date';
import { SuggestionDialogs } from '../suggestion/suggestion-dialogs';
import {
  stepOf,
  suggestionIcon,
  type SuggestionResponse,
  SuggestionResponses,
  suggestionTitle,
} from '../suggestion/suggestion-responses';
import { SuggestionService } from '../suggestion/suggestion-service';
import { SuggestionView } from '../suggestion/suggestion-view';
import { forecastWhy, taskWhy } from '../suggestion/why-task';
import { type Task, type TaskInput } from '../task';
import { TaskDialog, type TaskDialogData, type TaskDialogResult } from './task-dialog';
import { type SaveTask, TaskForm } from './task-form';
import { groupTasks, isOverdue, type TaskGroups } from './task-groups.rule';
import { TaskService } from './task-service';

type TasksState = 'loading' | 'error' | 'no-garden' | 'empty' | 'tasks';

/** How long a message stays, in milliseconds. */
const messageDuration = 6000;

/** The groups in display order, with their heading keys. */
const groupOrder: readonly { key: keyof TaskGroups<Task>; label: MessageKey }[] = [
  { key: 'overdue', label: 'overdue' },
  { key: 'today', label: 'today' },
  { key: 'comingUp', label: 'comingUp' },
  { key: 'noDate', label: 'noDate' },
];

/** The selector of a project's row. */
const projectRow = (id: string) => `[data-project="${id}"]`;

/** What takes focus once it is shown. */
type FocusTarget =
  | { part: 'check' | 'row'; id: HortinisUuid }
  | { part: 'suggestion'; id: string }
  | { part: 'heading' }
  | { part: 'panel' };

/** A task ticked while its Undo message is shown, kept in its group until the message closes. */
interface TickedTask {
  task: Task;
  done: boolean;
}

/**
 * Tasks: the garden's open suggestions, then the open tasks of the garden in the URL
 * (`/tasks/:gardenId`) grouped by local day, then its reminders and dismissed checks.
 * `gardenPageGuard` has already checked and stored the garden. On a phone, Add a task, Change
 * task and a suggestion open a dialog; on a desktop, a panel beside the list shows them.
 */
@Component({
  imports: [
    CameUp,
    ForecastLine,
    GardenSwitcher,
    MatButton,
    MatCheckbox,
    MatFabButton,
    MatIcon,
    RecordWatering,
    Reminders,
    RemindDate,
    SuggestionView,
    TaskForm,
  ],
  providers: [SuggestionResponses],
  selector: 'hortinis-tasks',
  styleUrl: './tasks.scss',
  templateUrl: './tasks.html',
})
export class Tasks {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  private readonly projectDialogs = inject(ProjectDialogs);

  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly taskService = inject(TaskService);
  private readonly suggestionService = inject(SuggestionService);
  private readonly suggestionDialogs = inject(SuggestionDialogs);
  private readonly forecastDialogs = inject(ForecastDialogs);
  private readonly forecastService = inject(ForecastService);
  protected readonly flow = inject(SuggestionResponses);
  private readonly today = inject(Today).date;

  readonly gardenId = input<HortinisUuid>();

  private readonly currentGarden = inject(CurrentGarden);
  protected readonly gardens = this.currentGarden.list;
  protected readonly garden = computed(
    () => this.gardens()?.find(({ id }) => id === this.gardenId()) ?? null,
  );
  /** The garden's forecast, for the forecast line above Suggestions. */
  protected readonly forecast = this.forecastService.evaluation(() => this.gardenId());
  protected readonly precautionWarning = precautionWarning;

  private readonly tasksResource = this.taskService.openTasks(() => this.gardenId());
  private readonly spacesResource = inject(SpaceService).spaces(() => this.gardenId());
  private readonly plantingsResource = inject(PlantingService).gardenPlantings(() =>
    this.gardenId(),
  );
  /** The garden's spaces and plantings for the For field; empty until they are read. */
  protected readonly spaces = computed(() =>
    this.spacesResource.hasValue() ? (this.spacesResource.value() ?? []) : [],
  );
  protected readonly plantings = computed(() =>
    this.plantingsResource.hasValue() ? (this.plantingsResource.value() ?? []) : [],
  );
  private readonly projectsRead = inject(CropProjectService).projects(() => this.gardenId());
  private readonly liveTasks = computed(() =>
    this.tasksResource.hasValue() ? this.tasksResource.value() : undefined,
  );
  private readonly suggestionsResource = this.suggestionService.gardenSuggestions(() =>
    this.gardenId(),
  );
  /** Open suggestions, future reminders and dismissed checks; empty until they are read. */
  protected readonly suggestions = computed(
    () => this.suggestionsResource.value() ?? { open: [], reminders: [], dismissed: [] },
  );
  /** Suggestions and dismissed plantings whose reminder or restore is being written. */
  protected readonly pendingSuggestions = signal<ReadonlySet<string>>(new Set());

  /** The task last ticked here; reset when the page shows another garden. */
  private readonly ticked = linkedSignal<HortinisUuid | undefined, TickedTask | null>({
    source: () => this.gardenId(),
    computation: () => null,
  });
  /** Tasks being written; their checkboxes wait. */
  protected readonly pendingIds = signal<ReadonlySet<HortinisUuid>>(new Set());
  protected readonly doneIds = computed(() => {
    const ticked = this.ticked();
    return new Set(ticked?.done ? [ticked.task.id] : []);
  });

  /**
   * The open tasks with the one just ticked, and the crop projects not done, in their groups;
   * empty groups are left out. A project sits under Today for its whole window.
   */
  protected readonly groups = computed(() => {
    const tasks = [...(this.liveTasks() ?? [])];
    const ticked = this.ticked();
    if (ticked && !tasks.some(({ id }) => id === ticked.task.id)) {
      tasks.push(ticked.task);
    }
    const groups = groupTasks(tasks, this.today());
    const projects = this.projectsRead.value()?.groups;
    return groupOrder
      .map(({ key, label }) => ({
        key,
        label,
        tasks: groups[key],
        projects: projects?.[key] ?? [],
      }))
      .filter(({ tasks, projects }) => tasks.length + projects.length > 0);
  });

  /** The task the desktop panel changes; the panel adds a task while this is `null`. */
  protected readonly selectedId = linkedSignal<HortinisUuid | undefined, HortinisUuid | null>({
    source: () => this.gardenId(),
    computation: () => null,
  });
  /** The selected task while it is still open; once it is gone the panel adds a task again. */
  protected readonly selected = computed(() => {
    const id = this.selectedId();
    return id ? this.liveTasks()?.find((task) => task.id === id) : undefined;
  });
  /** The ID of the task the desktop panel adds, generated when its form opens. */
  protected readonly newTaskId = linkedSignal({
    source: () => this.gardenId(),
    computation: () => generateUuidV7(),
  });
  /** Keys the panel's form, so another task or a new one shows a fresh form. */
  protected readonly panelKey = computed(() => this.selected()?.id ?? this.newTaskId());
  /**
   * The suggestion the desktop panel shows instead of a task form. Once it is answered, here or
   * in another tab, it is no longer selected, so an answer undone elsewhere never replaces the
   * form the panel shows by then. Another garden starts with none.
   */
  protected readonly selectedSuggestionId = linkedSignal<
    { gardenId: HortinisUuid | undefined; answered: boolean },
    string | null
  >({
    source: () => ({ gardenId: this.gardenId(), answered: this.flow.answered() }),
    computation: (source, previous) =>
      !source.answered && previous?.source.gardenId === source.gardenId
        ? (previous?.value ?? null)
        : null,
  });

  private readonly selectedTaskSuggestion = this.suggestionService.taskSuggestion(
    () => this.gardenId(),
    () => this.selected()?.id,
  );
  // Read for the plant the copy was saved for, so only a catalog change differs from it.
  private readonly selectedTaskEvidence = inject(CatalogEvidenceService).evidence(() =>
    this.selectedTaskSuggestion.hasValue()
      ? this.selectedTaskSuggestion.value()?.evidence?.planting
      : undefined,
  );
  private readonly selectedPrecaution = this.forecastService.taskPrecaution(
    () => this.gardenId(),
    () => (this.selected()?.precautionId ? this.selected()?.id : undefined),
  );
  private readonly catalogSnapshot = inject(CatalogEvidenceService).liveFacts(() =>
    Promise.resolve(undefined),
  ).snapshot;
  /** Why this task, for the selected task when it was made from a suggestion or the forecast. */
  protected readonly selectedWhy = computed(
    () =>
      taskWhy(this.selectedTaskSuggestion, this.selectedTaskEvidence) ??
      forecastWhy(
        this.selectedPrecaution.hasValue() ? this.selectedPrecaution.value() : undefined,
        this.forecast.value(),
        this.catalogSnapshot.hasValue() ? this.catalogSnapshot.value() : undefined,
      ),
  );

  protected readonly saveWatering: SaveWatering = async (input) => {
    const id = this.selectedSuggestionId();
    const result = await this.flow.recordWatering(input);
    if (result?.ok) {
      this.answeredInPanel(id);
    }
    return result;
  };

  protected readonly saveReminder: SaveReminder = async (on) => {
    const id = this.selectedSuggestionId();
    const result = await this.flow.remind(on);
    if (result?.ok) {
      this.answeredInPanel(id);
    }
    return result;
  };

  protected readonly saveAskAgain: SaveReminder = async (on) => {
    const id = this.selectedSuggestionId();
    const undone = () => id && this.focusTarget.set({ part: 'suggestion', id });
    const result = await this.flow.askAgain(on, undone);
    if (result?.ok) {
      this.answeredInPanel(id);
    }
    return result;
  };

  protected readonly saveCameUp: SaveCameUp = async (date) => {
    const id = this.selectedSuggestionId();
    const undone = () => id && this.focusTarget.set({ part: 'suggestion', id });
    const result = await this.flow.cameUp(date, undone);
    if (result?.ok) {
      this.answeredInPanel(id);
    }
    return result;
  };

  protected readonly nextHarvest: NextHarvest = (cameUpOn) => this.flow.nextHarvest(cameUpOn);

  private readonly panelForm = viewChild(TaskForm);
  private readonly panelHeading = viewChild<ElementRef<HTMLElement>>('panelHeading');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  /**
   * What takes focus once it is shown: a task's checkbox or row, the page heading, or the
   * desktop panel's heading.
   */
  private readonly focusTarget = signal<FocusTarget | null>(null);
  /** A project leaving the list, and the rows after and before it, nearest first. */
  private readonly leavingProject = signal<{ id: HortinisUuid; next: string[] } | null>(null);
  /** The Done message on screen and the task it names. */
  private undoMessage: { taskId: HortinisUuid; ref: MatSnackBarRef<TextOnlySnackBar> } | null =
    null;

  protected readonly gardensFailed = this.currentGarden.failed;
  /** Replacing a stale URL failed; showing another garden clears it. */
  private readonly correctionFailed = linkedSignal({
    source: () => this.gardenId(),
    computation: () => false,
  });
  /** Creating a garden from this page navigates by itself, so the correction waits for it. */
  private readonly creatingGarden = signal(false);
  /** A failed read of the gardens, the tasks, or the spaces and plantings that For offers. */
  protected readonly failed = computed(
    () =>
      this.gardensFailed() ||
      !!this.tasksResource.error() ||
      !!this.suggestionsResource.error() ||
      !!this.spacesResource.error() ||
      !!this.plantingsResource.error() ||
      !!this.projectsRead.error() ||
      this.correctionFailed(),
  );

  /**
   * Whether the URL no longer matches the gardens, for example after another tab deleted the
   * garden or created the first one. The page then goes back through `gardenPageGuard`.
   */
  private readonly urlIsStale = computed(() => {
    const gardens = this.gardens();
    if (!gardens || this.currentGarden.gardens.isLoading()) {
      return false;
    }
    const gardenId = this.gardenId();
    return gardenId ? !gardens.some(({ id }) => id === gardenId) : gardens.length > 0;
  });

  protected readonly state = computed<TasksState>(() => {
    if (this.failed()) {
      return 'error';
    }
    if (this.gardens() === undefined || this.urlIsStale()) {
      return 'loading';
    }
    if (!this.gardenId()) {
      return 'no-garden';
    }
    if (
      this.liveTasks() === undefined ||
      !this.suggestionsResource.hasValue() ||
      !this.projectsRead.hasValue()
    ) {
      return 'loading';
    }
    return this.groups().length || this.suggestions().open.length ? 'tasks' : 'empty';
  });

  constructor() {
    // Once a project deleted or recorded from its screen leaves the list, focus moves to the
    // next row, the previous one, or the heading.
    afterRenderEffect(() => {
      const leaving = this.leavingProject();
      const rows = this.rowSelectors();
      if (!leaving || rows.includes(projectRow(leaving.id))) {
        return;
      }
      this.leavingProject.set(null);
      const next = leaving.next
        .map((selector) => this.document.querySelector<HTMLElement>(`${selector} .task__open`))
        .find((element) => !!element);
      (next ?? this.heading().nativeElement).focus();
    });

    // Syncs the router with live data that changed under the current URL (ADR-0024 exception).
    effect(() => {
      if (this.urlIsStale() && !this.creatingGarden()) {
        untracked(() => void this.correctUrl());
      }
    });

    // Runs again when the rows change, since a row may come back only once the live list has it.
    afterRenderEffect(() => {
      const target = this.focusTarget();
      this.groups();
      this.suggestions();
      this.flow.suggestion();
      if (target) {
        const element = untracked(() => this.focusElement(target));
        if (element) {
          this.focusTarget.set(null);
          element.focus();
        }
      }
    });
  }

  private focusElement(target: FocusTarget): HTMLElement | null | undefined {
    if (target.part === 'heading') {
      return this.heading().nativeElement;
    }
    if (target.part === 'panel') {
      return this.selectedSuggestionId()
        ? this.document.querySelector<HTMLElement>('.panel--suggestion h2')
        : this.panelHeading()?.nativeElement;
    }
    if (target.part === 'suggestion') {
      return this.document.querySelector<HTMLElement>(
        `[data-suggestion="${target.id}"] .task__open`,
      );
    }
    const row = this.document.querySelector(`[data-task="${target.id}"]`);
    return row?.querySelector<HTMLElement>(
      target.part === 'check' ? 'input[type="checkbox"]' : '.task__open',
    );
  }

  private async correctUrl(): Promise<void> {
    try {
      await this.router.navigate(['/tasks'], { replaceUrl: true, info: keepFocusInfo });
    } catch {
      this.correctionFailed.set(true);
    }
  }

  protected dueText(task: Task): string {
    const due = task.due;
    const today = this.today();
    if (!due || due === today) {
      return '';
    }
    const locale = dateLocale(this.language.language());
    return dayText(due, locale, today, false, due < today ? undefined : 'short');
  }

  protected overdue(task: Task): boolean {
    return isOverdue(task, this.today());
  }

  /** "until 15 April", for a task with a last day. */
  protected untilText({ until }: Task): string {
    return until
      ? this.language.text('untilDate', {
          date: dayText(until, dateLocale(this.language.language()), this.today()),
        })
      : '';
  }

  protected targetText(task: Task): string {
    return task.target ? targetText(task.target, this.language.language()) : '';
  }

  /** The garden-scoped save that the task forms call. */
  private saveTask(id: HortinisUuid, task: Task | undefined): SaveTask {
    return async (input: TaskInput) => {
      const gardenId = this.gardenId();
      if (!gardenId) {
        return { ok: false, failure: 'garden-unavailable' };
      }
      return task
        ? this.taskService.change(task.id, input)
        : this.taskService.add(gardenId, id, input);
    };
  }

  /** The desktop panel's save: a new task clears the form, a changed one goes back to Add. */
  protected readonly savePanel: SaveTask = async (input) => {
    const task = this.selected();
    const result = await this.saveTask(this.newTaskId(), task)(input);
    if (result.ok) {
      if (task) {
        this.showAddPanel();
        this.focusTarget.set({ part: 'row', id: task.id });
      } else {
        this.newTaskId.set(generateUuidV7());
        afterNextRender(() => this.panelForm()?.focusTitle(), { injector: this.injector });
      }
    }
    return result;
  };

  /**
   * "Soil dry today", "Soil dry on 13 June" or "Reminder · soil dry on 13 June"; for a sowing
   * check "Sown 10 June · due since 14 June" or "Reminder · due since 14 June".
   */
  protected reason(suggestion: Suggestion): string {
    const today = this.today();
    const day = (date: LocalDate) => dayText(date, dateLocale(this.language.language()), today);
    if (suggestion.check !== 'watering') {
      if (suggestion.state.kind === 'reminded') {
        return this.language.text('reminderDue', { date: day(suggestion.dueOn) });
      }
      const { timing } = suggestion;
      const key = { sown: 'sownDue', planted: 'plantedDue', 'came-up': 'cameUpDue' } as const;
      return this.language.text(key[timing.from], {
        start: day(timing.startOn),
        date: day(suggestion.dueOn),
      });
    }
    const date = suggestion.observedOn;
    if (suggestion.state.kind === 'reminded') {
      return this.language.text('reminderDryOn', { date: day(date) });
    }
    const near = nearDay(date, today);
    if (near) {
      return this.language.text(near === 'today' ? 'soilDryToday' : 'soilDryYesterday');
    }
    return this.language.text('soilDryOn', { date: day(date) });
  }

  protected suggestionTitle(suggestion: Suggestion): string {
    return suggestionTitle(suggestion, this.language);
  }

  protected suggestionIcon(suggestion: Suggestion): string {
    return suggestionIcon(suggestion);
  }

  protected suggestionTarget(suggestion: Suggestion): string {
    return targetText(suggestion.target, this.language.language());
  }

  /** "Mark done: Water Lettuce. Records Watering." for a task made from a suggestion. */
  protected markDone(task: Task): string {
    return this.language.text(task.suggestionId ? 'markDoneWatering' : 'markDone', {
      title: task.title,
    });
  }

  /** Opens a suggestion: in the desktop panel, or in a dialog on a phone. */
  /** The forecast line: the form with no forecast, otherwise the forecast view. */
  protected async openForecast(): Promise<void> {
    const evaluation = this.forecast.value();
    const garden = this.garden();
    if (!evaluation || !garden) {
      return;
    }
    await (evaluation.status === 'no-forecast'
      ? this.forecastDialogs.enter(garden.id, garden.name)
      : this.forecastDialogs.view(garden.id, garden.name));
  }

  protected async openSuggestion(suggestion: Suggestion): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    if (this.device.wide()) {
      // One answer at a time: while one is written, its panel stays, with its failure if any.
      if (this.flow.busy()) {
        return;
      }
      this.selectedId.set(null);
      this.selectedSuggestionId.set(suggestion.id);
      this.flow.open(gardenId, suggestion.id);
      this.focusTarget.set({ part: 'panel' });
      return;
    }
    // Answered here or in another tab, the row is gone: focus goes back to the page heading.
    if (await this.suggestionDialogs.open(gardenId, suggestion.id)) {
      this.focusTarget.set({ part: 'heading' });
    }
  }

  /**
   * A response in the desktop panel. Record watering, Remind me later, Came up and Ask again
   * later are panel steps; Yes to a harvest check opens Log work with Harvest selected.
   */
  protected async respond(response: SuggestionResponse): Promise<void> {
    const suggestion = this.flow.suggestion();
    const step = stepOf(response, suggestion?.check);
    if (step) {
      this.flow.step.set(step);
      this.focusTarget.set({ part: 'panel' });
      return;
    }
    if (response === 'harvest') {
      if (suggestion) {
        await this.suggestionDialogs.recordHarvest(suggestion);
      }
      return;
    }
    const id = this.selectedSuggestionId();
    const undone = () => id && this.focusTarget.set({ part: 'suggestion', id });
    const result = await (response === 'accept'
      ? this.flow.accept(undone)
      : response === 'dismiss'
        ? this.flow.dismiss(undone)
        : response === 'nothing'
          ? this.flow.nothingCameUp(undone)
          : this.flow.askAgain(undefined, undone));
    if (result?.ok) {
      this.answeredInPanel(id);
    }
  }

  /** Back from a panel step to the suggestion. */
  protected showSuggestionView(): void {
    this.flow.alert.set(null);
    this.flow.failed.set(null);
    this.flow.step.set('view');
    this.focusTarget.set({ part: 'panel' });
  }

  /**
   * The panel goes back to Add a task. After a response the suggestion's row leaves the list,
   * so focus goes to the panel's heading; closed without one, focus returns to its row.
   */
  protected closeSuggestionPanel(answered = false): void {
    const id = this.selectedSuggestionId();
    if (this.flow.busy()) {
      return;
    }
    this.selectedSuggestionId.set(null);
    this.showAddPanel();
    this.focusTarget.set(!answered && id ? { part: 'suggestion', id } : { part: 'panel' });
  }

  /**
   * After a response to `id`, the panel goes back to Add a task, unless the gardener opened a
   * task or another suggestion in it while the response was written.
   */
  private answeredInPanel(id: string | null): void {
    const shown = this.selectedSuggestionId();
    if (this.selectedId() === null && (shown === null || shown === id)) {
      this.closeSuggestionPanel(true);
    }
  }

  /** Escape in the desktop panel leaves a step, or returns a suggestion to Add a task. */
  protected panelEscape(event: Event): void {
    if (!this.selectedSuggestionId()) {
      return;
    }
    event.preventDefault();
    if (this.flow.step() !== 'view') {
      if (!this.flow.busy()) {
        this.showSuggestionView();
      }
    } else {
      this.closeSuggestionPanel();
    }
  }

  /** Show now: the reminder is back under Suggestions at once. */
  protected async showNow(suggestion: Suggestion): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId || this.pendingSuggestions().has(suggestion.id)) {
      return;
    }
    const result = await this.writeSuggestion(suggestion.id, () =>
      this.suggestionService.showNow(gardenId, suggestion.id),
    );
    if (result.ok) {
      this.focusTarget.set({ part: 'suggestion', id: suggestion.id });
      this.messageText(
        this.language.text('backUnderSuggestions', { title: this.suggestionTitle(suggestion) }),
      );
    } else {
      this.message('answerSaveFailed');
    }
  }

  /** Change date: a small dialog with the reminder shortcuts and calendar. */
  protected async changeDate(suggestion: Suggestion): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.suggestionDialogs.changeDate(gardenId, suggestion.id);
    }
  }

  /** Restore: watering suggestions for the planting again; the next Dry check can suggest. */
  protected async restore(dismissal: Dismissal): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId || this.pendingSuggestions().has(dismissal.plantingId)) {
      return;
    }
    const result = await this.writeSuggestion(dismissal.plantingId, () =>
      this.suggestionService.restore(
        gardenId,
        dismissal.plantingId,
        dismissal.evidence.observation.check,
      ),
    );
    if (result.ok) {
      this.focusTarget.set({ part: 'heading' });
      const crop = plantNameText(dismissal.target.crop, this.language.language()).text;
      this.messageText(this.language.text('suggestionsRestored', { crop }));
    } else {
      this.message('answerSaveFailed');
    }
  }

  private async writeSuggestion<T>(id: string, command: () => Promise<T>): Promise<T> {
    this.pendingSuggestions.update((ids) => new Set([...ids, id]));
    try {
      return await command();
    } finally {
      this.pendingSuggestions.update(
        (ids) => new Set([...ids].filter((pending) => pending !== id)),
      );
    }
  }

  /** Opens a task: Change task in the desktop panel, or in a dialog on a phone. */
  protected async openTask(task: Task): Promise<void> {
    if (this.device.wide()) {
      if (this.flow.busy()) {
        return;
      }
      this.selectedSuggestionId.set(null);
      this.selectedId.set(task.id);
      this.focusTarget.set({ part: 'panel' });
      return;
    }
    const result = await this.openDialog(task);
    if (result === 'delete') {
      await this.deleteTask(task);
    }
  }

  protected async addTask(): Promise<void> {
    await this.openDialog(undefined);
  }

  private async openDialog(task: Task | undefined): Promise<TaskDialogResult | undefined> {
    const dialog = this.dialog.open<TaskDialog, TaskDialogData, TaskDialogResult>(TaskDialog, {
      data: {
        task,
        spaces: this.spaces,
        plantings: this.plantings,
        save: this.saveTask(generateUuidV7(), task),
      },
      panelClass: 'hortinis-dialog',
      position: { top: phoneDialogTop },
    });
    return firstValueFrom(dialog.afterClosed());
  }

  /** Cancel in the panel's Change task: back to Add a task, focus back on the task. */
  protected cancelPanel(): void {
    const task = this.selected();
    this.showAddPanel();
    if (task) {
      this.focusTarget.set({ part: 'row', id: task.id });
    }
  }

  private showAddPanel(): void {
    this.selectedId.set(null);
    this.newTaskId.set(generateUuidV7());
  }

  /**
   * Deletes an open task at once with a plain message: it holds no recorded work. Focus moves
   * to the page heading, since the task's row is gone.
   */
  protected async deleteTask(task: Task): Promise<void> {
    const result = await this.taskService.delete(task.id);
    // A task another tab already deleted or completed is gone all the same.
    const deleted = result.ok || result.failure === 'task-unavailable';
    if (deleted && this.selectedId() === task.id) {
      this.showAddPanel();
    }
    this.message(deleted ? 'taskDeleted' : 'taskDeleteFailed');
    if (deleted) {
      this.focusTarget.set({ part: this.device.wide() ? 'panel' : 'heading' });
    }
  }

  /**
   * The checkbox shows the stored state, not the tap: the page ticks it once the task is
   * ticked, and a write that fails at once leaves it as it was.
   */
  protected async toggled(task: Task, change: MatCheckboxChange): Promise<void> {
    change.source.checked = this.doneIds().has(task.id);
    await this.toggleTask(task, change.checked);
  }

  /**
   * Ticking completes a task and shows "Done: …" with Undo. Undo, or unticking while the
   * message shows, opens it again. Ticking another task replaces the message; the first
   * completion stays. A checkbox waits while its task is being written.
   */
  private async toggleTask(task: Task, done: boolean): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId || this.pendingIds().has(task.id)) {
      return;
    }
    if (!done) {
      if (this.isTicked(task)) {
        await this.undo(gardenId, task);
      }
      return;
    }
    const ticked: TickedTask = { task, done: true };
    this.ticked.set(ticked);
    const result = await this.write(task, () => this.taskService.complete(gardenId, task.id));
    if (!result.ok) {
      this.clearTicked(task);
      this.failure('taskUpdateFailed');
      return;
    }
    if (!this.isTicked(task)) {
      return;
    }
    const message = this.snackBar.open(this.doneText(task), this.language.text('undo'), {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
    this.undoMessage = { taskId: task.id, ref: message };
    message.onAction().subscribe(() => void this.undo(gardenId, task));
    await firstValueFrom(message.afterDismissed());
    if (this.undoMessage?.ref === message) {
      this.undoMessage = null;
    }
    // Only this completion's tick: after Undo, the task may already be ticked again.
    if (this.ticked() === ticked) {
      this.taskLeaving(task);
      this.ticked.set(null);
    }
  }

  /** Opens a completed task again, from its Done message or by unticking it. */
  private async undo(gardenId: HortinisUuid, task: Task): Promise<void> {
    if (this.ticked()?.task.id === task.id) {
      // The row stays, unticked, while the task is reopened.
      this.ticked.update((ticked) => ticked && { ...ticked, done: false });
    }
    if (this.undoMessage?.taskId === task.id) {
      this.undoMessage.ref.dismiss();
    }
    const result = await this.write(task, () => this.taskService.reopen(gardenId, task.id));
    // The live list holds the reopened task, so the copy kept for the row is dropped.
    this.clearTicked(task);
    if (result.ok) {
      this.focusTarget.set({ part: 'check', id: task.id });
    } else {
      this.failure('taskUpdateFailed');
    }
  }

  /**
   * A completed row leaves the list. If focus was in it, focus moves to the next task's
   * checkbox, or the previous one at the end, or the page heading once the list is empty.
   */
  private taskLeaving(task: Task): void {
    const row = this.document.querySelector(`[data-task="${task.id}"]`);
    if (!row?.contains(this.document.activeElement)) {
      return;
    }
    const tasks = this.groups().flatMap((group) => group.tasks);
    const index = tasks.findIndex(({ id }) => id === task.id);
    const neighbour = tasks[index + 1] ?? tasks[index - 1];
    this.focusTarget.set(neighbour ? { part: 'check', id: neighbour.id } : { part: 'heading' });
  }

  private async write<T>(task: Task, command: () => Promise<T>): Promise<T> {
    this.pendingIds.update((ids) => new Set([...ids, task.id]));
    try {
      return await command();
    } finally {
      this.pendingIds.update((ids) => new Set([...ids].filter((id) => id !== task.id)));
    }
  }

  private isTicked(task: Task): boolean {
    const ticked = this.ticked();
    return !!ticked?.done && ticked.task.id === task.id;
  }

  private clearTicked(task: Task): void {
    if (this.ticked()?.task.id === task.id) {
      this.ticked.set(null);
    }
  }

  /** Shows a failure, unless a Done message on screen keeps its Undo. */
  private failure(key: MessageKey): void {
    if (!this.undoMessage) {
      this.message(key);
    }
  }

  private message(key: MessageKey): void {
    this.messageText(this.language.text(key));
  }

  private messageText(text: string): void {
    this.snackBar.open(text, undefined, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  /** "Done: Stake tomatoes", or "Watering recorded: Lettuce" for a task from a suggestion. */
  private doneText(task: Task): string {
    const target = task.target;
    if (task.suggestionId && target?.kind === 'planting') {
      const crop = plantNameText(target.crop, this.language.language()).text;
      return this.language.text('wateringRecorded', { crop });
    }
    return this.language.text('taskDone', { title: task.title });
  }

  protected async selectGarden(garden: Garden): Promise<void> {
    await this.router.navigate(['/tasks', garden.id]);
  }

  /** Creates a garden and shows its tasks; leaving "Create your first garden" replaces it. */
  protected async createGarden(): Promise<void> {
    this.creatingGarden.set(true);
    try {
      const garden = await this.createGardenHandler.createGarden();
      if (garden) {
        await this.router.navigate(['/tasks', garden.id], { replaceUrl: !this.gardenId() });
      }
    } finally {
      this.creatingGarden.set(false);
    }
  }

  protected async manageGardens(): Promise<void> {
    await this.router.navigate(['/gardens']);
  }

  /** Runs a failed read or URL correction again. Live reads are never reloaded otherwise. */
  protected retry(): void {
    this.correctionFailed.set(false);
    if (this.currentGarden.gardens.error()) {
      this.currentGarden.gardens.reload();
    }
    for (const read of [
      this.tasksResource,
      this.suggestionsResource,
      this.spacesResource,
      this.plantingsResource,
      this.projectsRead,
    ]) {
      if (read.error()) {
        read.reload();
      }
    }
  }

  /** "Sow: Beetroot · Detroit 2". */
  protected projectTitle(view: ProjectView): string {
    return this.language.text(view.project.start === 'sown' ? 'sowCrop' : 'plantCrop', {
      crop: projectName(view.project, this.language),
    });
  }

  /** The window, or No date. */
  protected projectWindow(view: ProjectView): string {
    return windowText(view.project.window, this.language, this.today());
  }

  /** "60 seeds · Sowing 2 of 4". */
  protected projectAmount(view: ProjectView): string {
    return projectAmount(view, this.language);
  }

  /** Waiting, Ready or Window ended; an open or coming window shows its days instead. */
  protected projectChip(view: ProjectView) {
    const chip = projectChip(view, this.language, this.today());
    return chip && ['waiting', 'ready', 'overdue'].includes(chip.kind) ? chip : undefined;
  }

  protected projectIcon(view: ProjectView): string {
    return startIcon(view.project);
  }

  /** A project row: full screen on a phone, the Plan page's side panel on desktop. */
  protected async openProject(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    if (this.device.wide()) {
      await this.router.navigate(['/plan', gardenId], { state: { project: view.project.id } });
      return;
    }
    const rows = this.rowSelectors();
    const deleted = (await this.projectDialogs.open(gardenId, view.project.id)) === 'deleted';
    const recorded = !!this.projectsRead
      .value()
      ?.done.some(({ project }) => project.id === view.project.id);
    if (deleted || recorded) {
      const index = rows.indexOf(projectRow(view.project.id));
      this.leavingProject.set({
        id: view.project.id,
        next: [...rows.slice(index + 1), ...rows.slice(0, Math.max(index, 0)).reverse()],
      });
    }
  }

  /** The rows in the order shown: each group's projects, then its tasks. */
  private rowSelectors(): string[] {
    return this.groups().flatMap(({ projects, tasks }) => [
      ...projects.map(({ project }) => projectRow(project.id)),
      ...tasks.map(({ id }) => `[data-task="${id}"]`),
    ]);
  }
}
