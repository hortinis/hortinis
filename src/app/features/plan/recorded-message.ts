import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MAT_SNACK_BAR_DATA,
  MatSnackBarAction,
  MatSnackBarActions,
  MatSnackBarLabel,
  MatSnackBarRef,
} from '@angular/material/snack-bar';
import { AppLanguage } from '../../localization/app-language';

export interface RecordedMessageData {
  readonly text: string;
  /** "Plan the remaining 20". */
  readonly planText: string;
  readonly plan: () => void;
  readonly undo: () => void;
}

/** The message after recording fewer than planned: Plan the remaining, and Undo. */
@Component({
  imports: [MatButton, MatSnackBarAction, MatSnackBarActions, MatSnackBarLabel],
  selector: 'hortinis-recorded-message',
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
    }

    .label {
      flex: 1 1 260px;
    }

    .actions {
      flex-wrap: wrap;
      justify-content: flex-end;
      padding-bottom: 4px;
    }
  `,
  template: `
    <div matSnackBarLabel class="label">{{ data.text }}</div>
    <div matSnackBarActions class="actions">
      <button matButton matSnackBarAction type="button" (click)="act(data.plan)">
        {{ data.planText }}
      </button>
      <button matButton matSnackBarAction type="button" (click)="act(data.undo)">
        {{ language.text('undo') }}
      </button>
    </div>
  `,
})
export class RecordedMessage {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<RecordedMessageData>(MAT_SNACK_BAR_DATA);
  private readonly message = inject<MatSnackBarRef<RecordedMessage>>(MatSnackBarRef);

  protected act(action: () => void): void {
    this.message.dismiss();
    action();
  }
}
