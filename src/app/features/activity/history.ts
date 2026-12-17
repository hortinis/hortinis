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
import { NgTemplateOutlet } from '@angular/common';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuContent, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale, dayText, nearDay } from '../../utils/day-text.rule';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { keepFocusInfo } from '../../utils/routing';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type HistoryEntry } from '../activity';
import { type Garden } from '../garden';
import { CreateGardenHandler } from '../garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../garden/current-garden';
import { GardenSwitcher } from '../garden/garden-switcher/garden-switcher';
import { type Planting } from '../planting';
import { PlantingDialogs } from '../planting/planting-dialogs';
import { plantingText } from '../planting/planting-form/planting-model';
import { PlantingService } from '../planting/planting-service';
import { ActivityService } from './activity-service';
import { historyDays } from './history-days.rule';
import { targetText } from './target-text.rule';

type HistoryState = 'loading' | 'error' | 'no-garden' | 'empty' | 'entries';
type ActivityEntry = Extract<HistoryEntry, { type: 'activity' }>;
type PlantingStartEntry = Extract<HistoryEntry, { type: 'planting-start' }>;
type ClearedEntry = Extract<HistoryEntry, { type: 'planting-cleared' }>;

/** How long a message stays, in milliseconds. */
const messageDuration = 6000;

/** The icon of each kind of entry. */
const icons: Record<ActivityEntry['activity']['work']['kind'], string> = {
  watering: 'hortinis:water',
  weeding: 'hortinis:weed',
  feeding: 'hortinis:feed',
  harvest: 'hortinis:harvest',
  other: 'hortinis:other',
  'task-done': 'hortinis:check',
  check: 'hortinis:eye',
};

/**
 * Activity history: the entries of the garden in the URL (`/history/:gardenId`) by local day,
 * newest first. `gardenPageGuard` has already checked and stored the garden. An entry's ⋮
 * deletes it with Undo, or for a Sown or Planted entry opens its planting's Change form.
 */
