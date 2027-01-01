import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatDialog } from '@angular/material/dialog';
import {
  MatSnackBar,
  type MatSnackBarRef,
  type TextOnlySnackBar,
} from '@angular/material/snack-bar';
import { MatDivider } from '@angular/material/divider';
import { MatIcon } from '@angular/material/icon';
import {
  MatListOption,
  MatSelectionList,
  type MatSelectionListChange,
} from '@angular/material/list';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { Device, phoneDialogTop } from '../../utils/device';
import { keepFocusInfo } from '../../utils/routing';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { LogWorkHandler } from '../activity/log-work/log-work-handler';
import { Install } from '../app-shell/install';
import { InstallSteps } from '../app-shell/install-steps';
import { type Garden } from '../garden';
import { CreateGardenHandler } from '../garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../garden/current-garden';
import { ForecastDialogs } from '../forecast/forecast-dialogs';
import { ForecastLine } from '../forecast/forecast-line';
import { ForecastService } from '../forecast/forecast-service';
import { GardenSwitcher } from '../garden/garden-switcher/garden-switcher';
import { GuideDialogs } from '../guide/guide-dialogs';
import { type ProjectView } from '../crop-project';
import { CropProjectService } from '../plan/crop-project-service';
import { ProjectDialogs } from '../plan/project-dialogs';
import { type Planting } from '../planting';
import { plantNameText } from '../planting/crop-search.rule';
import { type Suggestion } from '../suggestion';
import { SuggestionDialogs } from '../suggestion/suggestion-dialogs';
import { SuggestionService } from '../suggestion/suggestion-service';
import { PlantingDialogs } from '../planting/planting-dialogs';
import { PlantingService } from '../planting/planting-service';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { type Task } from '../task';
import { groupTasks } from '../task/task-groups.rule';
import { TaskService } from '../task/task-service';
import { AddSpace, type AddSpaceData } from './add-space';
import { WalkNavigation } from './walk-navigation';
import { SpaceChooser, type SpaceChooserData, type SpaceChooserResult } from './space-chooser';
import { SpaceWork, type TaskToggle } from './space-work';
import { nextStop } from './walk-stop.rule';

type WalkState = 'loading' | 'error' | 'install-first' | 'no-garden' | 'no-spaces' | 'space';

/** How long a Done message with Undo stays, in milliseconds. */
const undoDuration = 6000;

/** A due task ticked while its Undo message is shown, kept at its place in the list. */
interface TickedTask {
  task: Task;
  index: number;
  done: boolean;
}

/**
 * Garden walk: one space at a time in walk order. The URL names the garden and the space
 * (`/walk/:gardenId/:spaceId`); `walkGuard` has already checked and stored them.
 */
@Component({
  imports: [
    ForecastLine,
    GardenSwitcher,
    InstallSteps,
    MatButton,
    MatDivider,
    MatIcon,
    MatListOption,
    MatSelectionList,
    NgTemplateOutlet,
    SpaceWork,
  ],
  selector: 'hortinis-walk',
  styleUrl: './walk.scss',
  templateUrl: './walk.html',
})
export class Walk {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly install = inject(Install);

  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly walkNavigation = inject(WalkNavigation);
  private readonly snackBar = inject(MatSnackBar);
  private readonly taskService = inject(TaskService);
  private readonly today = inject(Today).date;
  private readonly logWorkHandler = inject(LogWorkHandler);
  private readonly plantingDialogs = inject(PlantingDialogs);
  private readonly guideDialogs = inject(GuideDialogs);
  private readonly suggestionDialogs = inject(SuggestionDialogs);
  private readonly forecastDialogs = inject(ForecastDialogs);
  private readonly projectDialogs = inject(ProjectDialogs);

  readonly gardenId = input<HortinisUuid>();
  readonly spaceId = input<HortinisUuid>();

  private readonly currentGarden = inject(CurrentGarden);
  protected readonly gardens = this.currentGarden.list;
  private readonly spacesResource = inject(SpaceService).spaces(() => this.gardenId());
  /** The garden's spaces, or `undefined` while they load or after a failed read. */
  protected readonly spaces = computed(() =>
    this.spacesResource.hasValue() ? this.spacesResource.value() : undefined,
  );

