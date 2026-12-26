import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { AppLanguage } from '../../localization/app-language';
import { countedText } from './season-text';

/** Asks before discarding a season draft with crops. Closes with `true` to discard it. */
@Component({
  imports: [MatButton, MatDialogModule],
  selector: 'hortinis-discard-draft',
  styles: `
    mat-dialog-actions {
      gap: 8px;
    }

    .discard {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
    }
  `,
  template: `
    <h2 mat-dialog-title>{{ language.text('discardHeading') }}</h2>
    <mat-dialog-content>
      <p>{{ text() }}</p>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button matButton type="button" class="keep" [matDialogClose]="false">
        {{ language.text('keepDraft') }}
      </button>
      <button matButton="filled" type="button" class="discard" [matDialogClose]="true">
        {{ language.text('discardDraft') }}
      </button>
    </mat-dialog-actions>
  `,
})
export class DiscardDraft {
  protected readonly language = inject(AppLanguage);
  /** The number of crops in the draft. */
  private readonly count = inject<number>(MAT_DIALOG_DATA);

  protected text(): string {
    return countedText(this.count, 'discardTextOne', 'discardTextOther', this.language);
  }
}