@Component({
  imports: [
    GardenSwitcher,
    MatButton,
    MatIcon,
    MatIconButton,
    MatMenu,
    MatMenuContent,
    MatMenuItem,
    MatMenuTrigger,
    NgTemplateOutlet,
  ],
  selector: 'hortinis-history',
  styleUrl: './history.scss',
  templateUrl: './history.html',
})
export class History {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);

  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly activities = inject(ActivityService);
  private readonly plantingDialogs = inject(PlantingDialogs);
  private readonly plantings = inject(PlantingService);
  private readonly today = inject(Today).date;

  readonly gardenId = input<HortinisUuid>();

  private readonly currentGarden = inject(CurrentGarden);
  protected readonly gardens = this.currentGarden.list;
  protected readonly garden = computed(
    () => this.gardens()?.find(({ id }) => id === this.gardenId()) ?? null,
  );

  private readonly historyResource = this.activities.history(() => this.gardenId());
  protected readonly days = computed(() =>
    this.historyResource.hasValue() ? historyDays(this.historyResource.value() ?? []) : undefined,
  );

  /** Entries being deleted or restored; their ⋮ waits. */
  protected readonly pendingIds = signal<ReadonlySet<HortinisUuid>>(new Set());
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  /** An entry whose ⋮ takes focus once it is shown. */
  private readonly focusEntryId = signal<HortinisUuid | null>(null);
  /** A planting whose Cleared entry's ⋮ takes focus once it is shown, whatever its ID. */
  private readonly focusClearedOf = signal<HortinisUuid | null>(null);

  protected readonly gardensFailed = this.currentGarden.failed;
  /** Replacing a stale URL failed; showing another garden clears it. */
  private readonly correctionFailed = linkedSignal({
    source: () => this.gardenId(),
    computation: () => false,
  });
  /** Creating a garden from this page navigates by itself, so the correction waits for it. */
  private readonly creatingGarden = signal(false);
  private readonly failed = computed(
    () => this.gardensFailed() || !!this.historyResource.error() || this.correctionFailed(),
  );

  /** Whether the URL no longer matches the gardens; the page then goes back through its guard. */
  private readonly urlIsStale = computed(() => {
    const gardens = this.gardens();
    if (!gardens || this.currentGarden.gardens.isLoading()) {
      return false;
    }
    const gardenId = this.gardenId();
    return gardenId ? !gardens.some(({ id }) => id === gardenId) : gardens.length > 0;
  });

  protected readonly state = computed<HistoryState>(() => {
    if (this.failed()) {
      return 'error';
    }
    if (this.gardens() === undefined || this.urlIsStale()) {
      return 'loading';
    }
    if (!this.gardenId()) {
      return 'no-garden';
    }
    const days = this.days();
    if (!days) {
      return 'loading';
    }
    return days.length ? 'entries' : 'empty';
  });

  constructor() {
    // Syncs the router with live data that changed under the current URL (ADR-0024 exception).
    effect(() => {
      if (this.urlIsStale() && !this.creatingGarden()) {
        untracked(() => void this.correctUrl());
      }
    });

    afterRenderEffect(() => {
      const plantingId = this.focusClearedOf();
      const entry = this.days()
        ?.flatMap((day) => day.entries)
        .find(
          (shown) => shown.type === 'planting-cleared' && shown.target.plantingId === plantingId,
        );
      if (plantingId && entry) {
        this.focusClearedOf.set(null);
        this.focusEntryId.set(entry.id);
      }
    });
    // Runs again when the entries change, since an entry may appear only once the live list has it.
    afterRenderEffect(() => {
      const id = this.focusEntryId();
      this.days();
      const more = id && untracked(() => this.moreButton(id));
      if (more) {
        this.focusEntryId.set(null);
        more.focus();
      }
    });
  }

  private async correctUrl(): Promise<void> {
    try {
      await this.router.navigate(['/history'], { replaceUrl: true, info: keepFocusInfo });
    } catch {
      this.correctionFailed.set(true);
    }
  }

  /** "Today", "Yesterday" or `undefined`, and the full day: "Tuesday 16 June". */
  protected dayHeading(date: LocalDate): { near?: string; day: string } {
    const today = this.today();
    const near = nearDay(date, today);
    return {
      near: near && this.language.text(near),
      day: dayText(date, dateLocale(this.language.language()), today, false, 'long'),
    };
  }

  protected icon(entry: HistoryEntry): string {
    if (entry.type === 'planting-cleared') {
      return 'hortinis:flag';
    }
    if (entry.type !== 'activity') {
      return entry.start === 'sown' ? 'hortinis:sown' : 'hortinis:plant';
    }
    const work = entry.activity.work;
    return work.kind === 'check' && work.check === 'emergence' ? 'hortinis:sown' : icons[work.kind];
  }

  /** "Watering", "Done: Stake tomatoes", "Mulching", "Sown"… */
  protected title(entry: HistoryEntry): string {
    if (entry.type === 'planting-start') {
      return this.language.text(entry.start);
    }
    if (entry.type === 'planting-cleared') {
      return this.language.text('cleared');
    }
    const work = entry.activity.work;
    switch (work.kind) {
      case 'task-done':
        return this.language.text('taskDone', { title: work.taskTitle });
      case 'other':
        return work.name;
      case 'check':
        if (work.check === 'emergence') {
          return this.language.text(work.observation === 'came-up' ? 'cameUp' : 'nothingCameUp');
        }
        return this.language.text(work.observation === 'dry' ? 'checkedDry' : 'checkedMoist');
      default:
        return this.language.text(work.kind);
    }
  }

  /** "2 L" for a watering with litres, else `''`. */
  protected litres(entry: HistoryEntry): string {
    if (entry.type !== 'activity' || entry.activity.work.kind !== 'watering') {
      return '';
    }
    const litres = entry.activity.work.litres;
    return litres === undefined
      ? ''
      : this.language.text('litresAmount', { amount: this.language.number(litres) });
  }

  /** "After the dry-soil check" or "Task: Water Courgette" for a watering linked to either. */
  protected link(entry: HistoryEntry): string {
    if (entry.type !== 'activity' || entry.activity.work.kind !== 'watering') {
      return '';
    }
    const task = entry.activity.work.task;
    if (task) {
      return this.language.text('taskLink', { title: task.title });
    }
    return entry.activity.suggestionId ? this.language.text('afterDryCheck') : '';
  }

  /** A Sown or Planted entry that a crop project recorded. */
  protected fromProject(entry: HistoryEntry): boolean {
    return entry.type === 'planting-start' && !!entry.projectId;
  }

  /** "Spinach goes back to North bed", under Delete entry of a Cleared entry. */
  protected backNote(entry: ClearedEntry): string {
    return this.language.text('deleteEntryNote', {
      crop: plantingText(entry.target, this.language.language()),
      space: entry.target.spaceName,
    });
  }

  /** The planting of a Cleared entry, with its day from its Sown or Planted entry. */
  private clearedPlanting(entry: ClearedEntry): Planting | undefined {
    const gardenId = this.gardenId();
    const start = (this.historyResource.value() ?? []).find(
      (other): other is PlantingStartEntry =>
        other.type === 'planting-start' && other.target.plantingId === entry.target.plantingId,
    );
    if (!gardenId || !start) {
      return undefined;
    }
    const { plantingId, spaceId, crop, variety } = entry.target;
    return {
      id: plantingId,
      gardenId,
      spaceId,
      crop,
      start: start.start,
      date: start.date,
      cleared: entry.date,
      ...(variety ? { variety } : {}),
    };
  }

  /** Change date on a Cleared entry: the Clear sheet with its day; focus returns to its ⋮. */
  protected async changeCleared(entry: ClearedEntry): Promise<void> {
    const planting = this.clearedPlanting(entry);
    if (planting) {
      await this.plantingDialogs.clear(planting, entry.target.spaceName, () =>
        this.focusEntryId.set(entry.id),
      );
      this.focusEntryId.set(entry.id);
    }
  }

  /**
   * Delete entry on a Cleared entry puts the planting back in its space, with Undo, which
   * clears it again on the same day. Focus moves as after deleting an entry.
   */
  protected async deleteCleared(entry: ClearedEntry): Promise<void> {
    if (this.pendingIds().has(entry.id)) {
      return;
    }
    const entries = this.days()?.flatMap((day) => day.entries) ?? [];
    const index = entries.findIndex(({ id }) => id === entry.id);
    const neighbour = entries[index + 1] ?? entries[index - 1];
    const plantingId = entry.target.plantingId;
    const result = await this.write(entry.id, () => this.plantings.unclear(plantingId));
    if (!result.ok) {
      this.message('entryDeleteFailed');
      return;
    }
    if (neighbour) {
      this.focusEntryId.set(neighbour.id);
    } else {
      afterNextRender(() => this.heading().nativeElement.focus(), { injector: this.injector });
    }
    const message = this.snackBar.open(
      this.language.text('backInSpace', {
        crop: plantingText(entry.target, this.language.language()),
        space: entry.target.spaceName,
      }),
      this.language.text('undo'),
      { duration: messageDuration, panelClass: 'hortinis-snackbar' },
    );
    message.onAction().subscribe(() => {
      void this.write(entry.id, () => this.plantings.clear(plantingId, entry.date, entry.id)).then(
        (undone) => (undone.ok ? this.focusClearedOf.set(plantingId) : this.message('undoFailed')),
      );
    });
    await firstValueFrom(message.afterDismissed());
  }

  /** A check entry, marked with the amber tint of what Hortinis suggests from it. */
  protected isCheck(entry: HistoryEntry): boolean {
    return entry.type === 'activity' && entry.activity.work.kind === 'check';
  }

  /** The note under Delete: a Done entry reopens its task; a Dry check closes its suggestion. */
  protected menuNote(entry: HistoryEntry): MessageKey | undefined {
    if (this.isDone(entry)) {
      return 'reopensTask';
    }
    if (entry.type !== 'activity' || entry.activity.work.kind !== 'check') {
      return undefined;
    }
    // The entry does not hold its suggestion's state, so each note holds in every case.
    if (!entry.activity.suggestionId) {
      return undefined;
    }
    const work = entry.activity.work;
    if (work.check === 'emergence') {
      return work.observation === 'came-up' ? 'cameUpDeleteNote' : 'nothingDeleteNote';
    }
    return work.observation === 'dry' ? 'closesSuggestionNote' : 'reopensSuggestionNote';
  }

  protected target(entry: HistoryEntry): string {
    return entry.target ? targetText(entry.target, this.language.language()) : '';
  }

  protected note(entry: HistoryEntry): string {
    return entry.type === 'activity' ? (entry.activity.note ?? '') : '';
  }

  /** A Done entry, or a Watering recorded by marking a suggested task done: both reopen it. */
  protected isDone(entry: HistoryEntry): boolean {
    if (entry.type !== 'activity') {
      return false;
    }
    const work = entry.activity.work;
    return work.kind === 'task-done' || (work.kind === 'watering' && work.task !== undefined);
  }

  /**
   * Deletes an entry at once with Undo. A Done entry, or a Watering a suggested task recorded,
   * opens its task again, and Undo completes it again. Focus moves to the next entry's ⋮, the previous one at the end, or the heading.
   */
  protected async deleteEntry(entry: ActivityEntry): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId || this.pendingIds().has(entry.id)) {
      return;
    }
    const entries = this.days()?.flatMap((day) => day.entries) ?? [];
    const index = entries.findIndex(({ id }) => id === entry.id);
    const neighbour = entries[index + 1] ?? entries[index - 1];
    const result = await this.write(entry.id, () =>
      this.activities.deleteEntry(gardenId, entry.id),
    );
    if (!result.ok) {
      this.message('entryDeleteFailed');
      return;
    }
    if (neighbour) {
      this.focusEntryId.set(neighbour.id);
    } else {
      afterNextRender(() => this.heading().nativeElement.focus(), { injector: this.injector });
    }
    const message = this.snackBar.open(
      this.language.text(this.isDone(entry) ? 'entryDeletedReopened' : 'entryDeleted'),
      this.language.text('undo'),
      { duration: messageDuration, panelClass: 'hortinis-snackbar' },
    );
    message.onAction().subscribe(() => void this.restore(entry));
    await firstValueFrom(message.afterDismissed());
  }

  /** Undoes a delete; the restored entry's ⋮ takes focus. */
  private async restore(entry: ActivityEntry): Promise<void> {
    const result = await this.write(entry.id, () => this.activities.restoreEntry(entry.activity));
    if (result.ok) {
      this.focusEntryId.set(entry.id);
    } else {
      this.message('undoFailed');
    }
  }

  /**
   * Opens Change planting for a Sown or Planted entry over History. The entry follows the
   * planting, and focus returns to its ⋮ wherever it now appears.
   */
  protected async changePlanting(entry: PlantingStartEntry): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    const { plantingId, spaceId, spaceName, crop, variety } = entry.target;
    // A cleared planting keeps its start on or before its cleared day.
    const cleared = (this.historyResource.value() ?? []).find(
      (other) => other.type === 'planting-cleared' && other.target.plantingId === plantingId,
    )?.date;
    const planting: Planting = {
      id: plantingId,
      gardenId,
      spaceId,
      crop,
      start: entry.start,
      date: entry.date,
      ...(variety ? { variety } : {}),
      ...(cleared ? { cleared } : {}),
    };
    await this.plantingDialogs.change(planting, spaceName);
    this.focusEntryId.set(entry.id);
  }

  private moreButton(id: HortinisUuid): HTMLElement | null {
    return this.document.querySelector<HTMLElement>(`[data-entry="${id}"] .more`);
  }

  private async write<T>(id: HortinisUuid, command: () => Promise<T>): Promise<T> {
    this.pendingIds.update((ids) => new Set([...ids, id]));
    try {
      return await command();
    } finally {
      this.pendingIds.update((ids) => new Set([...ids].filter((pending) => pending !== id)));
    }
  }

  private message(key: MessageKey): void {
    this.snackBar.open(this.language.text(key), undefined, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  protected async selectGarden(garden: Garden): Promise<void> {
    await this.router.navigate(['/history', garden.id]);
  }

  /** Creates a garden and shows its history; leaving "Create your first garden" replaces it. */
  protected async createGarden(): Promise<void> {
    this.creatingGarden.set(true);
    try {
      const garden = await this.createGardenHandler.createGarden();
      if (garden) {
        await this.router.navigate(['/history', garden.id], { replaceUrl: !this.gardenId() });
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
    if (this.historyResource.error()) {
      this.historyResource.reload();
    }
  }
}