  protected readonly garden = computed(
    () => this.gardens()?.find(({ id }) => id === this.gardenId()) ?? null,
  );
  /** The garden's forecast, for the forecast line above the space card. */
  protected readonly forecast = inject(ForecastService).evaluation(() => this.gardenId());
  protected readonly selected = computed(
    () => this.spaces()?.find(({ id }) => id === this.spaceId()) ?? null,
  );
  protected readonly position = computed(
    () => (this.spaces()?.findIndex(({ id }) => id === this.spaceId()) ?? -1) + 1,
  );
  protected readonly next = computed(() => nextStop(this.spaces() ?? [], this.spaceId() ?? null));

  private readonly plantingsResource = inject(PlantingService).plantings(() => this.spaceId());
  /** The visited space's plantings, or `undefined` while they load. */
  protected readonly plantings = computed(() =>
    this.plantingsResource.hasValue() ? this.plantingsResource.value() : undefined,
  );
  private readonly suggestionsResource = inject(SuggestionService).spaceSuggestions(
    () => this.gardenId(),
    () => this.spaceId(),
  );
  /** Open suggestions of the visited space's plantings, marked on their rows. */
  protected readonly suggestions = computed(() =>
    this.suggestionsResource.hasValue() ? (this.suggestionsResource.value() ?? []) : [],
  );
  private readonly plannedRead = inject(CropProjectService).plannedHere(
    () => this.gardenId(),
    () => this.spaceId(),
  );
  /** Crop projects of the visited space whose window has started. */
  protected readonly planned = computed(() => this.plannedRead.value() ?? []);
  private readonly dueResource = this.taskService.dueHere(
    () => this.gardenId(),
    () => this.spaceId(),
  );
  /**
   * The row display of the task last ticked here; reset when the walk moves to another space.
   * Its Done message undoes the task whatever this holds.
   */
  private readonly ticked = linkedSignal<HortinisUuid | undefined, TickedTask | null>({
    source: () => this.spaceId(),
    computation: () => null,
  });
  /**
   * Tasks due here, overdue first; a task just ticked stays in its place until its message
   * closes.
   */
  protected readonly dueTasks = computed(() => {
    const live = this.dueResource.hasValue() ? (this.dueResource.value() ?? []) : [];
    const { overdue, today } = groupTasks(live, this.today());
    const tasks = [...overdue, ...today];
    const ticked = this.ticked();
    if (ticked && !tasks.some(({ id }) => id === ticked.task.id)) {
      tasks.splice(Math.min(ticked.index, tasks.length), 0, ticked.task);
    }
    return tasks;
  });
  protected readonly doneIds = computed(() => {
    const ticked = this.ticked();
    return new Set(ticked?.done ? [ticked.task.id] : []);
  });
  protected readonly workFailed = computed(
    () =>
      !!this.plantingsResource.error() || !!this.dueResource.error() || !!this.plannedRead.error(),
  );
  /** Tasks whose completion or reopening is being written; their checkboxes wait. */
  protected readonly pendingIds = signal<ReadonlySet<HortinisUuid>>(new Set());
  private readonly spaceWork = viewChild(SpaceWork);
  /** The Done message on screen and the task it names. */
  private undoMessage: { taskId: HortinisUuid; ref: MatSnackBarRef<TextOnlySnackBar> } | null =
    null;

  protected readonly gardensFailed = this.currentGarden.failed;
  /**
   * A stale-URL correction failed, for example because storing the preferences failed. Moving
   * to another garden or space clears it, since the walk instance is reused across walk URLs.
   */
  protected readonly correctionFailed = linkedSignal({
    source: () => [this.gardenId(), this.spaceId()],
    computation: () => false,
  });
  /** A walk flow the user started (adding a space, creating a garden) is still running. */
  private readonly userFlow = signal(false);
  private readonly failed = computed(
    () => this.gardensFailed() || !!this.spacesResource.error() || this.correctionFailed(),
  );
  private readonly loaded = computed(
    () =>
      !this.failed() &&
      !this.currentGarden.gardens.isLoading() &&
      !this.spacesResource.isLoading() &&
      this.gardens() !== undefined,
  );

