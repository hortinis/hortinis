import {
  afterNextRender,
  Component,
  effect,
  inject,
  Injector,
  untracked,
  viewChild,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Device } from '../../utils/device';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { RecordWatering, type SaveWatering } from './record-watering';
import { RemindDate, type SaveReminder } from './remind-date';
import { type SuggestionResponse, SuggestionResponses } from './suggestion-responses';
import { SuggestionView } from './suggestion-view';

export interface SuggestionDialogData {
  readonly gardenId: HortinisUuid;
  readonly suggestionId: string;
  /** Opens Change reminder date alone, from Reminders and dismissed. */
  readonly changeDate?: boolean;
}

/**
 * The response written, `answered` when another tab or window answered the suggestion
 * meanwhile, or `undefined` when the dialog closed without an answer.
 */
export type SuggestionDialogResult = SuggestionResponse | 'answered' | undefined;

/** The width of the suggestion on a larger screen, with its responses beside the evidence. */
const suggestionDialogWidth = '860px';
/** The width of a response step on a larger screen, as Log work. */
const stepWidth = '600px';

/**
 * A suggestion in its own dialog: from Tasks on a phone, from the walk's suggestion mark on a
 * larger screen, and Change reminder date. Record watering and Remind me later are steps in
 * the same dialog.
 */
@Component({
  imports: [RecordWatering, RemindDate, SuggestionView],
  providers: [SuggestionResponses],
  selector: 'hortinis-suggestion-dialog',
  templateUrl: './suggestion-dialog.html',
  styles: ':host { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; }',
})
export class SuggestionDialog {
  protected readonly device = inject(Device);
  protected readonly data = inject<SuggestionDialogData>(MAT_DIALOG_DATA);
  protected readonly flow = inject(SuggestionResponses);

  private readonly dialog =
    inject<MatDialogRef<SuggestionDialog, SuggestionDialogResult>>(MatDialogRef);
  private readonly injector = inject(Injector);
  private readonly view = viewChild(SuggestionView);
  private readonly recordStep = viewChild(RecordWatering);
  private readonly remindStep = viewChild(RemindDate);

  protected readonly saveWatering: SaveWatering = async (input) => {
    const result = await this.flow.recordWatering(input);
    if (result?.ok) {
      this.dialog.close('record');
    }
    return result;
  };

  protected readonly saveReminder: SaveReminder = async (on: LocalDate) => {
    const result = await this.flow.remind(on);
    if (result?.ok) {
      this.dialog.close('remind');
    }
    return result;
  };

  constructor() {
    this.flow.open(this.data.gardenId, this.data.suggestionId);
    if (this.data.changeDate) {
      this.flow.step.set('remind');
    }
    // Escape and the backdrop leave a step first, then close; never while a response is written.
    this.dialog.disableClose = true;
    this.dialog.keydownEvents().subscribe((event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.leave();
      }
    });
    this.dialog.backdropClick().subscribe(() => this.leave());

    // Closes the dialog, which lives outside Angular's signal graph, once another tab or window
    // answered the suggestion.
    effect(() => {
      if (this.flow.answered() && !this.flow.busy()) {
        untracked(() => this.dialog.close('answered'));
      }
    });
  }

  protected async respond(response: SuggestionResponse): Promise<void> {
    if (response === 'record' || response === 'remind') {
      this.showStep(response);
      return;
    }
    const result = await (response === 'accept' ? this.flow.accept() : this.flow.dismiss());
    if (result?.ok) {
      this.dialog.close(response);
    }
  }

  protected close(): void {
    if (!this.flow.busy()) {
      this.dialog.close();
    }
  }

  /** Back from a step to the suggestion, or Change reminder date's Cancel. */
  protected showView(): void {
    if (this.data.changeDate) {
      this.close();
      return;
    }
    this.flow.alert.set(null);
    this.flow.failed.set(null);
    this.flow.step.set('view');
    this.resize(suggestionDialogWidth);
    afterNextRender(() => this.view()?.focusTitle(), { injector: this.injector });
  }

  private showStep(step: 'record' | 'remind'): void {
    this.flow.step.set(step);
    this.resize(stepWidth);
    afterNextRender(
      () => (step === 'record' ? this.recordStep() : this.remindStep())?.focusTitle(),
      { injector: this.injector },
    );
  }

  private leave(): void {
    if (this.flow.step() === 'view') {
      this.close();
    } else if (!this.flow.busy()) {
      this.showView();
    }
  }

  private resize(width: string): void {
    if (this.device.wide() && !this.data.changeDate) {
      this.dialog.updateSize(width);
    }
  }
}
