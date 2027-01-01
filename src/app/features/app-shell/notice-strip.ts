import { Component, inject, input, output } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type NoticeContent } from './notices';

/** One notice in a row above the page: text, action and close. One line on a larger screen. */
@Component({
  host: { role: 'region', '[attr.aria-label]': "language.text('notice')" },
  imports: [MatButton, MatIcon, MatIconButton],
  selector: 'hortinis-notice-strip',
  styleUrl: './notice-strip.scss',
  template: `
    <mat-icon class="icon" [svgIcon]="content().icon" />
    <p class="text">
      <strong>{{ language.text(content().title) }}</strong>&ngsp;
      <span>{{ language.text(content().text) }}</span>
    </p>
    <button matButton="filled" class="action" type="button" (click)="action.emit()">
      {{ language.text(content().action) }}
    </button>
    <button
      matIconButton
      type="button"
      [attr.aria-label]="language.text('closeNotice', { title: language.text(content().title) })"
      (click)="closed.emit()"
    >
      <mat-icon svgIcon="hortinis:close" />
    </button>
  `,
})
export class NoticeStrip {
  protected readonly language = inject(AppLanguage);
  readonly content = input.required<NoticeContent>();
  readonly action = output();
  readonly closed = output();
}