  /**
   * Whether the URL no longer matches the loaded lists, for example after another tab added a
   * space or deleted the garden. The walk then goes back through `walkGuard`.
   */
  private readonly urlIsStale = computed(() => {
    const gardens = this.gardens();
    if (!this.loaded() || !gardens) {
      return false;
    }
    const gardenId = this.gardenId();
    if (!gardenId) {
      return gardens.length > 0;
    }
    if (!gardens.some(({ id }) => id === gardenId)) {
      return true;
    }
    const spaces = this.spaces();
    if (!spaces) {
      return false;
    }
    const spaceId = this.spaceId();
    return spaceId ? !spaces.some(({ id }) => id === spaceId) : spaces.length > 0;
  });

  protected readonly state = computed<WalkState>(() => {
    if (this.failed()) {
      return 'error';
    }
    if (!this.loaded() || this.urlIsStale()) {
      return 'loading';
    }
    if (!this.gardenId()) {
      return this.install.beforeFirstGarden() ? 'install-first' : 'no-garden';
    }
    if (!this.spaceId()) {
      return 'no-spaces';
    }
    return this.selected() ? 'space' : 'loading';
  });

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly spaceName = viewChild<ElementRef<HTMLElement>>('spaceName');
  /** ID of a chosen space whose name takes focus once it is shown. */
  private focusPending: HortinisUuid | null = null;

  constructor() {
    // Syncs the router with live data that changed under the current URL (ADR-0024 exception).
    // A flow the user started navigates by itself, so the correction waits for it.
    effect(() => {
      if (this.urlIsStale() && !this.userFlow()) {
        untracked(() => void this.correctUrl());
      }
    });

    afterRenderEffect(() => {
      const space = this.selected();
      const name = this.spaceName();
      if (space && name && space.id === this.focusPending) {
        this.focusPending = null;
        name.nativeElement.focus();
      }
    });
  }

  /**
   * Replaces a stale URL. The walk stays in the URL's garden while it is enabled, and falls back
   * to the stored current garden only once that garden is gone.
   */
  private async correctUrl(): Promise<void> {
    const gardenId = this.gardenId();
    const keptGarden =
      gardenId && this.gardens()?.some(({ id }) => id === gardenId) ? gardenId : null;
    try {
      const target = await this.walkNavigation.resolve(keptGarden, null);
      await this.router.navigate(target, { replaceUrl: true, info: keepFocusInfo });
    } catch {
      this.correctionFailed.set(true);
    }
  }

  /** Runs `flow` with the stale-URL correction paused, so only the flow navigates. */
  private async userNavigation(flow: () => Promise<void>): Promise<void> {
    this.userFlow.set(true);
    try {
      await flow();
    } finally {
      this.userFlow.set(false);
    }
  }

  /**
   * Opens a space and records a history entry, so Back returns to the previous space. Leaving
   * the "Set up a space" state replaces its entry instead, since that URL is then stale.
   */
  protected async choose(space: Space): Promise<void> {
    if (space.id === this.spaceId()) {
      this.spaceName()?.nativeElement.focus();
      return;
    }
    this.focusPending = space.id;
    const navigated = await this.router.navigate(['/walk', space.gardenId, space.id], {
      info: keepFocusInfo,
      replaceUrl: !this.spaceId(),
    });
    // A cancelled, superseded or redirected navigation must not move focus later on.
    if (!navigated || this.spaceId() !== space.id) {
      this.focusPending = null;
    }
  }

  protected async chooseFromList(change: MatSelectionListChange): Promise<void> {
    const space = change.options[0]?.value as Space | undefined;
    if (space) {
      await this.choose(space);
    }
  }

