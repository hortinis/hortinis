import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
  disabled,
  type FieldTree,
  form,
  FormField,
  FormRoot,
  schema,
  validate,
  type ValidationError,
} from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatOption } from '@angular/material/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatSelect } from '@angular/material/select';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';
import { type CropProject, type CropProjectInput, type ProjectPoint } from '../crop-project';
import { CurrentGarden } from '../garden/current-garden';
import { GuideDialogs } from '../guide/guide-dialogs';
import { plantNameText } from '../planting/crop-search.rule';
import { CropCatalog } from '../planting/crop-catalog';
import { CropFields, type CropNames } from '../planting/planting-form/crop-fields';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { plantingText } from '../planting/planting-form/planting-model';
import { PlantingService } from '../planting/planting-service';
import { SpaceService } from '../space/space-service';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { CatalogWindows } from './catalog-windows';
import { type CropProjectFailure, CropProjectService } from './crop-project-service';
import { projectWait } from './crop-project.rule';
import { type PlanSpace } from './garden-plan';
import { metresText } from './metres.rule';
import { pointInMetres } from './plan-geometry.rule';
import { type ProjectPointData, type ProjectPointResult } from './project-point';
import { listText } from './project-text';
import { WindowDateField } from './window-date-field';

export interface ProjectFormData {
  readonly gardenId: HortinisUuid;
  /** The space it opens with, from "Plan a crop here". */
  readonly spaceId?: HortinisUuid;
  /** The project to change; none plans a new one. */
  readonly project?: CropProject;
}

/** What the form edits. */
interface ProjectModel {
  names: CropNames;
  spaceId: string;
  start: 'sown' | 'planted';
  windowStart: LocalDate | null;
  windowEnd: LocalDate | null;
  noDate: boolean;
  wait: boolean;
  point: ProjectPoint | null;
}

/**
 * Plan a crop, or change a crop project: crop and variety, space, Sow or Plant, what the
 * catalog says, the window or No date yet, the wait and an optional point. Full screen on a
 * phone; on a larger screen a wide dialog with the catalog windows beside the form.
 */
@Component({
  imports: [
    CatalogWindows,
    CropFields,
    FormField,
    FormRoot,
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatCheckbox,
    MatDialogModule,
    MatError,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatLabel,
    MatOption,
    MatSelect,
    MatSlideToggle,
    NgTemplateOutlet,
    WindowDateField,
  ],
  selector: 'hortinis-project-form',
  styleUrl: './project-form.scss',
  templateUrl: './project-form.html',
})
export class ProjectForm {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly guides = inject(GuideDialogs);
  protected readonly data = inject<ProjectFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<ProjectForm, CropProject>>(MatDialogRef);
  private readonly dialog = inject(MatDialog);
  private readonly projects = inject(CropProjectService);
  private readonly cropFields = viewChild.required(CropFields);
  private readonly startField = viewChild<WindowDateField>('startField');
  private readonly endField = viewChild<WindowDateField>('endField');
  private readonly spaceSelect = viewChild(MatSelect);

  /** Generated once, so Save again never adds a second project. */
  private readonly id = this.data.project?.id ?? generateUuidV7();
  protected readonly changing = !!this.data.project;

