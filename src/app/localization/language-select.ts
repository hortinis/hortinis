import { Component, inject } from '@angular/core';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from './app-language';

/** English / Français toggle; each language is named in its own language. */
@Component({
  imports: [MatButtonToggle, MatButtonToggleGroup, MatIcon],
  selector: 'hortinis-language-select',
  template: `
    <div class="label" id="language-label">
      <mat-icon svgIcon="hortinis:globe" />{{ language.text('language') }}
    </div>
    <!-- The check mark is an 18 px icon beside the label, as in the design. -->
    <mat-button-toggle-group
      aria-labelledby="language-label"
      hideSingleSelectionIndicator
      [value]="language.language()"
      (change)="language.select($event.value)"
    >
      <mat-button-toggle value="en" lang="en">
        @if (language.language() === 'en') {
          <mat-icon class="check" svgIcon="hortinis:check" />
        }
        English
      </mat-button-toggle>
      <mat-button-toggle value="fr" lang="fr">
        @if (language.language() === 'fr') {
          <mat-icon class="check" svgIcon="hortinis:check" />
        }
        Français
      </mat-button-toggle>
    </mat-button-toggle-group>
  `,
  styles: `
    :host {
      display: block;
    }

    .label {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 16px 8px;
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.75rem;
      font-weight: 500;

      mat-icon {
        width: 18px;
        height: 18px;
      }
    }

    mat-button-toggle-group {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin: 0 4px;
    }

    .check {
      width: 18px;
      height: 18px;
      margin-right: 6px;
    }
  `,
})
export class LanguageSelect {
  protected readonly language = inject(AppLanguage);
}
