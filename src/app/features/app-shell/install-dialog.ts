import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { InstallSteps } from './install-steps';
import { type InstallVariant } from './install-variant.rule';

export interface InstallDialogData {
  readonly variant: InstallVariant;
  readonly hasGarden: boolean;
}

/** The steps to install Hortinis by hand: a sheet on a phone, a dialog on a larger screen. */
@Component({
  imports: [InstallSteps, MatButton, MatDialogModule, MatIcon],
  selector: 'hortinis-install-dialog',
  template: `
    <h2 mat-dialog-title tabindex="-1">{{ language.text(title) }}</h2>
    <mat-dialog-content>
      @switch (data.variant) {
        @case ('ios-safari') {
          @if (data.hasGarden) {
            <p class="note"><mat-icon svgIcon="hortinis:info" />{{ language.text('iosEmpty') }}</p>
          } @else {
            <p>{{ language.text('iosWhy') }}</p>
          }
        }
        @case ('ios-other') {
          @if (data.hasGarden) {
            <p class="note">
              <mat-icon svgIcon="hortinis:info" />{{ language.text('iosEmptyOther') }}
            </p>
          } @else {
            <p>{{ language.text('iosWhyOther') }}</p>
          }
        }
      }
      <hortinis-install-steps [variant]="data.variant" />
      @if (data.variant === 'firefox-android') {
        <p>{{ language.text('firefoxInstalled') }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      <button matButton="tonal" class="close" type="button" matDialogClose>
        {{ language.text('close') }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.875rem;
      line-height: 1.25rem;
    }

    .note {
      display: flex;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 12px;
      background: light-dark(#f5e6cc, #4b4337);
      color: var(--mat-sys-on-surface);

      mat-icon {
        flex: none;
        width: 20px;
        height: 20px;
      }
    }

    @media (max-width: 759px) {
      .close {
        width: 100%;
      }
    }
  `,
})
export class InstallDialog {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<InstallDialogData>(MAT_DIALOG_DATA);

  protected readonly title: MessageKey =
    this.data.variant === 'firefox-android'
      ? 'installFromFirefox'
      : this.data.variant.startsWith('chromium-')
        ? 'installFromBrowser'
        : 'installHortinis';
}
