import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Location, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog, type MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { Device, phoneDialogTop } from '../../utils/device';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { CurrentGarden } from '../garden/current-garden';
import { closeOnBack } from '../guide/close-watcher';
import { type PlantName } from '../planting';
import { CropCatalog } from '../planting/crop-catalog';
import { plantNameText, typedCrop } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type SeasonCreation, type SeasonRow } from '../season-draft';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { AddSpace, type AddSpaceData } from '../walk/add-space';
import { DiscardDraft } from './discard-draft';
import { SeasonCrop } from './season-crop';
import { sameRow } from './season-crop-model';
import { SeasonFollowUp } from './season-follow-up';
import { SeasonList } from './season-list';
import { SeasonReview } from './season-review';
import { SeasonSaving } from './season-saving';
import { SeasonService } from './season-service';
import { type SeasonSpacingData, type SpacingChoice } from './season-spacing';
import { type SeasonField, SeasonTable } from './season-table';
import { mainEstimate, rowView } from './season-text';

type SeasonState = 'loading' | 'error' | 'ready';

/** A crop name typed in full while the catalog loads. */
interface EnteredName {
  id: HortinisUuid;
  text: string;
  /** Called once it is in the draft, or dropped with it. */
  done: () => void;
}

/** Where each part of the editor takes focus. */
const fieldSelectors: Record<SeasonField, string> = {
  crop: '[data-field="crop"] input',
  space: '[data-field="space"] :is(mat-select, button)',
  start: '[data-field="start"] button',
  dates: '[data-field="dates"] .window-start input',
  amount: '[data-field="amount"] input',
};

/**
 * The season draft (`/plan/:gardenId/season`): the crops the gardener wants, saved as they
 * change, then a review that creates their crop projects together. A phone shows the list, a
 * crop and the review one at a time; from 760 px a table has the selected crop beside it.
 */
