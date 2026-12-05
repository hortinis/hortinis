import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatDialog } from '@angular/material/dialog';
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
import { Device } from '../../utils/device';
import { keepFocusInfo } from '../../utils/routing';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Garden } from '../garden';
import { CreateGardenHandler } from '../garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../garden/current-garden';
import { GardenSwitcher } from '../garden/garden-switcher/garden-switcher';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';
import { AddSpace, type AddSpaceData } from './add-space';
import { WalkNavigation } from './walk-navigation';
import { SpaceChooser, type SpaceChooserData, type SpaceChooserResult } from './space-chooser';
import { nextStop } from './walk-stop.rule';

type WalkState = 'loading' | 'error' | 'no-garden' | 'no-spaces' | 'space';

/**
 * Garden walk: one space at a time in walk order. The URL names the garden and the space
 * (`/walk/:gardenId/:spaceId`); `walkGuard` has already checked and stored them.
 */
@Component({
  imports: [
    GardenSwitcher,
    MatButton,
    MatDivider,
    MatIcon,
    MatListOption,
    MatSelectionList,
    NgTemplateOutlet,
  ],
  selector: 'hortinis-walk',
  styleUrl: './walk.scss',
  templateUrl: './walk.html',
})
export class Walk {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);

  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly walkNavigation = inject(WalkNavigation);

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
  protected readonly selected = computed(
    () => this.spaces()?.find(({ id }) => id === this.spaceId()) ?? null,
  );
  protected readonly position = computed(
    () => (this.spaces()?.findIndex(({ id }) => id === this.spaceId()) ?? -1) + 1,
  );
  protected readonly next = computed(() => nextStop(this.spaces() ?? [], this.spaceId() ?? null));

  protected readonly gardensFailed = this.currentGarden.failed;
  private readonly failed = computed(() => this.gardensFailed() || !!this.spacesResource.error());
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
      return 'no-garden';
    }
    if (!this.spaceId()) {
      return 'no-spaces';
    }
    return this.selected() ? 'space' : 'loading';
  });

  private readonly spaceName = viewChild<ElementRef<HTMLElement>>('spaceName');
  /** ID of a chosen space whose name takes focus once it is shown. */
  private focusPending: HortinisUuid | null = null;

  constructor() {
    // Syncs the router with live data that changed under the current URL (ADR-0024 exception).
    effect(() => {
      if (this.urlIsStale()) {
        void this.correctUrl();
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
      // The live reads show a storage failure with Try again.
    }
  }

  /** Opens a space and records a history entry, so Back returns to the previous space. */
  protected async choose(space: Space): Promise<void> {
    if (space.id === this.spaceId()) {
      this.spaceName()?.nativeElement.focus();
      return;
    }
    this.focusPending = space.id;
    const navigated = await this.router.navigate(['/walk', space.gardenId, space.id], {
      info: keepFocusInfo,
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
    if (!gardenId) {
      return;
    }
    const dialog = this.dialog.open<AddSpace, AddSpaceData, Space>(AddSpace, {
      data: { gardenId },
      panelClass: 'hortinis-dialog',
      // Near the top on a phone, so the on-screen keyboard leaves the field and its error visible.
      position: this.device.wide() ? undefined : { top: '40px' },
    });
    const space = await firstValueFrom(dialog.afterClosed());
    if (space) {
      await this.choose(space);
    }
  }

  protected async selectGarden(garden: Garden): Promise<void> {
    await this.router.navigate(['/walk', garden.id]);
  }

  /** Creates a garden and opens its walk, which makes it the current garden. */
  protected async createGarden(): Promise<void> {
    const garden = await this.createGardenHandler.createGarden();
    if (garden) {
      await this.router.navigate(['/walk', garden.id]);
    }
  }

  protected async manageGardens(): Promise<void> {
    await this.router.navigate(['/gardens']);
  }

  /** Runs a failed read again. Live reads follow writes by themselves and are never reloaded. */
  protected retry(): void {
    if (this.currentGarden.gardens.error()) {
      this.currentGarden.gardens.reload();
    }
    if (this.spacesResource.error()) {
      this.spacesResource.reload();
    }
  }
}