  protected async openChooser(): Promise<void> {
    const sheet = this.bottomSheet.open<SpaceChooser, SpaceChooserData, SpaceChooserResult>(
      SpaceChooser,
      {
        // Signals, so the open sheet follows the live list.
        data: {
          gardenName: computed(() => this.garden()?.name ?? ''),
          spaces: computed(() => this.spaces() ?? []),
          currentId: this.spaceId,
        },
        ariaLabel: this.language.text('chooseSpace'),
      },
    );
    const result = await firstValueFrom(sheet.afterDismissed());
    if (result === 'add') {
      await this.addSpace();
    } else if (result) {
      await this.choose(result);
    }
  }

  protected async addSpace(): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      // The space is written while the dialog is open, so the whole flow pauses the correction.
      await this.userNavigation(() => this.openAddSpace(gardenId));
    }
  }

  private async openAddSpace(gardenId: HortinisUuid): Promise<void> {
    const dialog = this.dialog.open<AddSpace, AddSpaceData, Space>(AddSpace, {
      data: { gardenId },
      panelClass: 'hortinis-dialog',
      position: this.device.wide() ? undefined : { top: phoneDialogTop },
    });
    const space = await firstValueFrom(dialog.afterClosed());
    if (space) {
      await this.choose(space);
    }
  }

  protected async selectGarden(garden: Garden): Promise<void> {
    await this.router.navigate(['/walk', garden.id]);
  }

  /**
   * Creates a garden and opens its walk, which makes it the current garden. Leaving the
   * "Create your first garden" state replaces its entry, since that URL is then stale.
   */
  protected async createGarden(): Promise<void> {
    await this.userNavigation(async () => {
      const garden = await this.createGardenHandler.createGarden();
      if (garden) {
        await this.router.navigate(['/walk', garden.id], { replaceUrl: !this.gardenId() });
      }
    });
  }

  /** Goes on in the browser of an iPhone or iPad, to the usual first opening. */
  protected continueInBrowser(): void {
    this.install.closeHint();
    // The button is gone.
    this.heading().nativeElement.focus();
  }

  protected async logWork(plantingId: HortinisUuid | null): Promise<void> {
    const space = this.selected();
    if (space) {
      await this.logWorkHandler.logWork(
        space,
        plantingId ? { kind: 'planting', plantingId } : { kind: 'space', spaceId: space.id },
      );
    }
  }

  /**
   * The suggestion mark of a planting on a larger screen opens the suggestion. Once it is
   * answered, here or in another tab, its mark is gone, so focus goes to the planting's row.
   */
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
    if (gardenId && (await this.suggestionDialogs.open(gardenId, suggestion.id))) {
      this.spaceWork()?.focusPlanting(suggestion.plantingId);
    }
  }

  protected async addPlanting(): Promise<void> {
    const space = this.selected();
    if (space) {
      await this.plantingDialogs.add(space);
    }
  }

  /** The growing guide of a planting; closing it returns focus to the planting's menu button. */
  protected async openGuide({ id, crop, variety }: Planting): Promise<void> {
    await this.guideDialogs.open({ crop, variety });
    this.spaceWork()?.focusMenu(id);
  }

  protected async changePlanting(planting: Planting): Promise<void> {
    const space = this.selected();
    const changed = await this.plantingDialogs.change(planting, space?.name ?? '');
    if (changed && changed.spaceId !== planting.spaceId) {
      this.spaceWork()?.plantingLeft(planting.id);
    }
  }

  /**
   * Clears a finished planting. Focus moves to the Record button of a project this made ready,
   * else to the next planting; Undo brings focus back to the planting.
   */
  protected async clearPlanting(planting: Planting): Promise<void> {
    const space = this.selected();
    const result = await this.plantingDialogs.clear(planting, space?.name ?? '', () =>
      this.spaceWork()?.focusNewPlanting(planting.id),
    );
    if (!result) {
      return;
    }
    const ready = result.ready.find(({ id }) =>
      this.planned().some((view) => view.project.id === id),
    );
    if (ready) {
      this.spaceWork()?.focusRecord(ready.id);
    } else {
      this.spaceWork()?.plantingLeft(planting.id);
    }
  }

  /** Records a planned project; focus moves to the new planting, or back on Undo. */
  protected async recordProject(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    const planting = await this.projectDialogs.record(gardenId, view, () =>
      this.spaceWork()?.focusRecord(view.project.id),
    );
    if (planting) {
      this.spaceWork()?.focusNewPlanting(planting.id);
    }
  }

  /** A planned project: full screen on a phone, the Plan page's side panel on desktop. */
  protected async openProject(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    if (this.device.wide()) {
      await this.router.navigate(['/plan', gardenId], { state: { project: view.project.id } });
    } else {
      const shown = this.planned().map(({ project }) => project.id);
      const deleted = (await this.projectDialogs.open(gardenId, view.project.id)) === 'deleted';
      // Deleted or recorded there, it leaves Planned here: focus moves to the next row.
      const recorded = !this.planned().some(({ project }) => project.id === view.project.id);
      if (deleted || recorded) {
        this.spaceWork()?.projectLeft(view.project.id, shown);
      }
    }
  }

  protected async planCrop(): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.projectDialogs.form({ gardenId, spaceId: this.spaceId() });
    }
  }

  protected async removePlanting(planting: Planting): Promise<void> {
    if (await this.plantingDialogs.remove(planting)) {
      this.spaceWork()?.plantingLeft(planting.id);
    }
  }

  /**
   * Ticking completes a task and shows "Done: …" with Undo. Undo, or unticking while the
   * message shows, opens it again. Ticking another task replaces the message; the first
   * completion stays. A checkbox waits while its task is being written.
   */
  protected async toggleTask({ task, done }: TaskToggle): Promise<void> {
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
    const index = this.dueTasks().findIndex(({ id }) => id === task.id);
    const ticked: TickedTask = { task, index, done: true };
    this.ticked.set(ticked);
    const result = await this.write(task, () => this.taskService.complete(gardenId, task.id));
    if (!result.ok) {
      this.clearTicked(task);
      this.message('taskUpdateFailed');
      return;
    }
    if (!this.isTicked(task)) {
      return;
    }
    const message = this.snackBar.open(this.doneText(task), this.language.text('undo'), {
      duration: undoDuration,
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
      // The completed row leaves Due here; focus stays on the card if it was on that row.
      this.spaceWork()?.taskLeaving(task.id);
      this.ticked.set(null);
    }
  }

  /** Opens a completed task again, from its Done message or by unticking it. */
  private async undo(gardenId: HortinisUuid, task: Task): Promise<void> {
    const shown = this.ticked()?.task.id === task.id;
    if (shown) {
      // The row stays, unticked, while the task is reopened.
      this.ticked.update((ticked) => ticked && { ...ticked, done: false });
    }
    if (this.undoMessage?.taskId === task.id) {
      this.undoMessage.ref.dismiss();
    }
    const result = await this.write(task, () => this.taskService.reopen(gardenId, task.id));
    // The live list holds the reopened task, so the copy kept for the row is dropped.
    this.clearTicked(task);
    if (!result.ok) {
      this.message('taskUpdateFailed');
    } else if (shown) {
      this.spaceWork()?.focusTask(task.id);
    }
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

  /**
   * Shows a failure. A Done message on screen keeps its Undo instead; the failed row's
   * checkbox has already gone back to its stored state.
   */
  private message(key: 'taskUpdateFailed'): void {
    if (this.undoMessage) {
      return;
    }
    this.snackBar.open(this.language.text(key), undefined, {
      duration: undoDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  /** Reads the visited space's plantings and due tasks again after a failed read. */
  protected retryWork(): void {
    if (this.plantingsResource.error()) {
      this.plantingsResource.reload();
    }
    if (this.dueResource.error()) {
      this.dueResource.reload();
    }
    if (this.plannedRead.error()) {
      this.plannedRead.reload();
    }
  }

  protected async manageGardens(): Promise<void> {
    await this.router.navigate(['/gardens']);
  }

  /**
   * Runs a failed read or URL correction again. Live reads follow writes by themselves and are
   * never reloaded otherwise; a cleared correction failure lets the correction run again.
   */
  protected retry(): void {
    this.correctionFailed.set(false);
    if (this.currentGarden.gardens.error()) {
      this.currentGarden.gardens.reload();
    }
    if (this.spacesResource.error()) {
      this.spacesResource.reload();
    }
  }
}