@Component({
  host: { '(focusin)': 'worksIn($event)', '(input)': 'worksIn($event)' },
  imports: [
    MatButton,
    MatIcon,
    MatIconButton,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    NgTemplateOutlet,
    SeasonCrop,
    SeasonList,
    SeasonReview,
    SeasonTable,
  ],
  selector: 'hortinis-season',
  styleUrl: './season.scss',
  templateUrl: './season.html',
})
export class Season {
  protected readonly language = inject(AppLanguage);
  protected readonly wide = inject(Device).wide;
  private readonly service = inject(SeasonService);
  private readonly followUp = inject(SeasonFollowUp);
  private readonly currentGarden = inject(CurrentGarden);
  private readonly evidence = inject(CatalogEvidenceService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly dialog = inject(MatDialog);
  private readonly announcer = inject(LiveAnnouncer);

  readonly gardenId = input<HortinisUuid>();
  protected readonly saving = new SeasonSaving(() => this.gardenId());

  protected readonly garden = computed(() =>
    this.currentGarden.list()?.find(({ id }) => id === this.gardenId()),
  );
  private readonly spacesResource = inject(SpaceService).spaces(() => this.gardenId());
  protected readonly spaces = computed<readonly Space[]>(() =>
    this.spacesResource.hasValue() ? this.spacesResource.value() : [],
  );
  private readonly catalogResource = inject(CropCatalog).crops();
  protected readonly catalog = computed(() =>
    this.catalogResource.hasValue() ? this.catalogResource.value() : undefined,
  );
  /** Whether the catalog is read, or cannot be: a typed name can then be told apart. */
  private readonly catalogSettled = computed(
    () => !!this.catalog() || !!this.catalogResource.error(),
  );
  /** The names entered while the catalog loads, in order. */
  private readonly entered = signal<readonly EnteredName[]>([]);
  /** Ends once the names entered are added. */
  private entering = Promise.resolve();
  /** Whether the draft was discarded, once the latest discard ends. */
  private discarded = Promise.resolve(false);
  private readonly rows = computed(() => this.saving.rows() ?? []);
  protected readonly factsRead = this.evidence.seasonFacts(() => this.saving.rows());
  protected readonly views = computed(() =>
    this.rows().map((row) => rowView(row, this.spaces(), this.factsRead.value()?.get(row.id))),
  );

  protected readonly view = signal<'list' | 'review'>('list');
  private readonly selectedId = signal<HortinisUuid | null>(null);
  /** Whether a crop is being edited: full screen on a phone, over the table when narrow. */
  protected readonly editing = signal(false);
  private readonly openCrop = viewChild(SeasonCrop);
  /** A crop being added, in the draft from its first name on. */
  private readonly newRow = signal<SeasonRow | null>(null);
  /** The crop the editor shows. A larger screen always shows one. */
  protected readonly selected = computed(() => {
    const [id, added, rows] = [this.selectedId(), this.newRow(), this.rows()];
    const found = rows.find((row) => row.id === id) ?? (added?.id === id ? added : undefined);
    return found ?? (this.wide() ? rows[0] : undefined);
  });
  protected readonly editor = computed(() => {
    const row = this.selected();
    return row && (this.wide() ? this.view() === 'list' : this.editing()) ? [row] : [];
  });
  protected readonly reviewing = computed(() => this.view() === 'review' && !this.editor().length);
  protected readonly selectedName = computed(() => {
    const row = this.selected();
    return (row && plantingText(row, this.language.language())) || this.language.text('newCrop');
  });
  protected readonly facts = computed(() => {
    const id = this.selected()?.id;
    return id && this.factsRead.value()?.get(id);
  });
  protected readonly windows = this.evidence.windows(() => {
    const row = this.selected();
    return row && !this.isBlank(row) ? { crop: row.crop, variety: row.variety } : undefined;
  });

  protected readonly creating = signal(false);
  /** The creation waiting for the crops entered, which going back from the review cancels. */
  private waiting: object | null = null;
  protected readonly problem = signal<MessageKey | null>(null);
  /** Kept for a retry, so it never creates a project twice. */
  private creation: SeasonCreation | null = null;
  /** The crops of a creation refused because the draft changed or lost them in another tab. */
  private readonly refused = signal<readonly HortinisUuid[] | null>(null);
  /** Set while the page itself takes a crop out or leaves, which is no news from another tab. */
  private readonly removing = signal(false);
  private readonly correctionFailed = signal(false);
  private focused = false;
  private leaving = false;
  /**
   * Whether the gardener was last in a crop's fields or typing the next crop. Kept while focus
   * is on a message, whose Undo must not take them elsewhere.
   */
  private busy = false;
  /** Set once the page is gone: a message or a write that ends later moves nothing on it. */
  private destroyed = false;

  private readonly urlIsStale = computed(
    () => !!this.currentGarden.list() && !this.currentGarden.gardens.isLoading() && !this.garden(),
  );
  protected readonly state = computed<SeasonState>(() => {
    if (
      this.currentGarden.failed() ||
      this.spacesResource.error() ||
      this.saving.draft.error() ||
      this.correctionFailed()
    ) {
      return 'error';
    }
    return this.garden() && this.spacesResource.hasValue() && this.saving.rows()
      ? 'ready'
      : 'loading';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      void this.addEntered();
    });
    // Saves the names entered once the catalog is read (IndexedDB is outside Angular, ADR-0024).
    effect(() => {
      if (this.entered().length && this.catalogSettled()) {
        untracked(() => void this.addEntered());
      }
    });
    // The page moves focus itself when it opens.
    afterRenderEffect(() => {
      if (this.state() === 'ready' && !this.focused) {
        this.focused = true;
        untracked(() =>
          this.focus(...(this.wide() && !this.rows().length ? ['#season-add'] : []), 'h1'),
        );
      }
    });
    // The phone's Back closes the review, and a crop above it first.
    effect((cleanup) => {
      if (!this.wide() && this.view() === 'review') {
        cleanup(closeOnBack(() => this.closeReview()));
      }
    });
    effect((cleanup) => {
      if (!this.wide() && this.editing()) {
        cleanup(closeOnBack(() => this.closeEditor()));
      }
    });
    // Follows crops that leave the draft in another tab.
    effect(() => {
      const [id, rows] = [this.selectedId(), this.saving.rows()];
      const added = this.newRow()?.id === id;
      if (!id || !rows || added || this.removing() || rows.some((row) => row.id === id)) {
        return;
      }
      untracked(() => {
        const editing = this.editing();
        this.selectedId.set(null);
        this.editing.set(false);
        if (editing && !this.creating()) {
          this.followUp.show(this.language.text('cropLeftDraft'));
          this.focusLater('h1');
        }
      });
    });
    effect(() => {
      const [rows, refused] = [this.saving.rows(), this.refused()];
      const gone =
        this.view() === 'review' &&
        !this.newRow() &&
        !this.removing() &&
        rows &&
        (!rows.length || refused?.every((id) => rows.every((row) => row.id !== id)));
      if (gone) {
        untracked(() => {
          // The page's own creation empties the draft too, and leaves by itself.
          if (!this.creating()) {
            this.followUp.show(this.language.text('cropsGoneElsewhere'));
            void this.leave();
          }
        });
      }
    });
    // Syncs the router with live data that changed under the current URL (ADR-0024 exception).
    effect(() => {
      if (this.urlIsStale()) {
        untracked(() => void this.correctUrl());
      }
    });
  }