  private readonly catalogResource = inject(CropCatalog).crops();
  protected readonly catalog = computed(() =>
    this.catalogResource.hasValue() ? this.catalogResource.value() : undefined,
  );
  private readonly spacesResource = inject(SpaceService).spaces(() => this.data.gardenId);
  private readonly gardenPlantings = inject(PlantingService).gardenPlantings(
    () => this.data.gardenId,
  );
  /** The garden's spaces with what grows in each, for the point chooser's plan. */
  protected readonly spaces = computed<PlanSpace[]>(() => {
    const plantings = this.gardenPlantings.hasValue() ? (this.gardenPlantings.value() ?? []) : [];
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
  protected readonly gardenSize = computed(
    () => this.gardens()?.find(({ id }) => id === this.data.gardenId)?.size,
  );

  protected readonly failed = signal(false);
  /** The garden or the project is gone, or done: saving cannot succeed. */
  protected readonly gone = signal<
    'gardenUnavailable' | 'projectUnavailable' | 'projectDone' | null
  >(null);

  protected readonly model = signal<ProjectModel>(this.initialModel());
  protected readonly projectForm = form(
    this.model,
    schema<ProjectModel>((project) => {
      validate(project.names.cropText, ({ value }) =>
        value().trim()
          ? undefined
          : { kind: 'crop-blank', message: this.language.text('cropRequired') },
      );
      validate(project.spaceId, ({ value }) =>
        value()
          ? undefined
          : { kind: 'space-required', message: this.language.text('spaceRequired') },
      );
      disabled(project.wait, { when: () => this.waitDisabled() });
      disabled(project.windowStart, { when: ({ valueOf }) => valueOf(project.noDate) });
      disabled(project.windowEnd, { when: ({ valueOf }) => valueOf(project.noDate) });
      validate(project.windowStart, ({ value }) =>
        value()
          ? undefined
          : { kind: 'start-missing', message: this.language.text('windowStartMissing') },
      );
      validate(project.windowEnd, ({ value, valueOf }) => {
        const end = value();
        const start = valueOf(project.windowStart);
        if (!end) {
          return { kind: 'end-missing', message: this.language.text('windowEndMissing') };
        }
        return start && end < start
          ? { kind: 'window-reversed', message: this.language.text('windowReversed') }
          : undefined;
      });
    }),
    {
      submission: {
        action: async (fields): Promise<ValidationError.WithOptionalFieldTree | undefined> => {
          this.failed.set(false);
          this.dialogRef.disableClose = true;
          try {
            const input = this.input();
            const result = this.data.project
              ? await this.projects.change(this.data.gardenId, this.id, input)
              : await this.projects.create(this.data.gardenId, this.id, input);
            if (result.ok) {
              this.dialogRef.close(result.value);
              return undefined;
            }
            return this.refused(result.failure, fields);
          } catch {
            this.failed.set(true);
            return undefined;
          } finally {
            this.dialogRef.disableClose = false;
          }
        },
        onInvalid: () => this.focusFirstInvalid(),
      },
    },
  );

  protected readonly space = computed(() =>
    this.spaces().find(({ id }) => id === this.model().spaceId),
  );
  private readonly plantingsResource = inject(PlantingService).plantings(
    () => (this.model().spaceId || undefined) as HortinisUuid | undefined,
  );
  /** The space's plantings now, which the wait would freeze. */
  private readonly spacePlantings = computed(() =>
    this.plantingsResource.hasValue() ? (this.plantingsResource.value() ?? []) : [],
  );
  /** A changed project that already waits in this space keeps its list. */
  private readonly keptWait = computed(() => {
    const project = this.data.project;
    return project?.waitFor && project.spaceId === this.model().spaceId ? project : undefined;
  });
  protected readonly waitText = computed(() => {
    const space = this.space();
    if (!space) {
      return '';
    }
    const kept = this.keptWait();
    if (kept) {
      const wait = projectWait(kept, this.spacePlantings());
      return wait.kind === 'waiting'
        ? this.language.text('waitingFor', {
            list: listText(
              wait.plantings.map((p) => plantingText(p, this.language.language())),
              this.language,
            ),
          })
        : this.language.text('readyBox', { space: space.name });
    }
    const names = this.spacePlantings().map((p) => plantingText(p, this.language.language()));
    if (!names.length) {
      return this.language.text('waitEmpty', { space: space.name });
    }
    return this.language.text(this.language.plural(names.length, 'waitHasOne', 'waitHasOther'), {
      space: space.name,
      list: listText(names, this.language),
    });
  });
  protected readonly waitDisabled = computed(
    () => !this.space() || (!this.spacePlantings().length && !this.keptWait()),
  );

  protected readonly pointText = computed(() => {
    const space = this.space();
    if (!space) {
      return '';
    }
    if (!space.rectangle) {
      return this.language.text('pointNoPlan', { space: space.name });
    }
    const point = this.model().point;
    if (!point) {
      return this.language.text('pointNone');
    }
    const { x, y } = pointInMetres(space.rectangle, point);
    const language = this.language.language();
    return this.language.text('pointValue', {
      x: metresText(x, language),
      y: metresText(y, language),
    });
  });
  protected readonly pointProblem = signal(false);

  /** The crop chosen or typed, for the catalog windows. */
  private readonly chosenCrop = computed(() => {
    const model = this.model();
    const { crop, variety, cropText } = model.names;
    if (crop) {
      return { crop, variety: variety ?? undefined };
    }
    const own = cropText.trim();
    return own ? { crop: { source: 'own' as const, name: own } } : undefined;
  });
  protected readonly windows = inject(CatalogEvidenceService).windows(() => this.chosenCrop());
  /** Without a crop, only "no catalog" is known. */
  protected readonly shownWindows = computed(() =>
    this.chosenCrop()
      ? this.windows.hasValue()
        ? this.windows.value()
        : undefined
      : { status: 'no-catalog' as const },
  );
  protected readonly cropName = computed(() => {
    const crop = this.chosenCrop()?.crop;
    return crop ? plantNameText(crop, this.language.language()).text : '';
  });
  /** The catalog part shows once a crop is chosen, or at once when there is no catalog. */
  protected readonly showWindows = computed(
    () => !!this.chosenCrop() || this.catalog()?.status === 'none',
  );

  protected spaceChanged(): void {
    // A point and a wait belong to one space.
    this.model.update((model) => ({
      ...model,
      point:
        model.spaceId === this.data.project?.spaceId ? (this.data.project.point ?? null) : null,
      wait: model.spaceId === this.data.project?.spaceId ? !!this.data.project.waitFor : false,
    }));
    this.pointProblem.set(false);
  }

  protected async choosePoint(): Promise<void> {
    const space = this.space();
    const rectangle = space?.rectangle;
    const size = this.gardenSize();
    if (!space || !rectangle || !size) {
      return;
    }
    const { ProjectPointDialog: component } = await import('./project-point');
    const ref = this.dialog.open<
      InstanceType<typeof component>,
      ProjectPointData,
      ProjectPointResult
    >(component, {
      ...sheetDialogConfig(this.device.wide(), {
        size,
        spaces: this.spaces(),
        space: { ...space, rectangle },
        point: this.model().point ?? undefined,
      }),
      autoFocus: 'first-heading',
    });
    const result = await firstValueFrom(ref.afterClosed());
    if (result) {
      this.model.update((model) => ({ ...model, point: result.point ?? null }));
      this.pointProblem.set(false);
    }
  }

  private focusFirstInvalid(): void {
    const fields = this.projectForm;
    if (this.cropFields().focusIfInvalid()) {
      return;
    }
    if (fields.spaceId().invalid()) {
      this.spaceSelect()?.focus();
    } else if (fields.windowStart().invalid()) {
      this.startField()?.focus();
    } else if (fields.windowEnd().invalid()) {
      this.endField()?.focus();
    }
  }

  private refused(
    failure: CropProjectFailure,
    fields: FieldTree<ProjectModel>,
  ): ValidationError.WithOptionalFieldTree | undefined {
    switch (failure) {
      case 'crop-blank':
        return {
          kind: failure,
          fieldTree: fields.names.cropText,
          message: this.language.text('cropRequired'),
        };
      case 'start-missing':
        return {
          kind: failure,
          fieldTree: fields.windowStart,
          message: this.language.text('windowStartMissing'),
        };
      case 'end-missing':
        return {
          kind: failure,
          fieldTree: fields.windowEnd,
          message: this.language.text('windowEndMissing'),
        };
      case 'window-reversed':
        return {
          kind: failure,
          fieldTree: fields.windowEnd,
          message: this.language.text('windowReversed'),
        };
      case 'space-unavailable':
        return {
          kind: failure,
          fieldTree: fields.spaceId,
          message: this.language.text('spaceUnavailable'),
        };
      case 'point-without-plan':
      case 'point-outside':
        this.pointProblem.set(true);
        return undefined;
      case 'garden-unavailable':
        this.gone.set('gardenUnavailable');
        return undefined;
      case 'project-done':
        this.gone.set('projectDone');
        return undefined;
      default:
        this.gone.set('projectUnavailable');
        return undefined;
    }
  }

  private input(): CropProjectInput {
    const model = this.model();
    const input: CropProjectInput = {
      spaceId: model.spaceId as HortinisUuid,
      crop: model.names.crop ?? { source: 'own', name: model.names.cropText },
      start: model.start,
      wait: model.wait && !this.waitDisabled(),
    };
    const variety = model.names.variety ?? {
      source: 'own' as const,
      name: model.names.varietyText,
    };
    if (variety.source === 'catalog' || variety.name.trim()) {
      input.variety = variety;
    }
    if (!model.noDate && model.windowStart && model.windowEnd) {
      input.window = { start: model.windowStart, end: model.windowEnd };
    }
    if (model.point && this.space()?.rectangle) {
      input.point = model.point;
    }
    return input;
  }

  private initialModel(): ProjectModel {
    const project = this.data.project;
    if (!project) {
      return {
        names: { cropText: '', crop: null, varietyText: '', variety: null },
        spaceId: this.data.spaceId ?? '',
        start: 'sown',
        windowStart: null,
        windowEnd: null,
        noDate: false,
        wait: false,
        point: null,
      };
    }
    const language = this.language.language();
    return {
      names: {
        cropText: plantNameText(project.crop, language).text,
        crop: project.crop.source === 'catalog' ? project.crop : null,
        varietyText: project.variety ? plantNameText(project.variety, language).text : '',
        variety: project.variety?.source === 'catalog' ? project.variety : null,
      },
      spaceId: project.spaceId,
      start: project.start,
      windowStart: project.window?.start ?? null,
      windowEnd: project.window?.end ?? null,
      noDate: !project.window,
      wait: !!project.waitFor,
      point: project.point ?? null,
    };
  }
}
