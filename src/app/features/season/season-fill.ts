import { inject, signal } from '@angular/core';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type SeasonRun } from '../season-draft';
import { sameValue } from './season-draft.rule';
import { SeasonFollowUp } from './season-follow-up';
import { type RowChange, runChanges } from './season-planning.rule';
import { type SeasonSaving } from './season-saving';
import { type SeasonFailure, SeasonService } from './season-service';
import { countedText } from './season-text';

/** What the last run did, shown above the crops until the next one or until the page is left. */
export type FillOutcome =
  | {
      /** `again` when it changed values filled in before. */
      kind: 'done' | 'again';
      run: SeasonRun;
      changes: RowChange[];
    }
  | { kind: 'failed' | 'other-tab' | 'undo-refused' };

/**
 * Filling a season draft in, taking the last run back and removing every filled value. Changes
 * waiting to be saved are saved first. `gardenId` reads the garden the page shows. Create it in
 * an injection context.
 */
export class SeasonFill {
  private readonly service = inject(SeasonService);
  private readonly followUp = inject(SeasonFollowUp);
  private readonly language = inject(AppLanguage);

  private readonly busy = signal(false);
  readonly running = this.busy.asReadonly();
  private readonly shown = signal<FillOutcome | null>(null);
  readonly outcome = this.shown.asReadonly();

  constructor(
    private readonly gardenId: () => HortinisUuid | undefined,
    private readonly saving: SeasonSaving,
  ) {}

  /** Resolves with whether there is something new to read above the crops. */
  async fill(needing: () => number): Promise<boolean> {
    return this.whenSaved(async (gardenId) => {
      const result = await this.attempt(() => this.service.fill(gardenId));
      if (!result.ok) {
        // Another tab changed the draft, or removed a space the run chose.
        const elsewhere =
          result.failure === 'draft-changed' || result.failure === 'space-unavailable';
        this.shown.set({ kind: elsewhere ? 'other-tab' : 'failed' });
        return true;
      }
      const run = result.value;
      const changes = runChanges(run);
      if (changes.length) {
        // The numbers a repeat starts with are no value of an earlier run.
        const again = changes.some(
          ({ rowId, value, before }) =>
            before !== undefined &&
            (value !== 'repeat' ||
              !!run.before.find(({ id }) => id === rowId)?.filled?.repeat?.factId),
        );
        this.shown.set({ kind: again ? 'again' : 'done', run, changes });
        return true;
      }
      // Only reasons changed: this is the draft's last run now, so the one before cannot be undone.
      if (!sameValue(run.before, run.after) || !this.isRun()) {
        this.shown.set(null);
      }
      const left = needing();
      this.followUp.show(
        [
          this.language.text('nothingToFill'),
          ...(left
            ? [countedText(left, 'cropsNeedYouOne', 'cropsNeedYouOther', this.language)]
            : []),
        ].join(' '),
      );
      return false;
    });
  }

  /** Takes the last run back, but for what was edited since. */
  async undo(): Promise<void> {
    const outcome = this.shown();
    if (!outcome || !('run' in outcome)) {
      return;
    }
    await this.whenSaved(async (gardenId) => {
      const result = await this.attempt(() => this.service.undoFill(gardenId, outcome.run));
      if (result.ok) {
        this.shown.set(null);
        this.followUp.show(this.language.text('fillUndone'));
      } else if (result.failure === 'run-outdated') {
        this.shown.set({ kind: 'undo-refused' });
      } else {
        this.followUp.show(this.language.text('undoFailed'));
      }
      return true;
    });
  }

  /** Removes every value Hortinis filled in, with Undo, which still works once the page is left. */
  async removeFilled(): Promise<void> {
    await this.whenSaved(async (gardenId) => {
      const result = await this.attempt(() => this.service.clearFilled(gardenId));
      if (!result.ok) {
        this.followUp.show(this.language.text('removeFilledFailed'));
        return true;
      }
      this.shown.set(null);
      const removed = runChanges(result.value).filter(({ after }) => after === undefined).length;
      this.followUp
        .show(
          countedText(removed, 'filledRemovedOne', 'filledRemovedOther', this.language),
          this.language.text('undo'),
        )
        .onAction()
        .subscribe(() => void this.putBack(gardenId, result.value));
      return true;
    });
  }

  private async putBack(gardenId: HortinisUuid, run: SeasonRun): Promise<void> {
    await this.saving.settled();
    const result = await this.attempt(() => this.service.undoFill(gardenId, run));
    if (!result.ok) {
      this.followUp.show(
        this.language.text(result.failure === 'run-outdated' ? 'undoFillRefused' : 'undoFailed'),
      );
    }
  }

  private isRun(): boolean {
    const outcome = this.shown();
    return !!outcome && 'run' in outcome;
  }

  /** Runs one command at a time, once every change is saved. */
  private async whenSaved(command: (gardenId: HortinisUuid) => Promise<boolean>): Promise<boolean> {
    const gardenId = this.gardenId();
    if (!gardenId || this.busy()) {
      return false;
    }
    this.busy.set(true);
    try {
      // The page already says when a change is not saved.
      return (await this.saving.settled()) && (await command(gardenId));
    } finally {
      this.busy.set(false);
    }
  }

  /** An unexpected error, such as a full disk, is one more way to fail here. */
  private async attempt<R extends { ok: true } | { ok: false; failure: SeasonFailure }>(
    command: () => Promise<R>,
  ): Promise<R | { ok: false; failure: 'unexpected' }> {
    try {
      return await command();
    } catch {
      return { ok: false, failure: 'unexpected' };
    }
  }
}