  // Crops

  protected changeRow(row: SeasonRow): void {
    if (this.isBlank(row)) {
      this.newRow.set(row);
      // Its name was erased while it was being added.
      if (this.rows().some(({ id }) => id === row.id)) {
        this.saving.withdraw(row.id);
      }
      return;
    }
    this.saving.save(row);
    if (this.newRow()?.id === row.id) {
      this.newRow.set(null);
    }
  }

  /**
   * Saves what was just entered in the open crop, which its form does only when the page renders:
   * the crop may have left the screen by then. It is compared with the row as last changed, which
   * the form may not show yet.
   */
  protected saveOpenCrop(): void {
    const crop = this.openCrop();
    const id = crop?.row().id;
    const added = this.newRow();
    const row = this.rows().find((other) => other.id === id) ?? (added?.id === id ? added : null);
    if (!crop || !row) {
      return;
    }
    const pending = crop.pending(row);
    if (!sameRow(pending, row)) {
      this.changeRow(pending);
    }
  }

  /** Phone: a new crop on its own screen. It joins the draft once it has a name. */
  protected addCrop(): void {
    this.saveOpenCrop();
    const row: SeasonRow = {
      id: generateUuidV7(),
      crop: { source: 'own', name: '' },
      start: 'sown',
    };
    this.newRow.set(row);
    this.selectedId.set(row.id);
    this.editing.set(true);
    this.focusLater(fieldSelectors.crop);
  }

  /** Desktop: adds a crop from the table's last line, where focus stays for the next one. */
  protected addNamed(crop: PlantName, id = generateUuidV7(), late = false): void {
    const row: SeasonRow = { id, crop, start: 'sown' };
    this.saveOpenCrop();
    this.saving.save(row);
    // One added late, once the catalog is read, leaves a gardener who has moved on in place.
    if (!late || document.activeElement === this.host.querySelector('#season-add')) {
      this.selectedId.set(id);
    }
    const name = plantNameText(crop, this.language.language()).text;
    void this.announcer.announce(this.language.text('cropAdded', { crop: name }), 'polite');
  }

  /**
   * Adds the crop of a name typed in full. One entered while the catalog loads is added once it
   * is read, in the order entered; if the page is left first, it is added as an own name.
   */
  protected enterNamed(text: string): void {
    if (this.catalogSettled() && !this.entered().length) {
      this.addNamed(this.typedCrop(text));
      return;
    }
    this.entering = new Promise((done) =>
      this.entered.update((names) => [...names, { id: generateUuidV7(), text, done }]),
    );
  }

