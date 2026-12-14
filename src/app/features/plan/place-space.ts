import {
  Component,
  computed,
  DOCUMENT,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type GardenSize } from '../garden';
import { type Rectangle } from '../space';
import { SpaceService } from '../space/space-service';
import { drawnSpaces, type PlanSpace } from './garden-plan';
import { PlanEditor } from './plan-editor';
import { checkRectangle } from './plan-geometry.rule';
import { PlacementFields, placementProblemText } from './placement-fields';

export interface PlaceSpaceData {
  readonly gardenId: HortinisUuid;
  readonly size: GardenSize;
  /** The space to place. */
  readonly space: PlanSpace;
  /** Every space of the garden, in walk order. */
  readonly spaces: readonly PlanSpace[];
  /** Where it starts: its rectangle, or a free spot for a new one. */
  readonly start: Rectangle;
}

/** `placed`, or `removed` with the rectangle it had, for Undo. */
export type PlaceSpaceResult =
  { kind: 'placed' } | { kind: 'removed'; rectangle: Rectangle } | undefined;

/**
 * Place a space on a phone, full screen: drag the shape to move it, its corner handle to
 * resize it, or type the four measurements. Problems show live on the drawing and in a
 * message; Save moves focus to the first problem and writes only a valid rectangle once.
 */
@Component({
  imports: [MatButton, MatDialogModule, MatIcon, MatIconButton, PlacementFields, PlanEditor],
  selector: 'hortinis-place-space',
  styleUrl: './place-space.scss',
  templateUrl: './place-space.html',
})
export class PlaceSpace {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<PlaceSpaceData>(MAT_DIALOG_DATA);

  private readonly dialog = inject<MatDialogRef<PlaceSpace, PlaceSpaceResult>>(MatDialogRef);
  private readonly spaceService = inject(SpaceService);
  private readonly document = inject(DOCUMENT);
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');

  protected readonly draft = signal<Rectangle>(this.data.start);
  protected readonly saving = signal(false);
  protected readonly failed = signal(false);
  protected readonly formId = `place-${this.data.space.id}`;

  private readonly others = drawnSpaces(this.data.spaces, this.data.space.id);
  protected readonly problems = computed(() =>
    checkRectangle(this.draft(), this.data.size, this.others).filter(
      ({ kind }) => kind !== 'invalid',
    ),
  );
  protected readonly problemText = computed(() =>
    this.problems()
      .map((problem) => placementProblemText(this.language, problem))
      .join(' '),
  );
  protected readonly overlapId = computed(() => {
    const overlap = this.problems().find(({ kind }) => kind === 'overlap');
    return overlap?.kind === 'overlap' ? overlap.space.id : null;
  });

  protected draftChange(rectangle: Rectangle | undefined): void {
    if (rectangle) {
      this.draft.set(rectangle);
    }
  }

  /** Enter on the shape submits the fields, so typed errors are checked too. */
  protected submitFields(): void {
    this.document.getElementById(this.formId)?.closest('form')?.requestSubmit();
  }

  protected async save(rectangle: Rectangle): Promise<void> {
    if (this.saving()) {
      return;
    }
    if (this.problems().length) {
      this.alert()?.nativeElement.focus();
      return;
    }
    this.saving.set(true);
    this.failed.set(false);
    // Escape and the backdrop wait while the position is written.
    this.dialog.disableClose = true;
    try {
      const result = await this.spaceService.placeSpace(
        this.data.gardenId,
        this.data.space.id,
        rectangle,
      );
      if (result.ok) {
        this.dialog.close({ kind: 'placed' });
        return;
      }
      this.failed.set(true);
    } catch {
      this.failed.set(true);
    } finally {
      this.saving.set(false);
      this.dialog.disableClose = false;
    }
  }

  protected async remove(): Promise<void> {
    const rectangle = this.data.space.rectangle;
    if (this.saving() || !rectangle) {
      return;
    }
    this.saving.set(true);
    this.failed.set(false);
    this.dialog.disableClose = true;
    try {
      const result = await this.spaceService.removeFromPlan(this.data.gardenId, this.data.space.id);
      if (result.ok) {
        this.dialog.close({ kind: 'removed', rectangle });
        return;
      }
      this.failed.set(true);
    } catch {
      this.failed.set(true);
    } finally {
      this.saving.set(false);
      this.dialog.disableClose = false;
    }
  }
}
