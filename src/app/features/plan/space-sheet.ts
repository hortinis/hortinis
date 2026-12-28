import { afterNextRender, Component, computed, ElementRef, inject, Injector } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type ProjectView } from '../crop-project';
import { type GardenSize } from '../garden';
import { type Planting } from '../planting';
import { PlantingDialogs } from '../planting/planting-dialogs';
import { PlantingService } from '../planting/planting-service';
import { SpaceService } from '../space/space-service';
import { CropProjectService } from './crop-project-service';
import { type PlanSpace } from './garden-plan';
import { SpaceDetail } from './space-detail';
import { SunSaving } from './sun-saving';

export interface SpaceSheetData {
  readonly gardenId: HortinisUuid;
  readonly space: PlanSpace;
  readonly size?: GardenSize;
}

/**
 * What the gardener chose: place the space on the plan, open it in the walk, plan a crop in it
 * or open one of its projects.
 */
export type SpaceSheetResult = 'place' | 'walk' | 'plan' | { project: ProjectView } | undefined;

/** What a space holds and what is planned there, in a sheet at the bottom of a phone screen. */
@Component({
  imports: [MatDialogModule, SpaceDetail],
  selector: 'hortinis-space-sheet',
  styleUrl: './space-sheet.scss',
  template: `
    <mat-dialog-content class="body">
      <hortinis-space-detail
        headingId="space-sheet-heading"
        [space]="space()"
        [size]="data.size"
        [plantings]="plantings.hasValue() ? plantings.value() : undefined"
        [projects]="projects()"
        [sunFailures]="saving.failures()[data.space.id] ?? 0"
        (sunChange)="saving.save(data.gardenId, data.space.id, $event)"
        (place)="close('place')"
        (openWalk)="close('walk')"
        (planCrop)="close('plan')"
        (openProject)="close({ project: $event })"
        (clear)="clear($event)"
      />
      @if (plantings.error()) {
        <p class="failed" role="alert">{{ language.text('spaceWorkFailed') }}</p>
      }
    </mat-dialog-content>
  `,
})
export class SpaceSheet {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<SpaceSheetData>(MAT_DIALOG_DATA);
  private readonly dialog = inject<MatDialogRef<SpaceSheet, SpaceSheetResult>>(MatDialogRef);
  private readonly plantingDialogs = inject(PlantingDialogs);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly spaces = inject(SpaceService).spaces(() => this.data.gardenId);
  /** The space with its saved sun, which can change here. */
  protected readonly space = computed<PlanSpace>(() => {
    const read = this.spaces.hasValue() ? this.spaces.value() : undefined;
    const live = read?.find(({ id }) => id === this.data.space.id);
    return live ? { ...this.data.space, sun: live.sun } : this.data.space;
  });
  protected readonly saving = inject(SunSaving);
  protected readonly plantings = inject(PlantingService).plantings(() => this.data.space.id);
  private readonly projectsRead = inject(CropProjectService).projects(() => this.data.gardenId);
  protected readonly projects = computed(() => {
    const projects = this.projectsRead.value();
    if (!projects) {
      return [];
    }
    const { overdue, today, comingUp, noDate } = projects.groups;
    return [...overdue, ...today, ...comingUp, ...noDate].filter(
      ({ project }) => project.spaceId === this.data.space.id,
    );
  });

  constructor() {
    this.saving.forget();
  }

  protected close(result: SpaceSheetResult): void {
    this.dialog.close(result);
  }

  /** Clears a planting; focus moves to the next one's Clear, or to Growing now. */
  protected async clear(planting: Planting): Promise<void> {
    if (await this.plantingDialogs.clear(planting, this.data.space.name)) {
      afterNextRender(
        () => {
          const host = this.host.nativeElement;
          const next = host.querySelector<HTMLElement>(
            `[data-growing]:not([data-growing="${planting.id}"]) button`,
          );
          (next ?? host.querySelector<HTMLElement>('[data-focus="growing"]'))?.focus();
        },
        { injector: this.injector },
      );
    }
  }
}
