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
import { NgTemplateOutlet } from '@angular/common';
import { type FieldTree, FormField, FormRoot, form } from '@angular/forms/signals';
import { MatButton, MatFabButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale } from '../../utils/day-text.rule';
import { Device, phoneDialogTop } from '../../utils/device';
import { keepFocusInfo } from '../../utils/routing';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { Notices } from '../app-shell/notices';
import { type ProjectView } from '../crop-project';
import { type Garden } from '../garden';
import { CreateGardenHandler } from '../garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../garden/current-garden';
import { GardenService } from '../garden/garden-service';
import { GardenSwitcher } from '../garden/garden-switcher/garden-switcher';
import { GuideDialogs } from '../guide/guide-dialogs';
import { type Planting } from '../planting';
import { PlantingDialogs } from '../planting/planting-dialogs';
import { PlantingService } from '../planting/planting-service';
import { type Rectangle, type Space, type SpaceSun } from '../space';
import { SeasonFollowUp } from '../season/season-follow-up';
import { SeasonService } from '../season/season-service';
import { SpaceService } from '../space/space-service';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { AddSpace, type AddSpaceData } from '../walk/add-space';
import { CropProjectService } from './crop-project-service';
import { drawnSpaces, GardenPlan, type PlanSpace, type ProjectMarker } from './garden-plan';
import { readSize, type SizeTexts } from './garden-size';
import { yearlyDayText } from './last-frost.rule';
import { sizeText } from './metres.rule';
import { PlanDialogs } from './plan-dialogs';
import { PlanEditor } from './plan-editor';
import { checkRectangle, freeSpot, newSpaceSize } from './plan-geometry.rule';
import { PlacementFields, placementProblemText } from './placement-fields';
import { ProjectDetail } from './project-detail';
import { ProjectDialogs } from './project-dialogs';
import { ProjectList } from './project-list';
import { markerState, projectLabel, recordKey, shortDay, startIcon } from './project-text';
import { SpaceDetail } from './space-detail';
import { sunKeys } from './sun-field';
import { SunSaving } from './sun-saving';

const messageDuration = 6000;

type PlanState = 'loading' | 'error' | 'no-garden' | 'ready';

