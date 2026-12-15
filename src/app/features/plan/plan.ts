import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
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
import { type FieldTree, FormField, FormRoot, form } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { Device, phoneDialogTop } from '../../utils/device';
import { keepFocusInfo } from '../../utils/routing';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Garden } from '../garden';
import { CreateGardenHandler } from '../garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../garden/current-garden';
import { GardenService } from '../garden/garden-service';
import { GardenSwitcher } from '../garden/garden-switcher/garden-switcher';
import { type Planting } from '../planting';
import { PlantingService } from '../planting/planting-service';
import { type Rectangle, type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { AddSpace, type AddSpaceData } from '../walk/add-space';
import { drawnSpaces, GardenPlan, type PlanSpace } from './garden-plan';
import { readSize, type SizeTexts } from './garden-size';
import { sizeText } from './metres.rule';
import { PlanDialogs } from './plan-dialogs';
import { PlanEditor } from './plan-editor';
import { checkRectangle, freeSpot, newSpaceSize } from './plan-geometry.rule';
import { PlacementFields, placementProblemText } from './placement-fields';
import { SpaceDetail } from './space-detail';

const messageDuration = 6000;

type PlanState = 'loading' | 'error' | 'no-garden' | 'ready';

/**
 * The Plan page (`/plan/:gardenId`): the garden's size, its plan with the drawn spaces, and
 * every space with the way to put it on the plan. On a phone a space opens in a sheet and is
 * placed full screen; from 760 px a space opens in the side panel and Edit plan places spaces
 * in the page, with the keyboard too.
 */
@Component({
  imports: [
    FormField,
    FormRoot,
    GardenPlan,
    GardenSwitcher,
    MatButton,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    PlacementFields,
    PlanEditor,
    SpaceDetail,
  ],
  selector: 'hortinis-plan',
  styleUrl: './plan.scss',
  templateUrl: './plan.html',
})
export class Plan {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly currentGarden = inject(CurrentGarden);
  private readonly gardenService = inject(GardenService);
  private readonly spaceService = inject(SpaceService);
  private readonly planDialogs = inject(PlanDialogs);
  private readonly createGardenHandler = inject(CreateGardenHandler);

  readonly gardenId = input<HortinisUuid>();

  protected readonly gardens = this.currentGarden.list;
  protected readonly garden = computed(
    () => this.gardens()?.find(({ id }) => id === this.gardenId()) ?? null,
  );
  protected readonly size = computed(() => this.garden()?.size);
  private readonly spacesResource = this.spaceService.spaces(() => this.gardenId());
  private readonly plantingsResource = inject(PlantingService).gardenPlantings(() =>
    this.gardenId(),
  );

  /** The garden's spaces in walk order, with how many plantings grow in each. */
  protected readonly spaces = computed<PlanSpace[] | undefined>(() => {
    if (!this.spacesResource.hasValue() || !this.plantingsResource.hasValue()) {
      return undefined;
    }
    const plantings = this.plantingsResource.value();
    return this.spacesResource.value().map((space: Space, index) => ({
      id: space.id,
      name: space.name,
      number: index + 1,
      rectangle: space.rectangle,
      growing: plantings.filter(({ planting }) => planting.spaceId === space.id).length,
    }));
  });
  protected readonly undrawn = computed(() =>
    (this.spaces() ?? []).filter(({ rectangle }) => !rectangle),
  );
  protected readonly anyDrawn = computed(() => (this.spaces() ?? []).some((s) => s.rectangle));
  protected readonly undrawnText = computed(() => {
    const undrawn = this.undrawn();
    const list = new Intl.ListFormat(this.language.language(), {
      style: 'long',
      type: 'conjunction',
    }).format(undrawn.map(({ name }) => name));
    return this.language.text(
      this.language.plural(undrawn.length, 'notOnPlanOne', 'notOnPlanOther'),
      { count: undrawn.length, list },
    );
  });

  /** The space shown in the desktop side panel. */
  protected readonly selectedId = linkedSignal<HortinisUuid | undefined, HortinisUuid | null>({
    source: () => this.gardenId(),
    computation: () => null,
  });
  protected readonly selected = computed(
    () => this.spaces()?.find(({ id }) => id === this.selectedId()) ?? null,
  );
  protected readonly selectedPlantings = computed<Planting[] | undefined>(() =>
    this.plantingsResource.hasValue()
      ? this.plantingsResource
          .value()
          .flatMap(({ planting }) => (planting.spaceId === this.selectedId() ? [planting] : []))
      : undefined,
  );

  // Desktop Edit plan: the space being placed, its draft and whether it is being drawn.
  protected readonly editing = linkedSignal({
    source: () => this.gardenId(),
    computation: () => false,
  });
  // Each resets when the page shows another garden.
  protected readonly editedId = linkedSignal<HortinisUuid | undefined, HortinisUuid | null>({
    source: () => this.gardenId(),
    computation: () => null,
  });
  protected readonly draft = linkedSignal<HortinisUuid | undefined, Rectangle | undefined>({
    source: () => this.gardenId(),
    computation: () => undefined,
  });
  protected readonly drawingId = linkedSignal<HortinisUuid | undefined, HortinisUuid | null>({
    source: () => this.gardenId(),
    computation: () => null,
  });
  /** A save or removal is under way; the editor is blocked until it ends. */
  protected readonly editSaving = signal(false);
  protected readonly editFailed = linkedSignal({
    source: () => this.gardenId(),
    computation: () => false,
  });
  protected readonly edited = computed(
    () => this.spaces()?.find(({ id }) => id === this.editedId()) ?? null,
  );
  protected readonly editProblems = computed(() => {
    const draft = this.draft();
    const size = this.size();
    if (!draft || !size) {
      return [];
    }
    return checkRectangle(
      draft,
      size,
      drawnSpaces(this.spaces() ?? [], this.editedId() ?? undefined),
    ).filter(({ kind }) => kind !== 'invalid');
  });
  protected readonly editProblemText = computed(() =>
    this.editProblems()
      .map((problem) => placementProblemText(this.language, problem))
      .join(' '),
  );
  protected readonly overlapId = computed(() => {
    const overlap = this.editProblems().find(({ kind }) => kind === 'overlap');
    return overlap?.kind === 'overlap' ? overlap.space.id : null;
  });
  /**
   * Where focus goes once the live read shows a space's change: the selectors to try, the
   * space, whether it was on the plan before the write, and what had focus then.
   */
  private readonly pendingFocus = linkedSignal<
    HortinisUuid | undefined,
    {
      selectors: string[];
      spaceId: HortinisUuid;
      drawn: boolean;
      start: Element | null;
    } | null
  >({ source: () => this.gardenId(), computation: () => null });
  /** Set once the page is gone: a write that ends later changes nothing on it. */
  private destroyed = false;
  /** Focus moved by the page to a space; it must not choose that space again. */
  private focusing = false;

  private readonly editAlert = viewChild<ElementRef<HTMLElement>>('editAlert');

  // The size form shown in place of the plan while the garden has no size.
  protected readonly sizeFailed = linkedSignal({
    source: () => this.gardenId(),
    computation: () => false,
  });
  private readonly sizeModel = linkedSignal<HortinisUuid | undefined, SizeTexts>({
    source: () => this.gardenId(),
    computation: () => ({ width: '', length: '' }),
  });
  protected readonly sizeForm = form(this.sizeModel, {
    submission: { action: async (fields) => this.saveSize(fields) },
  });

  protected readonly gardensFailed = this.currentGarden.failed;
  /** Replacing a stale URL failed; showing another garden clears it. */
  private readonly correctionFailed = linkedSignal({
    source: () => this.gardenId(),
    computation: () => false,
  });
  /** Creating a garden from this page navigates by itself, so the correction waits for it. */
  private readonly creatingGarden = signal(false);
  protected readonly failed = computed(
    () =>
      this.gardensFailed() ||
      !!this.spacesResource.error() ||
      !!this.plantingsResource.error() ||
      this.correctionFailed(),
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

  protected readonly state = computed<PlanState>(() => {
    if (this.failed()) {
      return 'error';
    }
    if (this.gardens() === undefined || this.urlIsStale()) {
      return 'loading';
    }
    if (!this.gardenId()) {
      return 'no-garden';
    }
    return this.spaces() === undefined ? 'loading' : 'ready';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    // After Remove from plan or its Undo, focus goes where the live read shows the space. It
    // waits until the space's own change shows, and gives up if the gardener has moved focus
    // or the space is gone.
    afterRenderEffect(() => {
      const pending = this.pendingFocus();
      const spaces = this.spaces();
      if (!pending) {
        return;
      }
      untracked(() => {
        const active = this.document.activeElement;
        const moved = !!active && active !== this.document.body && active !== pending.start;
        const space = spaces?.find(({ id }) => id === pending.spaceId);
        // The live read has shown its change once it is on or off the plan, unlike before.
        const shown = !space || !!space.rectangle !== pending.drawn;
        if (moved || this.focus(...pending.selectors) || shown) {
          this.pendingFocus.set(null);
        }
      });
    });
    // Syncs the router with live data that changed under the current URL (ADR-0024 exception).
    effect(() => {
      if (this.urlIsStale() && !this.creatingGarden()) {
        untracked(() => void this.correctUrl());
      }
    });
  }

  protected sizeText(width: number, length: number): string {
    return sizeText(width, length, this.language.language());
  }

  protected spaceSize(space: PlanSpace): string {
    return space.rectangle
      ? this.sizeText(space.rectangle.width, space.rectangle.length)
      : this.language.text('notOnPlan');
  }

  protected growing(space: PlanSpace): string {
    return space.growing
      ? this.language.text('growingCount', { count: space.growing })
      : this.language.text('spaceEmpty');
  }

  /** A tap on the plan or a row: the phone sheet, or the desktop side panel. */
  protected async openSpace(space: PlanSpace): Promise<void> {
    if (this.device.wide()) {
      this.selectedId.set(space.id);
      return;
    }
    const choice = await this.planDialogs.space({ space, size: this.size() });
    if (choice === 'place') {
      await this.place(space);
    } else if (choice === 'walk') {
      await this.openWalk(space);
    }
  }

  protected async openWalk(space: PlanSpace): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.router.navigate(['/walk', gardenId, space.id]);
    }
  }

  /** Put on plan, or Move or resize: full screen on a phone, Edit plan on desktop. */
  protected async place(space: PlanSpace): Promise<void> {
    const gardenId = this.gardenId();
    const size = this.size();
    const spaces = this.spaces();
    if (!gardenId || !size || !spaces) {
      return;
    }
    if (this.device.wide()) {
      this.editing.set(true);
      this.edit(space);
      // The button that opened Edit plan is gone; keys now go to the space being placed.
      this.focusLater(`.edit [data-space="${space.id}"]`, '.edit');
      return;
    }
    const result = await this.planDialogs.place({
      gardenId,
      size,
      space,
      spaces,
      start: space.rectangle ?? this.dropSpot(space.id),
    });
    if (result?.kind === 'placed') {
      this.placedMessage(space);
      this.focusLater(`[data-space-row="${space.id}"] .row__open`);
    } else if (result?.kind === 'removed') {
      this.removedMessage(gardenId, space, result.rectangle);
    }
  }

  /**
   * Where Put on plan drops a new space: the first free 2 × 1 m spot, or the top-left corner
   * when none is left, where the overlap shows.
   */
  private dropSpot(id: string): Rectangle {
    const size = this.size() ?? { width: newSpaceSize.width, length: newSpaceSize.length };
    const others = drawnSpaces(this.spaces() ?? [], id).map(({ rectangle }) => rectangle);
    return (
      freeSpot(size, others) ?? {
        x: 0,
        y: 0,
        width: Math.min(newSpaceSize.width, size.width),
        length: Math.min(newSpaceSize.length, size.length),
      }
    );
  }

  protected async openGardenSize(): Promise<void> {
    const garden = this.garden();
    if (garden) {
      await this.planDialogs.size({
        gardenId: garden.id,
        gardenName: garden.name,
        size: garden.size,
        spaces: this.spaces() ?? [],
      });
    }
  }

  /** Shows the first space that is not on the plan in the Spaces list. */
  protected showUndrawn(): void {
    const first = this.undrawn()[0];
    if (first) {
      this.focus(`[data-space-row="${first.id}"] .row__open`);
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
      position: this.device.wide() ? undefined : { top: phoneDialogTop },
    });
    const space = await firstValueFrom(dialog.afterClosed());
    if (space) {
      this.focusLater(`[data-space-row="${space.id}"] .row__open`);
    }
  }

  // Desktop Edit plan

  protected startEditing(): void {
    this.editing.set(true);
    // Edit plan replaces the button; focus goes into it, so Tab reaches the spaces and Escape
    // leaves.
    this.focusLater('.edit');
  }

  protected doneEditing(): void {
    this.cancelEdit();
    this.editing.set(false);
    this.focusLater('[data-focus="edit-plan"]');
  }

  /** Chooses the space to place: its rectangle, or a free spot for one not on the plan. */
  protected edit(space: PlanSpace): void {
    if (this.focusing || this.editSaving() || this.editedId() === space.id) {
      return;
    }
    this.editedId.set(space.id);
    this.draft.set(space.rectangle ?? this.dropSpot(space.id));
    this.drawingId.set(null);
    this.editFailed.set(false);
  }

  protected draw(space: PlanSpace): void {
    if (this.editSaving()) {
      return;
    }
    this.editedId.set(space.id);
    this.draft.set(undefined);
    this.drawingId.set(space.id);
    this.editFailed.set(false);
  }

  protected drawn(): void {
    this.drawingId.set(null);
  }

  protected setDraft(rectangle: Rectangle | undefined): void {
    this.draft.set(rectangle);
  }

  /** Enter on the shape submits the fields, so typed errors are checked too. */
  protected submitEdit(): void {
    this.document.querySelector<HTMLFormElement>('#plan-edit-fields')?.requestSubmit();
  }

  protected async saveEdit(rectangle: Rectangle): Promise<void> {
    const gardenId = this.gardenId();
    const space = this.edited();
    if (!gardenId || !space || this.editSaving()) {
      return;
    }
    if (this.editProblems().length) {
      this.editAlert()?.nativeElement.focus();
      return;
    }
    this.editSaving.set(true);
    this.editFailed.set(false);
    let ok: boolean;
    try {
      ok = (await this.spaceService.placeSpace(gardenId, space.id, rectangle)).ok;
    } catch {
      ok = false;
    }
    this.editSaving.set(false);
    if (ok) {
      this.placedMessage(space);
    }
    if (!this.stillEditing(gardenId, space.id)) {
      return;
    }
    if (!ok) {
      this.editFailed.set(true);
      return;
    }
    this.cancelEdit();
    this.focusLater(`.edit [data-space="${space.id}"]`);
  }

  protected async removeEdited(): Promise<void> {
    const gardenId = this.gardenId();
    const space = this.edited();
    const rectangle = space?.rectangle;
    if (!gardenId || !space || !rectangle || this.editSaving()) {
      return;
    }
    const start = this.document.activeElement;
    this.editSaving.set(true);
    this.editFailed.set(false);
    let ok: boolean;
    try {
      ok = (await this.spaceService.removeFromPlan(gardenId, space.id)).ok;
    } catch {
      ok = false;
    }
    this.editSaving.set(false);
    if (ok) {
      this.removedMessage(gardenId, space, rectangle);
    }
    if (!this.stillEditing(gardenId, space.id)) {
      return;
    }
    if (!ok) {
      this.editFailed.set(true);
      return;
    }
    this.cancelEdit();
    // Its Draw button appears once the live read shows it off the plan.
    this.pendingFocus.set({
      selectors: [`[data-draw="${space.id}"]`],
      spaceId: space.id,
      drawn: true,
      start,
    });
  }

  /** Whether the page still shows the garden and the space a write began with. */
  private stillEditing(gardenId: HortinisUuid, spaceId: HortinisUuid): boolean {
    return !this.destroyed && this.gardenId() === gardenId && this.editedId() === spaceId;
  }

  /** Cancel: the change of the current space is dropped and focus goes back to it. */
  protected cancelCurrent(): void {
    const id = this.editedId();
    this.cancelEdit();
    if (id) {
      this.focusLater(`.edit [data-space="${id}"]`, `[data-draw="${id}"]`);
    }
  }

  /** Escape: the first press cancels the current space's change, a second leaves Edit plan. */
  protected escape(event: Event): void {
    event.preventDefault();
    if (this.editSaving()) {
      return;
    }
    if (this.editedId() || this.drawingId()) {
      this.cancelCurrent();
    } else {
      this.doneEditing();
    }
  }

  private cancelEdit(): void {
    this.editedId.set(null);
    this.draft.set(undefined);
    this.drawingId.set(null);
    this.editFailed.set(false);
  }

  private placedMessage(space: PlanSpace): void {
    this.snackBar.open(this.language.text('placedOnPlan', { space: space.name }), undefined, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  /** Removed from the plan, with Undo, which puts it back where it was. */
  private removedMessage(gardenId: HortinisUuid, space: PlanSpace, rectangle: Rectangle): void {
    const message = this.snackBar.open(
      this.language.text('removedFromPlan', { space: space.name }),
      this.language.text('undo'),
      { duration: messageDuration, panelClass: 'hortinis-snackbar' },
    );
    message.onAction().subscribe(() => void this.undoRemove(gardenId, space, rectangle));
  }

  /** Puts a space back where it was; focus follows it once the plan shows it again. */
  private async undoRemove(
    gardenId: HortinisUuid,
    space: PlanSpace,
    rectangle: Rectangle,
  ): Promise<void> {
    const start = this.document.activeElement;
    let ok: boolean;
    try {
      ok = (await this.spaceService.placeSpace(gardenId, space.id, rectangle)).ok;
    } catch {
      ok = false;
    }
    if (!ok) {
      this.snackBar.open(this.language.text('undoFailed'), undefined, {
        duration: messageDuration,
        panelClass: 'hortinis-snackbar',
      });
      return;
    }
    if (!this.destroyed && this.gardenId() === gardenId) {
      // The control that removed it is gone: focus the space, on the plan or in its row.
      this.pendingFocus.set({
        selectors: [
          `.edit [data-space="${space.id}"]`,
          `[data-space-row="${space.id}"] .row__open`,
        ],
        spaceId: space.id,
        drawn: false,
        start,
      });
    }
  }

  // The size form of a garden without a size

  private async saveSize(fields: FieldTree<SizeTexts>) {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return undefined;
    }
    this.sizeFailed.set(false);
    const read = readSize(this.language, this.sizeModel(), []);
    if ('errors' in read) {
      const first = read.errors[0];
      if (first) {
        fields[first.field]().focusBoundControl();
      }
      return read.errors.map(({ field, message }) => ({
        kind: 'size',
        message,
        fieldTree: fields[field],
      }));
    }
    try {
      const result = await this.gardenService.setSize(gardenId, read.size);
      if (!result.ok) {
        this.sizeFailed.set(true);
      }
    } catch {
      this.sizeFailed.set(true);
    }
    return undefined;
  }

  // Gardens and focus

  protected async selectGarden(garden: Garden): Promise<void> {
    await this.router.navigate(['/plan', garden.id]);
  }

  /** Creates a garden and shows its plan; leaving "Create your first garden" replaces it. */
  protected async createGarden(): Promise<void> {
    this.creatingGarden.set(true);
    try {
      const garden = await this.createGardenHandler.createGarden();
      if (garden) {
        await this.router.navigate(['/plan', garden.id], { replaceUrl: !this.gardenId() });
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
    if (this.spacesResource.error()) {
      this.spacesResource.reload();
    }
    if (this.plantingsResource.error()) {
      this.plantingsResource.reload();
    }
  }

  private async correctUrl(): Promise<void> {
    try {
      await this.router.navigate(['/plan'], { replaceUrl: true, info: keepFocusInfo });
    } catch {
      this.correctionFailed.set(true);
    }
  }

  /** Focuses the first element found once the page has rendered its latest state. */
  private focusLater(...selectors: string[]): void {
    afterNextRender(() => this.focus(...selectors), { injector: this.injector });
  }

  /** Focuses the first element found; `false` when none is on the page. */
  private focus(...selectors: string[]): boolean {
    for (const selector of selectors) {
      const element = this.document.querySelector<HTMLElement | SVGElement>(selector);
      if (element) {
        // Focusing a space in Edit plan must not choose it again.
        this.focusing = true;
        element.focus();
        this.focusing = false;
        return true;
      }
    }
    return false;
  }
}
