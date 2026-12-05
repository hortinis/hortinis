import {
  afterRenderEffect,
  Component,
  computed,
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

  readonly gardenId = input<HortinisUuid>();
  readonly spaceId = input<HortinisUuid>();

  protected readonly gardens = inject(CurrentGarden).gardens;
  protected readonly spaces = inject(SpaceService).spaces(() => this.gardenId());

  protected readonly garden = computed(
    () => this.gardens.value()?.find(({ id }) => id === this.gardenId()) ?? null,
  );
  protected readonly selected = computed(
    () => this.spaces.value()?.find(({ id }) => id === this.spaceId()) ?? null,
  );
  protected readonly position = computed(
    () => (this.spaces.value()?.findIndex(({ id }) => id === this.spaceId()) ?? -1) + 1,
  );
  protected readonly next = computed(() =>
    nextStop(this.spaces.value() ?? [], this.spaceId() ?? null),
  );

  protected readonly state = computed<WalkState>(() => {
    if (this.gardens.error() || this.spaces.error()) {
      return 'error';
    }
    if (!this.gardenId()) {
      return 'no-garden';
    }
    const spaces = this.spaces.value();
    // A garden or space just created may reach the URL before the live lists list it.
    if (!this.garden() || !spaces) {
      return 'loading';
    }
    if (!this.spaceId()) {
      return spaces.length ? 'loading' : 'no-spaces';
    }
    return this.selected() ? 'space' : 'loading';
  });

  private readonly spaceName = viewChild<ElementRef<HTMLElement>>('spaceName');
  /** ID of a chosen space whose name takes focus once it is shown. */
  private focusPending: HortinisUuid | null = null;

  constructor() {
    afterRenderEffect(() => {
      const space = this.selected();
      const name = this.spaceName();
      if (space && name && space.id === this.focusPending) {
        this.focusPending = null;
        name.nativeElement.focus();
      }
    });
  }

  /** Opens a space and records a history entry, so Back returns to the previous space. */
  protected async choose(space: Space): Promise<void> {
    this.focusPending = space.id;
    if (space.id === this.spaceId()) {
      this.spaceName()?.nativeElement.focus();
      return;
    }
    await this.router.navigate(['/walk', space.gardenId, space.id], { info: keepFocusInfo });
  }

  protected async chooseFromList(change: MatSelectionListChange): Promise<void> {
    const space = change.options[0]?.value as Space | undefined;
    if (space) {
      await this.choose(space);
    }
  }

  protected async openChooser(): Promise<void> {
    const garden = this.garden();
    const spaceId = this.spaceId();
    if (!garden || !spaceId) {
      return;
    }
    const sheet = this.bottomSheet.open<SpaceChooser, SpaceChooserData, SpaceChooserResult>(
      SpaceChooser,
      {
        data: { gardenName: garden.name, spaces: this.spaces.value() ?? [], currentId: spaceId },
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
    if (this.gardens.error()) {
      this.gardens.reload();
    }
    if (this.spaces.error()) {
      this.spaces.reload();
    }
  }
}
