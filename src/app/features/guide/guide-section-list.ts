import { Component, inject, input, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type GuideSectionId } from '../guide';

/** A section to jump to, with its number of items. */
export interface SectionOption {
  id: GuideSectionId;
  icon: string;
  name: string;
  count: number;
}

/** The guide's sections as buttons, the current one marked. */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-guide-section-list',
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    button {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      min-height: 52px;
      padding: 4px 16px;
      border: 0;
      border-radius: 26px;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: 400 1rem/1.375rem system-ui;
      text-align: start;
      cursor: pointer;

      &:hover {
        background: color-mix(in srgb, var(--mat-sys-on-surface) 8%, transparent);
      }

      &[aria-current] {
        background: var(--hortinis-selection);
        color: var(--mat-sys-on-primary-container);
        font-weight: 600;
      }

      @media (min-width: 760px) {
        gap: 8px;
        min-height: 44px;
        padding: 4px 14px;
        font-size: 0.875rem;
        line-height: 1.25rem;
      }
    }

    mat-icon {
      flex: none;
    }

    .name {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .count {
      font-size: 0.875rem;
    }
  `,
  template: `
    <ul>
      @for (section of sections(); track section.id) {
        <li>
          <button
            type="button"
            [attr.aria-current]="section.id === current() ? 'true' : null"
            (click)="choose.emit(section.id)"
          >
            <mat-icon [svgIcon]="section.icon" />
            <span class="name">{{ section.name }}</span>
            &ngsp;
            <span class="count">{{ language.number(section.count) }}</span>
          </button>
        </li>
      }
    </ul>
  `,
})
export class GuideSectionList {
  protected readonly language = inject(AppLanguage);

  readonly sections = input.required<readonly SectionOption[]>();
  readonly current = input.required<GuideSectionId>();
  readonly choose = output<GuideSectionId>();
}
