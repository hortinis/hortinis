import { Component, inject, input, output } from '@angular/core';
import { MatButton, type MatButtonAppearance, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { CatalogProgress, type ProgressView } from '../catalog-preview/catalog-progress';

/** What the strip shows for a notice. */
export interface NoticeContent {
  readonly icon: string;
  readonly title: string;
  readonly text: string;
  /** Whether the narrowest phones leave the text out, keeping the title and the action. */
  readonly textOptional?: boolean;
  readonly action?: string;
  /** `filled` by default. */
  readonly actionLook?: MatButtonAppearance;
  readonly error?: boolean;
  /** A running download, which has no close button. */
  readonly progress?: ProgressView;
}

/** One notice in a row above the page: text, action and close. One line on a larger screen. */
@Component({
  host: {
    role: 'region',
    '[attr.aria-label]': "language.text('notice')",
    '[class.text-optional]': 'content().textOptional',
  },
  imports: [CatalogProgress, MatButton, MatIcon, MatIconButton],
  selector: 'hortinis-notice-strip',
  styleUrl: './notice-strip.scss',
  template: `
    <mat-icon class="icon" [class.icon--error]="content().error" [svgIcon]="content().icon" />
    <div class="text">
      <strong>{{ content().title }}</strong>&ngsp;
      <span>{{ content().text }}</span>
      @if (content().progress; as progress) {
        <hortinis-catalog-progress [progress]="progress" />
      }
    </div>
    @if (content().action; as label) {
      <button
        class="action"
        type="button"
        [matButton]="content().actionLook ?? 'filled'"
        (click)="action.emit()"
      >
        {{ label }}
      </button>
    }
    @if (!content().progress) {
      <button
        matIconButton
        type="button"
        [attr.aria-label]="language.text('closeNotice', { title: content().title })"
        (click)="closed.emit()"
      >
        <mat-icon svgIcon="hortinis:close" />
      </button>
    }
  `,
})
export class NoticeStrip {
  protected readonly language = inject(AppLanguage);
  readonly content = input.required<NoticeContent>();
  readonly action = output();
  readonly closed = output();
}
