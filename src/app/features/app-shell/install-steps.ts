import { Component, computed, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type InstallVariant } from './install-variant.rule';

const iosSteps: MessageKey[] = ['iosStepShare', 'iosStepAdd', 'iosStepOpen'];
const steps: Record<InstallVariant, MessageKey[]> = {
  'chromium-phone': ['browserStepMenu', 'browserStepInstall', 'installStepConfirm'],
  'chromium-desktop': ['browserStepMenu', 'desktopStepInstall', 'desktopStepConfirm'],
  'firefox-android': ['firefoxStepMenu', 'firefoxStepAdd', 'installStepConfirm'],
  'ios-safari': iosSteps,
  'ios-other': iosSteps,
  none: [],
};

/** The numbered steps to install Hortinis by hand, with the browser's icons in the text. */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-install-steps',
  template: `
    <ol>
      @for (step of steps(); track $index) {
        <li>
          <span class="number" aria-hidden="true">{{ $index + 1 }}</span>
          <p>
            @for (part of step; track $index) {
              @if (part.icon) {
                <span class="icon">
                  <mat-icon [svgIcon]="part.icon" />
                  @if (part.icon === 'hortinis:dots') {
                    <span class="cdk-visually-hidden">{{ language.text('moreButton') }}</span>
                  }
                  <span [textContent]="part.text"></span>
                </span>
              } @else {
                <span [textContent]="part.text"></span>
              }
            }
          </p>
        </li>
      }
    </ol>
  `,
  styles: `
    ol {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 12px 0;
      padding: 0;
      list-style: none;
    }

    li {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      text-align: left;
    }

    .number {
      display: grid;
      flex: none;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 14px;
      background: var(--hortinis-selection);
      color: var(--mat-sys-on-primary-container);
      font-weight: 700;
    }

    p {
      min-width: 0;
      margin: 0;
      padding-top: 4px;
      color: var(--mat-sys-on-surface);
      font-size: 0.875rem;
      line-height: 1.25rem;
    }

    .icon {
      white-space: nowrap;
    }

    mat-icon {
      width: 20px;
      height: 20px;
      margin: 0 2px;
      vertical-align: -5px;
    }
  `,
})
export class InstallSteps {
  protected readonly language = inject(AppLanguage);
  readonly variant = input.required<InstallVariant>();

  /**
   * Each step as its text and icons: `{share}` in a message stands for the share icon. An icon
   * keeps the full stop or comma after it, so that neither starts a line.
   */
  protected readonly steps = computed(() =>
    steps[this.variant()].map((key) =>
      this.language
        .text(key)
        .split(/(\{\w+\}[.,]?)/)
        .map((part) => {
          const [, icon, end] = /^\{(\w+)\}(.?)$/.exec(part) ?? [];
          return icon ? { icon: `hortinis:${icon}`, text: end } : { text: part };
        }),
    ),
  );
}