  /** Adds the names entered while the catalog loaded, unless the draft was discarded. */
  private async addEntered(): Promise<void> {
    const discarded = await this.discarded;
    const names = this.entered();
    this.entered.set([]);
    for (const { id, text, done } of names) {
      if (!discarded) {
        this.addNamed(this.typedCrop(text), id, true);
      }
      done();
    }
  }

  private typedCrop(text: string): PlantName {
    return typedCrop(text, this.catalog(), this.language.language());
  }

  protected select(row: SeasonRow): void {
    this.saveOpenCrop();
    this.selectedId.set(row.id);
  }

  /** Edits a crop from a field, or from the first one it still needs. */
  protected edit(row: SeasonRow, field?: SeasonField): void {
    this.saveOpenCrop();
    this.selectedId.set(row.id);
    this.editing.set(true);
    const need = this.views().find((view) => view.row.id === row.id)?.needs[0];
    const missing = need === 'space-size' ? 'amount' : need;
    this.focusLater(fieldSelectors[field ?? missing ?? 'crop']);
  }

  /** Phone: opens a crop at its top. */
  protected open(row: SeasonRow): void {
    this.selectedId.set(row.id);
    this.editing.set(true);
    this.focusLater('h1');
  }

  /** Finish: the first thing missing. A phone's Done then returns to the review. */
  protected finish(row: SeasonRow): void {
    // Crops refused before that leave the draft now must not take the gardener from this one.
    this.refused.set(null);
    if (this.wide()) {
      this.closeReview();
    }
    this.edit(row);
  }

  /** Done, Back or Escape: to the crop in the list, or to the review it was opened from. */
  protected closeEditor(): void {
    this.saveOpenCrop();
    const id = this.selected()?.id;
    this.editing.set(false);
    this.newRow.set(null);
    this.focusLater(
      ...(this.view() === 'review' ? [`[data-finish="${id}"]`] : []),
      ...(this.view() === 'list' ? [`[data-row="${id}"] :is(.open, .name)`] : []),
      'h1',
    );
  }

  protected escape(event: Event): void {
    if (this.wide() && !event.defaultPrevented) {
      event.preventDefault();
      this.closeEditor();
    }
  }

  protected async remove(row: SeasonRow): Promise<void> {
    const rows = this.rows();
    const index = rows.findIndex(({ id }) => id === row.id);
    const next = rows[index + 1] ?? rows[index - 1];
    if (index < 0) {
      this.closeEditor();
      return;
    }
    this.removing.set(true);
    const removed = await this.saving.remove(row.id);
    if (!removed) {
      this.removing.set(false);
      this.followUp.show(this.language.text('cropRemoveFailed'));
      return;
    }
    // A crop taken out here is no news from another tab.
    this.refused.update((ids) => {
      const left = ids?.filter((id) => id !== row.id);
      return left?.length ? left : null;
    });
    this.selectedId.set(next?.id ?? null);
    this.editing.set(false);
    if (!next) {
      this.view.set('list');
    }
    this.removing.set(false);
    this.focusLater(
      ...(next ? [`[data-row="${next.id}"] :is(.open, .name)`] : []),
      '#season-add',
      '.add-crop',
      'h1',
    );
    const crop = plantingText(row, this.language.language());
    this.followUp
      .show(this.language.text('cropRemoved', { crop }), this.language.text('undo'))
      .onAction()
      .subscribe(() => {
        this.saving.save(row);
        if (!this.destroyed && !this.editing() && !this.busy) {
          this.selectedId.set(row.id);
          this.focusLater(`[data-row="${row.id}"] :is(.open, .name)`);
        }
      });
  }

