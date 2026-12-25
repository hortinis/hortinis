import { afterNextRender, Component, computed, inject, Injector } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { Router } from '@angular/router';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type ProjectView } from '../crop-project';
import { CurrentGarden } from '../garden/current-garden';
import { GuideDialogs } from '../guide/guide-dialogs';
import { PlantingService } from '../planting/planting-service';
import { SpaceService } from '../space/space-service';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { CropProjectService } from './crop-project-service';
import { type PlanSpace } from './garden-plan';
import { ProjectDetail } from './project-detail';
import { recordKey, startIcon } from './project-text';

export interface ProjectScreenData {
  readonly gardenId: HortinisUuid;
  readonly projectId: HortinisUuid;
  /** The actions, from `ProjectDialogs`; each resolves truthy once done. */
  readonly change: (view: ProjectView) => Promise<unknown>;
  readonly delete: (view: ProjectView) => Promise<boolean>;
  readonly reschedule: (view: ProjectView) => Promise<unknown>;
  readonly record: (view: ProjectView) => Promise<unknown>;
  readonly planRemaining: (view: ProjectView) => Promise<unknown>;
}

/**
 * A crop project full screen on a phone: its detail, Change and Delete in ⋮, and Reschedule
 * and Record in the footer, or Open the planting once done.
 */
@Component({
  imports: [
    MatButton,
    MatDialogModule,
    MatIcon,
    MatIconButton,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    ProjectDetail,
  ],
  selector: 'hortinis-project-screen',
  styleUrl: './project-screen.scss',
  templateUrl: './project-screen.html',
})
export class ProjectScreen {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<ProjectScreenData>(MAT_DIALOG_DATA);
  protected readonly guides = inject(GuideDialogs);
  private readonly dialogRef = inject<MatDialogRef<ProjectScreen, 'deleted'>>(MatDialogRef);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);

  protected readonly read = inject(CropProjectService).project(
    () => this.data.gardenId,
    () => this.data.projectId,
  );
  protected readonly view = computed(() => this.read.value());
  private readonly spacesResource = inject(SpaceService).spaces(() => this.data.gardenId);
  private readonly plantings = inject(PlantingService).gardenPlantings(() => this.data.gardenId);
  /** The garden's spaces for the map, with what grows in each. */
  protected readonly spaces = computed<PlanSpace[]>(() => {
    const plantings = this.plantings.hasValue() ? (this.plantings.value() ?? []) : [];
    return (this.spacesResource.hasValue() ? this.spacesResource.value() : []).map(
      (space, index) => ({
        id: space.id,
        name: space.name,
        number: index + 1,
        rectangle: space.rectangle,
        growing: plantings.filter(({ planting }) => planting.spaceId === space.id).length,
      }),
    );
  });
  private readonly gardens = inject(CurrentGarden).list;
  protected readonly size = computed(
    () => this.gardens()?.find(({ id }) => id === this.data.gardenId)?.size,
  );
  protected readonly windows = inject(CatalogEvidenceService).windows(() => {
    const project = this.view()?.project;
    return project && { crop: project.crop, variety: project.variety };
  });
  protected readonly recordKey = computed(() => {
    const project = this.view()?.project;
    return project ? recordKey(project) : 'recordSowing';
  });
  protected readonly icon = computed(() => {
    const project = this.view()?.project;
    return project ? startIcon(project) : 'hortinis:sown';
  });

  protected async change(): Promise<void> {
    const view = this.view();
    if (view) {
      await this.data.change(view);
    }
  }

  protected async delete(): Promise<void> {
    const view = this.view();
    if (view && (await this.data.delete(view))) {
      this.dialogRef.close('deleted');
    }
  }

  protected async reschedule(): Promise<void> {
    const view = this.view();
    if (view && (await this.data.reschedule(view))) {
      afterNextRender(() => this.focus('[data-focus="window"]'), { injector: this.injector });
    }
  }

  protected async record(): Promise<void> {
    const view = this.view();
    if (view && (await this.data.record(view))) {
      afterNextRender(() => this.focus('[data-focus="project"]'), { injector: this.injector });
    }
  }

  /** Once the rest is planned the offer is gone; Cancel returns focus to its button. */
  protected async planRemaining(): Promise<void> {
    const view = this.view();
    if (view && (await this.data.planRemaining(view))) {
      afterNextRender(() => this.focus('[data-focus="project"]'), { injector: this.injector });
    }
  }

  /** The walk of the project's space, where its planting or the plantings it waits for are. */
  protected async openSpace(): Promise<void> {
    const view = this.view();
    if (view) {
      this.dialogRef.close();
      await this.router.navigate(['/walk', this.data.gardenId, view.project.spaceId]);
    }
  }

  private focus(selector: string): void {
    this.dialogRef.componentRef?.location.nativeElement.querySelector(selector)?.focus();
  }
}
