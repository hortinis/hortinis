import { Component, computed, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Garden } from '../garden';
import { CurrentGarden } from '../garden/current-garden';
import { PlanDialogs } from '../plan/plan-dialogs';
import { type Space } from '../space';
import { SpaceService } from '../space/space-service';

export interface BeforeFillData {
  readonly gardenId: HortinisUuid;
}

/** `fill` to fill in now, `plan` to go to the Plan page first. */
export type BeforeFillResult = 'fill' | 'plan' | undefined;

/** What would give a run better results; all of it is optional. */
export function missingBefore(garden: Garden | undefined, spaces: readonly Space[]) {
  const placed = spaces.filter(({ rectangle }) => !!rectangle);
  return {
    frost: !garden?.lastFrost,
    placed: placed.length,
    unknownSun: placed.filter(({ sun }) => !sun).length,
    unplaced: placed.length < spaces.length || !spaces.length,
  };
}

/**
 * Before the first run of a draft: the last spring frost, the sun of the spaces and the spaces on
 * the plan, when one is missing. Fill in is always possible.
 */
@Component({
  imports: [MatButton, MatDialogModule, MatIcon],
  selector: 'hortinis-before-fill',
  styleUrl: './before-fill.scss',
  templateUrl: './before-fill.html',
})
export class BeforeFill {
  protected readonly language = inject(AppLanguage);
  private readonly data = inject<BeforeFillData>(MAT_DIALOG_DATA);
  private readonly dialogs = inject(PlanDialogs);
  private readonly currentGarden = inject(CurrentGarden);
  private readonly spacesResource = inject(SpaceService).spaces(() => this.data.gardenId);

  private readonly garden = computed(() =>
    this.currentGarden.list()?.find(({ id }) => id === this.data.gardenId),
  );
  protected readonly total = computed(() =>
    this.spacesResource.hasValue() ? this.spacesResource.value().length : 0,
  );
  protected readonly missing = computed(() =>
    missingBefore(this.garden(), this.spacesResource.hasValue() ? this.spacesResource.value() : []),
  );

  protected async setFrost(): Promise<void> {
    await this.dialogs.lastFrost({
      gardenId: this.data.gardenId,
      lastFrost: this.garden()?.lastFrost,
    });
  }

  protected async setSun(): Promise<void> {
    await this.dialogs.sun(this.data.gardenId);
  }
}