  protected async chooseSpacing(): Promise<void> {
    const row = this.selected();
    const facts = this.facts();
    if (!row || !facts || facts.status !== 'facts') {
      return;
    }
    const { SeasonSpacingDialog: component } = await import('./season-spacing');
    const wide = this.wide();
    const ref = this.dialog.open<InstanceType<typeof component>, SeasonSpacingData, SpacingChoice>(
      component,
      {
        ...sheetDialogConfig(wide, {
          row,
          space: this.spaces().find(({ id }) => id === row.spaceId),
          facts,
          cropName: plantNameText(row.crop, this.language.language()).text,
        }),
        autoFocus: 'first-heading',
        ...(wide ? { width: '1040px', maxWidth: 'calc(100vw - 48px)' } : {}),
      },
    );
    const choice = await this.closed(ref);
    const current = this.rows().find(({ id }) => id === row.id);
    if (!choice || !current) {
      return;
    }
    const changed: SeasonRow = { ...current };
    if (choice === 'default') {
      delete changed.spacing;
    } else {
      changed.spacing = choice;
    }
    if (sameRow(changed, current)) {
      return;
    }
    this.saving.save(changed);
    const estimate = rowView(changed, this.spaces(), facts).estimate;
    const text = estimate && mainEstimate(estimate, this.language);
    if (text) {
      void this.announcer.announce(text, 'polite');
    }
  }

