import { Component, computed, inject, input, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { Today } from '../../utils/today';
import { type GardenProjects, type ProjectView } from '../crop-project';
import { projectAmount, projectChip, projectLine, projectName, startIcon } from './project-text';

/**
 * A garden's crop projects by group, as on the Plan page: Overdue, Window open, Coming up,
 * No date, then Done. A row opens its project.
 */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-project-list',
  styleUrl: './project-list.scss',
  templateUrl: './project-list.html',
})
export class ProjectList {
  protected readonly language = inject(AppLanguage);
  protected readonly today = inject(Today).date;

  readonly projects = input.required<GardenProjects>();
  /** Without a space, for the projects of one space. */
  readonly withSpace = input(true);
  readonly withDone = input(true);
  readonly selectedId = input<string | null>(null);
  /** Rows only, without group headings, such as a space's planned projects. */
  readonly flat = input(false);
  readonly open = output<ProjectView>();

  protected readonly groups = computed(() => {
    const { groups, done } = this.projects();
    const all: { key: string; label: MessageKey; views: ProjectView[] }[] = [
      { key: 'overdue', label: 'overdue', views: groups.overdue },
      { key: 'open', label: 'windowOpen', views: groups.today },
      { key: 'coming-up', label: 'comingUp', views: groups.comingUp },
      { key: 'no-date', label: 'noDate', views: groups.noDate },
      { key: 'done', label: 'doneGroup', views: this.withDone() ? done : [] },
    ];
    return all.filter(({ views }) => views.length);
  });

  protected name(view: ProjectView): string {
    return projectName(view.project, this.language);
  }

  protected line(view: ProjectView): string {
    return [
      projectLine(view, this.language, this.today()),
      this.withSpace() ? view.spaceName : '',
      projectAmount(view, this.language),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  protected chipOf(view: ProjectView) {
    return projectChip(view, this.language, this.today());
  }

  protected icon(view: ProjectView): string {
    return startIcon(view.project);
  }
}
