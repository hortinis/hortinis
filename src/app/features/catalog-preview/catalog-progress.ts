import { Component, computed, input } from '@angular/core';

/** How far a part of the download is. */
export interface ProgressView {
  /** What is downloaded: "Plant data". */
  readonly label: string;
  /** The progress in words: "6 MB of 18 MB". */
  readonly text: string;
  /** From 0 to 1. */
  readonly value: number;
}

/** A bar that a screen reader reads in words, never as a percentage. */
@Component({
  host: {
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    '[attr.aria-label]': 'progress().label',
    '[attr.aria-valuenow]': 'percent()',
    '[attr.aria-valuetext]': 'progress().text',
  },
  selector: 'hortinis-catalog-progress',
  styles: `
    :host {
      display: block;
      height: 8px;
      border-radius: 4px;
      background: light-dark(#cdd5c4, #6a6154);
      overflow: hidden;
    }

    div {
      height: 100%;
      border-radius: 4px;
      background: var(--mat-sys-primary);
    }
  `,
  template: `<div [style.width.%]="percent()"></div>`,
})
export class CatalogProgress {
  readonly progress = input.required<ProgressView>();
  protected readonly percent = computed(() => Math.round(Math.min(1, this.progress().value) * 100));
}