  protected async addSpace(): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    const dialog = this.dialog.open<AddSpace, AddSpaceData, Space>(AddSpace, {
      data: { gardenId },
      panelClass: 'hortinis-dialog',
      position: this.wide() ? undefined : { top: phoneDialogTop },
    });
    const space = await this.closed(dialog);
    if (space && this.editor().length) {
      this.focusLater('[data-field="space"] mat-select', fieldSelectors.crop);
    }
  }

  // Review and create

  /** Opens the review, with the problem of a creation that failed while it was closed. */
  protected review(): void {
    this.saveOpenCrop();
    this.editing.set(false);
    this.view.set('review');
    this.focusLater('h1');
  }

  protected closeReview(): void {
    if (this.waiting) {
      this.waiting = null;
      this.creating.set(false);
    }
    this.problem.set(null);
    this.refused.set(null);
    this.view.set('list');
    this.focusLater('h1');
  }

  /** Creates the crops confirmed once, whatever the taps and retries, then shows the Plan page. */
  protected async create(): Promise<void> {
    const gardenId = this.gardenId();
    const confirmed = this.readyRows();
    if (!gardenId || this.creating() || !confirmed.length) {
      return;
    }
    this.creating.set(true);
    this.problem.set(null);
    this.refused.set(null);
    // A crop left out would start a new draft once the ready ones are created.
    const waiting = (this.waiting = {});
    await this.entering;
    if (this.waiting !== waiting) {
      return;
    }
    this.waiting = null;
    const saved = await this.saving.settled();
    if (!saved) {
      this.notCreated('seasonSaveFailed');
      return;
    }
    if (this.destroyed) {
      // The draft is no longer read. One the gardener discarded meanwhile needs no message.
      this.notCreated((await this.discarded) ? null : 'createProjectsFailed');
      return;
    }
    const ready = this.readyRows();
    if (!confirmed.every((row) => ready.some((other) => sameRow(other, row)))) {
      this.refuse(confirmed);
      return;
    }
    const kept = this.creation;
    const creation =
      kept?.rows.length === confirmed.length &&
      kept.rows.every(({ row }, index) => sameRow(row, confirmed[index]!))
        ? kept
        : this.service.prepare(confirmed);
    this.creation = creation;
    const left = this.rows().length - confirmed.length;
    try {
      const result = await this.service.create(gardenId, creation);
      if (!result.ok) {
        this.refuse(confirmed);
        return;
      }
    } catch {
      this.notCreated('createProjectsFailed');
      return;
    }
    this.followUp.created(gardenId, creation, left);
    await this.leave();
  }

  private readyRows(): SeasonRow[] {
    return this.views().flatMap(({ row, needs }) => (needs.length ? [] : [row]));
  }

  /** The draft changed in another tab. When the crops are gone, the review says so and closes. */
  private refuse(rows: readonly SeasonRow[]): void {
    this.creation = null;
    this.refused.set(rows.map(({ id }) => id));
    this.notCreated('draftChangedElsewhere');
  }

  private notCreated(problem: MessageKey | null): void {
    this.creating.set(false);
    this.problem.set(problem);
    if (problem && (this.destroyed || !this.reviewing())) {
      this.followUp.show(this.language.text(problem));
    }
    this.focusLater('.foot [role="alert"]');
  }

  // Leaving

  /** Discards the draft: at once without crops, else once confirmed. */
  protected async discard(): Promise<void> {
    const gardenId = this.gardenId();
    const count = this.rows().length;
    if (!gardenId) {
      return;
    }
    if (count) {
      const ref = this.dialog.open<DiscardDraft, number, boolean>(DiscardDraft, {
        data: count,
        role: 'alertdialog',
        autoFocus: '.keep',
        panelClass: 'hortinis-dialog',
      });
      if (!(await this.closed(ref))) {
        return;
      }
    }
    this.removing.set(true);
    this.discarded = this.discardDraft(gardenId);
    if (!(await this.discarded)) {
      this.removing.set(false);
      this.followUp.show(this.language.text('discardFailed'));
      return;
    }
    this.followUp.discarded();
    await this.leave();
  }

  private async discardDraft(gardenId: HortinisUuid): Promise<boolean> {
    await this.saving.settled();
    try {
      return (await this.service.discard(gardenId)).ok;
    } catch {
      return false;
    }
  }

  /** To the Plan page, once: back in the history when the gardener came from it. */
  protected async leave(): Promise<void> {
    if (this.leaving || this.destroyed) {
      return;
    }
    this.leaving = true;
    const plan = `/plan/${this.gardenId()}`;
    const previous = this.router.lastSuccessfulNavigation()?.previousNavigation?.finalUrl;
    if (previous?.toString() === plan) {
      this.location.back();
    } else {
      let left = false;
      try {
        left = await this.router.navigateByUrl(plan, { replaceUrl: true });
      } finally {
        // After a failed navigation the page is still here, and can be left again.
        this.leaving = left;
      }
    }
  }

  protected retry(): void {
    this.correctionFailed.set(false);
    for (const read of [this.currentGarden.gardens, this.spacesResource, this.saving.draft]) {
      if (read.error()) {
        read.reload();
      }
    }
  }

  private async correctUrl(): Promise<void> {
    try {
      await this.router.navigate(['/plan'], { replaceUrl: true });
    } catch {
      this.correctionFailed.set(true);
    }
  }

  /**
   * Waits for a dialog's result. The phone's Back closes the dialog, not what is under it, and
   * does nothing while the dialog is saving.
   */
  private async closed<C, R>(dialog: MatDialogRef<C, R>): Promise<R | undefined> {
    let stopWatching: () => void = () => undefined;
    const watch = () => {
      stopWatching = closeOnBack(() => (dialog.disableClose ? watch() : dialog.close()));
    };
    watch();
    const result = await firstValueFrom(dialog.afterClosed());
    stopWatching();
    return result;
  }

  protected worksIn(event: Event): void {
    this.busy = !!(event.target as HTMLElement).closest('.editor, #season-add');
  }

  private isBlank({ crop }: SeasonRow): boolean {
    return crop.source === 'own' && !crop.name;
  }

  /** Focuses the first element found once the page has rendered its latest state. */
  private focusLater(...selectors: string[]): void {
    if (!this.destroyed) {
      afterNextRender(() => this.focus(...selectors), { injector: this.injector });
    }
  }

  private focus(...selectors: string[]): void {
    const target = selectors
      .map((selector) => this.host.querySelector<HTMLElement>(selector))
      .find((element) => !!element);
    target?.focus();
    // The page itself may focus the line for the next crop; nothing is typed there yet.
    if (target?.id === 'season-add') {
      this.busy = false;
    }
  }
}
