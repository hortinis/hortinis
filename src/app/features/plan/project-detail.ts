import { Component, computed, inject, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type ProjectView } from '../crop-project';
import { type GardenSize } from '../garden';
import { GuideLink } from '../guide/guide-link';
import { plantingText } from '../planting/planting-form/planting-model';
import { type CatalogWindows as Windows } from '../suggestion';
import { CatalogWindows } from './catalog-windows';
import { GardenPlan, type PlanSpace, type ProjectMarker } from './garden-plan';
import { metresText } from './metres.rule';
import { pointInMetres } from './plan-geometry.rule';
import { ProjectEstimate } from './project-estimate';
import {
  listText,
  markerState,
  plannedText,
  projectLabel,
  projectName,
  repeatText,
  shortDay,
  someOfText,
  windowText,
} from './project-text';

/**
 * A crop project: its status, planned window with the earlier ones, amounts, where it goes with
 * a map of its space, how a goal was estimated, the way into its growing guide, and the catalog
 * windows, collapsed. The phone shows it full screen, the desktop in the Plan page's side panel; the parent owns the actions.
 */
@Component({
  imports: [CatalogWindows, GardenPlan, GuideLink, MatButton, MatIcon, ProjectEstimate],
  selector: 'hortinis-project-detail',
  styleUrl: './project-detail.scss',
  templateUrl: './project-detail.html',
})
export class ProjectDetail {
  protected readonly language = inject(AppLanguage);
  protected readonly today = inject(Today).date;

  readonly view = input.required<ProjectView>();
  /** The garden's spaces, for the map. */
  readonly spaces = input<readonly PlanSpace[]>([]);
  readonly size = input<GardenSize>();
  readonly windows = input<Windows>();
  readonly windowsFailed = input(false);
  /** The `id` of the name, which takes focus when the project opens. */
  readonly headingId = input('project-name');
  /** "Open North bed to clear them". */
  readonly openSpace = output();
  /** "Plan the remaining 20", while the rest of a recorded project is not planned. */
  readonly planRemaining = output();
  /** Opens the growing guide of the project's crop and variety. */
  readonly openGuide = output();

  protected readonly project = computed(() => this.view().project);
  protected readonly name = computed(() => projectName(this.project(), this.language));
  /** Only a catalog crop has a guide, and only with a catalog. */
  protected readonly hasGuide = computed(
    () => this.project().crop.source === 'catalog' && this.windows()?.status !== 'no-catalog',
  );
  protected readonly sow = computed(() => this.project().start === 'sown');
  protected readonly space = computed(() =>
    this.spaces().find(({ id }) => id === this.project().spaceId),
  );
  protected readonly waiting = computed(() => {
    const wait = this.view().status.wait;
    return wait.kind === 'waiting'
      ? wait.plantings.map((planting) => plantingText(planting, this.language.language()))
      : undefined;
  });
  protected readonly waitingList = computed(() => listText(this.waiting() ?? [], this.language));

  protected readonly planned = computed(() => plannedText(this.project(), this.language));
  protected readonly someOf = computed(() => someOfText(this.view(), this.language));
  protected readonly repeat = computed(() => repeatText(this.project(), this.language));

  protected readonly windowLine = computed(() =>
    windowText(this.project().window, this.language, this.today()),
  );
  protected readonly earlier = computed(() =>
    [...this.project().earlierWindows].reverse().map((earlier) =>
      this.language.text('movedFrom', {
        window: windowText(earlier, this.language, this.today()),
        date: shortDay(earlier.movedOn, this.language, this.today()),
      }),
    ),
  );

  /** "1.8 m from left, 3.8 m from top", shown while the space is on the plan. */
  protected readonly pointLine = computed(() => {
    const point = this.project().point;
    const rectangle = this.space()?.rectangle;
    if (!point || !rectangle) {
      return this.language.text('wholeSpace');
    }
    const { x, y } = pointInMetres(rectangle, point);
    const language = this.language.language();
    return this.language.text('pointValue', {
      x: metresText(x, language),
      y: metresText(y, language),
    });
  });

  protected readonly markers = computed<ProjectMarker[]>(() => {
    const view = this.view();
    return view.project.recorded
      ? []
      : [
          {
            projectId: view.project.id,
            spaceId: view.project.spaceId,
            point: view.project.point,
            state: markerState(view),
            label: projectLabel(view, this.language, this.today()),
            sow: view.project.start === 'sown',
          },
        ];
  });

  protected day(date: LocalDate): string {
    const text = shortDay(date, this.language, this.today());
    return text.charAt(0).toLocaleUpperCase() + text.slice(1);
  }
}
