import { inject, Service, signal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type SeasonCreation } from '../season-draft';
import { SeasonService } from './season-service';
import { countedText } from './season-text';

const messageDuration = 6000;

/** What the Plan page focuses next: its entry with or without a draft, or Crop projects. */
export type PlanFocus = 'draft' | 'no-draft' | 'projects';

/**
 * What follows on the Plan page once the season page has created projects or discarded the
 * draft: the message with its Undo, and where focus goes. It outlives the season page.
 */
@Service()
export class SeasonFollowUp {
  private readonly service = inject(SeasonService);
  private readonly language = inject(AppLanguage);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);

  /** Read and cleared by the Plan page. */
  readonly focus = signal<PlanFocus | null>(null);

  /** "8 crop projects created. 1 crop stays in the draft.", with Undo. */
  created(gardenId: HortinisUuid, creation: SeasonCreation, left: number): void {
    const count = this.count(creation);
    const text = [
      countedText(count, 'projectsCreatedOne', 'projectsCreatedOther', this.language),
      ...(left ? [countedText(left, 'cropsStayOne', 'cropsStayOther', this.language)] : []),
    ].join(' ');
    this.focus.set(left ? 'draft' : 'projects');
    this.show(text, this.language.text('undo'))
      .onAction()
      .subscribe(() => void this.undo(gardenId, creation));
  }

  discarded(): void {
    this.focus.set('no-draft');
    this.show(this.language.text('draftDiscarded'));
  }

  show(text: string, action?: string) {
    return this.snackBar.open(text, action, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }

  private async undo(gardenId: HortinisUuid, creation: SeasonCreation): Promise<void> {
    let failure: string | undefined;
    try {
      const result = await this.service.undoCreate(gardenId, creation);
      failure = result.ok ? undefined : result.failure;
    } catch {
      failure = 'unexpected';
    }
    if (this.router.url === `/plan/${gardenId}`) {
      this.focus.set(failure ? 'projects' : 'draft');
    }
    this.show(
      failure
        ? this.language.text(failure === 'projects-changed' ? 'createUndoRefused' : 'undoFailed')
        : countedText(
            this.count(creation),
            'projectsRemovedOne',
            'projectsRemovedOther',
            this.language,
          ),
    );
  }

  private count({ rows }: SeasonCreation): number {
    return rows.reduce((count, { projectIds }) => count + projectIds.length, 0);
  }
}
