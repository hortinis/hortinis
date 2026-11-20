import { Component, inject } from '@angular/core';
import { AppLanguage } from './app-language';

@Component({
  selector: 'hortinis-language-select',
  template: `
    <label>
      {{ language.text('language') }}
      <select [value]="language.language()" (change)="language.select(select.value)" #select>
        <option value="en" lang="en">English</option>
        <option value="fr" lang="fr">Français</option>
      </select>
    </label>
  `,
  styles: `
    label {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }

    select {
      font: inherit;
      color: inherit;
      background-color: var(--mat-sys-surface);
    }
  `,
})
export class LanguageSelect {
  protected readonly language = inject(AppLanguage);
}
