import { Component, inject, input, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';

/** The "Growing guide" row of a form or a crop project. It names the crop and variety it opens. */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-guide-link',
  styles: `
    :host {
      display: block;
    }

    button {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 48px;
      padding: 6px 8px 6px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--hortinis-card);
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: start;
      cursor: pointer;

      &:hover {
        background: color-mix(in srgb, var(--mat-sys-on-surface) 8%, var(--hortinis-card));
      }
    }

    mat-icon {
      flex: none;
      color: var(--mat-sys-primary);

      &:last-child {
        width: 20px;
        height: 20px;
        color: var(--mat-sys-on-surface-variant);
      }
    }

    .text {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .title {
      display: block;
      color: var(--mat-sys-primary);
      font: 600 0.9375rem/1.25rem system-ui;
    }

    .name {
      display: block;
      color: var(--mat-sys-on-surface-variant);
      font: 400 0.8125rem/1.125rem system-ui;
    }
  `,
  template: `
    <button type="button" aria-haspopup="dialog" (click)="openGuide.emit()">
      <mat-icon svgIcon="hortinis:guide" />
      <span class="text">
        <span class="title">{{ language.text('growingGuide') }}</span>
        &ngsp;
        <span class="name">{{ name() }}</span>
      </span>
      <mat-icon svgIcon="hortinis:chevron-right" />
    </button>
  `,
})
export class GuideLink {
  protected readonly language = inject(AppLanguage);

  readonly name = input.required<string>();
  readonly openGuide = output();
}