/**
 * The Plan page (`/plan/:gardenId`): the garden's size and last spring frost, its plan with the
 * drawn spaces, and every space with its sun and the way to put it on the plan. On a phone a space opens in a sheet and is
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
    MatFabButton,
    MatIconButton,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    NgTemplateOutlet,
    PlacementFields,
    PlanEditor,
    ProjectDetail,
    ProjectList,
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
  private readonly projectDialogs = inject(ProjectDialogs);
  protected readonly guides = inject(GuideDialogs);
  private readonly plantingDialogs = inject(PlantingDialogs);
  private readonly today = inject(Today).date;

  readonly gardenId = input<HortinisUuid>();

  protected readonly gardens = this.currentGarden.list;
  /**
   * A project to show in the desktop side panel, handed over in the navigation state by Tasks
   * and the walk (the page guard drops query parameters).
   */
  private readonly requestedProject = computed(() => {
    const project = this.router.lastSuccessfulNavigation()?.extras.state?.['project'];
    return typeof project === 'string' ? (project as HortinisUuid) : undefined;
  });
  protected readonly garden = computed(
    () => this.gardens()?.find(({ id }) => id === this.gardenId()) ?? null,
  );
  protected readonly size = computed(() => this.garden()?.size);
  protected readonly lastFrost = computed(() => this.garden()?.lastFrost);
  protected readonly lastFrostText = computed(() => {
    const frost = this.lastFrost();
    if (frost?.kind !== 'date') {
      return this.language.text(frost ? 'noSpringFrost' : 'lastFrostNotSet');
    }
    const locale = dateLocale(this.language.language());
    return this.language.text('lastFrostOn', {
      date: yearlyDayText(frost.month, frost.day, locale),
    });
  });
  /** "Change: Last spring frost", the accessible name of the button. */
  protected readonly lastFrostAction = computed(() =>
    this.language.text(this.lastFrost() ? 'changeLastFrost' : 'setLastFrost'),
  );
  protected readonly sunSaving = inject(SunSaving);
  private readonly spacesResource = this.spaceService.spaces(() => this.gardenId());
  private readonly plantingsResource = inject(PlantingService).gardenPlantings(() =>
    this.gardenId(),
  );
  private readonly projectsRead = inject(CropProjectService).projects(() => this.gardenId());
  /** The garden's crop projects by group, with the done ones. */
  protected readonly projects = computed(() => this.projectsRead.value());
  /** The projects not done, in group order. */
  private readonly openProjects = computed(() => {
    const groups = this.projects()?.groups;
    return groups ? [...groups.overdue, ...groups.today, ...groups.comingUp, ...groups.noDate] : [];
  });
  protected readonly projectCount = computed(() => {
    const projects = this.projects();
    return projects ? this.openProjects().length + projects.done.length : 0;
  });
  protected readonly markers = computed<ProjectMarker[]>(() =>
    this.openProjects().map((view) => ({
      projectId: view.project.id,
      spaceId: view.project.spaceId,
      point: view.project.point,
      state: markerState(view),
      label: projectLabel(view, this.language, this.today()),
      sow: view.project.start === 'sown',
    })),
  );

  private readonly seasonFollowUp = inject(SeasonFollowUp);
  private readonly draftRead = inject(SeasonService).draft(() => this.gardenId());
  /** The garden's season draft; `null` without one, `undefined` while it loads. */
  protected readonly seasonDraft = computed(() =>
    this.draftRead.hasValue() ? this.draftRead.value() : undefined,
  );
  /** "6 crops · changed Sun 17 Jan". */
  protected readonly seasonDraftText = computed(() => {
    const draft = this.seasonDraft();
    return draft
      ? this.language.text(
          this.language.plural(draft.rows.length, 'seasonChangedOne', 'seasonChangedOther'),
          {
            count: this.language.number(draft.rows.length),
            date: shortDay(draft.changedOn, this.language, this.today()),
          },
        )
      : '';
  });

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
      planned: this.openProjects().filter(({ project }) => project.spaceId === space.id).length,
      sun: space.sun,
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
  protected readonly selectedProjects = computed(() =>
    this.openProjects().filter(({ project }) => project.spaceId === this.selectedId()),
  );
  /** The project shown in the desktop side panel, over the space. */
  protected readonly selectedProjectId = linkedSignal<
    { gardenId: HortinisUuid | undefined; project: HortinisUuid | undefined },
    HortinisUuid | null
  >({
    source: () => ({ gardenId: this.gardenId(), project: this.requestedProject() }),
    computation: ({ project }) => project ?? null,
  });
  protected readonly selectedProject = computed(() => {
    const id = this.selectedProjectId();
    const projects = this.projects();
    return id && projects
      ? ([...this.openProjects(), ...projects.done].find(({ project }) => project.id === id) ??
          null)
      : null;
  });
  protected readonly selectedWindows = inject(CatalogEvidenceService).windows(() => {
    const project = this.selectedProject()?.project;
    return project && { crop: project.crop, variety: project.variety };
  });
  protected readonly recordKey = recordKey;
  protected readonly startIcon = startIcon;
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
  /** A saved project whose row takes focus once the live read shows it. */
  private readonly pendingProjectFocus = signal<HortinisUuid | null>(null);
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
  /** A size is typed but not saved: a restart would drop it. */
  private readonly sizeTyped = computed(() => {
    const { width, length } = this.sizeModel();
    return !this.size() && !!(width.trim() || length.trim());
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
      !!this.projectsRead.error() ||
      !!this.draftRead.error() ||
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
    this.sunSaving.forget();
    // The layout shows no notice while the plan is being edited or a garden size is typed.
    const { planEditing } = inject(Notices);
    planEditing.set(computed(() => (this.device.wide() && this.editing()) || this.sizeTyped()));
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      planEditing.set(null);
    });
    // After placing a new space, Remove from plan or its Undo, focus goes where the live read
    // shows the space. It waits until the space's own change shows, and gives up if the
    // gardener has moved focus or the space is gone.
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
    afterRenderEffect(() => {
      const id = this.pendingProjectFocus();
      const projects = this.projects();
      if (!id || !projects) {
        return;
      }
      const shown = [...this.openProjects(), ...projects.done].some(
        ({ project }) => project.id === id,
      );
      // Once the live read has the project, its row takes focus, or the panel's heading when
      // the panel does not list it (a space panel showing another space).
      if (
        untracked(() => this.focus(`[data-project="${id}"]`)) ||
        (shown && untracked(() => this.focus(...this.panelHeadings())))
      ) {
        this.pendingProjectFocus.set(null);
      }
    });
    // After the season page created projects or discarded the draft, or an Undo, focus goes to
    // the season entry or Crop projects once the live reads show the result.
    afterRenderEffect(() => {
      const target = this.seasonFollowUp.focus();
      const draft = this.seasonDraft();
      if (!target || draft === undefined || !this.projects() || this.state() !== 'ready') {
        return;
      }
      const shown = target === 'projects' || (target === 'draft') === !!draft;
      const selectors =
        target === 'projects'
          ? ['#projects-heading', '#projects-panel-heading']
          : ['#season-entry'];
      untracked(() => {
        if (shown && this.focus(...selectors)) {
          this.seasonFollowUp.focus.set(null);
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

  protected sunText(space: PlanSpace): string {
    return this.language.text(space.sun ? sunKeys[space.sun] : 'sunNotKnown');
  }

  /** "2 × 7 m · Full sun", for a phone row. */
  protected sizeAndSun(space: PlanSpace): string {
    const sun = space.sun ? this.sunText(space) : this.language.text('sunNotKnownRow');
    return `${this.spaceSize(space)} · ${sun}`;
  }

  protected growing(space: PlanSpace): string {
    return space.growing
      ? this.language.text('growingCount', { count: space.growing })
      : this.language.text('spaceEmpty');
  }

  /** "2 growing · 1 planned". */
  protected growingAndPlanned(space: PlanSpace): string {
    const planned = space.planned
      ? this.language.text(
          this.language.plural(space.planned, 'plannedCountOne', 'plannedCountOther'),
          { count: this.language.number(space.planned) },
        )
      : '';
    return [this.growing(space), planned].filter(Boolean).join(' · ');
  }

  /** A tap on the plan or a row: the phone sheet, or the desktop side panel. */
  protected async openSpace(space: PlanSpace): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    if (this.device.wide()) {
      this.selectedProjectId.set(null);
      this.selectedId.set(space.id);
      this.focusLater('#space-panel-heading');
      return;
    }
    const choice = await this.planDialogs.space({ gardenId, space, size: this.size() });
    if (choice === 'place') {
      await this.place(space);
    } else if (choice === 'walk') {
      await this.openWalk(space);
    } else if (choice === 'plan') {
      await this.planCrop(space.id);
    } else if (choice) {
      await this.openProject(choice.project.project.id);
    }
  }

  // Crop projects

  /**
   * A project row or marker: full screen on a phone, in the side panel on desktop. On desktop
   * the panel goes back to the space it was opened from, or to Crop projects.
   */
  protected async openProject(projectId: HortinisUuid, fromSpace = false): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    if (this.device.wide()) {
      if (!fromSpace) {
        this.selectedId.set(null);
      }
      this.selectedProjectId.set(projectId);
      this.focusLater('#project-panel-name');
      return;
    }
    const rows = [...this.openProjects(), ...(this.projects()?.done ?? [])].map(
      ({ project }) => project.id,
    );
    const index = rows.indexOf(projectId);
    const next = rows[index + 1] ?? rows[index - 1];
    if ((await this.projectDialogs.open(gardenId, projectId)) === 'deleted') {
      // Its row is gone: focus the next project row, or Crop projects.
      this.focusLater(...(next ? [`[data-project="${next}"]`] : []), '#projects-heading');
    }
  }

  /** The heading of what the page lists: the side panel's on desktop, Crop projects on a phone. */
  private panelHeadings(): string[] {
    if (!this.device.wide()) {
      return ['#projects-heading'];
    }
    return this.selectedId() ? ['#space-panel-heading'] : ['#projects-panel-heading'];
  }

  /** Plan a crop, in a space when given; focus then goes to its row. */
  protected async planCrop(spaceId?: HortinisUuid): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    const project = await this.projectDialogs.form({ gardenId, spaceId });
    if (project) {
      this.pendingProjectFocus.set(project.id);
    }
  }

  /** Drafts a season, or resumes the draft. The page there moves focus itself. */
  protected async openSeason(): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.router.navigate(['/plan', gardenId, 'season'], { info: keepFocusInfo });
    }
  }

  /** Back to the Crop projects list in the desktop side panel. */
  protected showProjects(): void {
    this.selectedProjectId.set(null);
    this.selectedId.set(null);
    this.focusLater('#projects-panel-heading');
  }

  protected async clearPlanting(planting: Planting, space: PlanSpace): Promise<void> {
    if (await this.plantingDialogs.clear(planting, space.name)) {
      this.focusLater(
        `[data-growing]:not([data-growing="${planting.id}"]) button`,
        '[data-focus="growing"]',
      );
    }
  }

  protected async changeProject(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.projectDialogs.form({ gardenId, project: view.project });
    }
  }

  protected async rescheduleProject(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId && (await this.projectDialogs.reschedule(gardenId, view))) {
      this.focusLater('.panel [data-focus="window"]');
    }
  }

  protected async recordProject(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId && (await this.projectDialogs.record(gardenId, view))) {
      this.focusLater('#project-panel-name');
    }
  }

  /** Plans the rest of a recorded project; Cancel returns focus to the offer. */
  protected async planRemaining(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId && (await this.projectDialogs.planRemaining(gardenId, view))) {
      this.focusLater('#project-panel-name');
    }
  }

  /** Deletes at once; focus goes to the next row the panel lists, or to its heading. */
  protected async deleteProject(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return;
    }
    // The panel goes back to what it showed: the selected space's projects, or them all.
    const rows = (
      this.selectedId()
        ? this.selectedProjects()
        : [...this.openProjects(), ...(this.projects()?.done ?? [])]
    ).map(({ project }) => project.id);
    const index = rows.indexOf(view.project.id);
    const next = rows[index + 1] ?? rows[index - 1];
    if (await this.projectDialogs.delete(gardenId, view)) {
      this.selectedProjectId.set(null);
      this.focusLater(...(next ? [`[data-project="${next}"]`] : []), ...this.panelHeadings());
    }
  }

  /** The walk of a project's space: its planting, or the plantings it waits for. */
  protected async openProjectSpace(view: ProjectView): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.router.navigate(['/walk', gardenId, view.project.spaceId]);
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

  protected async openLastFrost(): Promise<void> {
    const garden = this.garden();
    if (garden) {
      await this.planDialogs.lastFrost({ gardenId: garden.id, lastFrost: garden.lastFrost });
    }
  }

  protected async openSun(): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.planDialogs.sun(gardenId);
    }
  }

  protected async saveSun(space: PlanSpace, sun: SpaceSun | undefined): Promise<void> {
    const gardenId = this.gardenId();
    if (gardenId) {
      await this.sunSaving.save(gardenId, space.id, sun);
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
    const start = this.document.activeElement;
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
    const selector = `.edit [data-space="${space.id}"]`;
    if (space.rectangle) {
      this.focusLater(selector);
    } else {
      // A space new to the plan shows once the live read draws it.
      this.pendingFocus.set({ selectors: [selector], spaceId: space.id, drawn: false, start });
    }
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
    if (this.projectsRead.error()) {
      this.projectsRead.reload();
    }
    if (this.draftRead.error()) {
      this.draftRead.reload();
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
