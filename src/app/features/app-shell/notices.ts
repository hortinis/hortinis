import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  computed,
  DOCUMENT,
  inject,
  linkedSignal,
  Service,
  type Signal,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { filter, fromEvent, merge } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { Device } from '../../utils/device';
import { AppUpdate } from './app-update';
import { Install } from './install';

export type Notice = 'version' | 'install';

/** What the strip shows for a notice. */
export interface NoticeContent {
  readonly icon: string;
  readonly title: MessageKey;
  readonly text: MessageKey;
  readonly action: MessageKey;
}

/**
 * The one notice shown above the page: a new version first, then installing. It appears on
 * opening, on coming back or on a page change, until the gardener touches the screen or a key,
 * so that the page never moves under a finger. Closing it leaves no notice until the next opening.
 */
@Service()
export class Notices {
  private readonly document = inject(DOCUMENT);
  private readonly language = inject(AppLanguage);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly device = inject(Device);
  private readonly update = inject(AppUpdate);
  private readonly install = inject(Install);

  private readonly navigation = inject(Router).lastSuccessfulNavigation;
  /** The first and third parts of the page's path: `plan` and `season`. */
  private readonly page = computed(() => {
    const segments = this.navigation()?.finalUrl?.root.children['primary']?.segments;
    return { name: segments?.[0]?.path, child: segments?.[2]?.path };
  });

  /** Set by the Plan page: whether the plan is being edited. */
  readonly planEditing = signal<Signal<boolean> | null>(null);
  /** The season draft and plan editing are left alone. */
  private readonly quiet = computed(() => {
    const { name, child } = this.page();
    return (name === 'plan' && child === 'season') || !!this.planEditing()?.();
  });
  /** On a computer Tasks always has a task form open, and a restart would drop what it holds. */
  private readonly restartHere = computed(
    () => this.update.ready() && !(this.device.wide() && this.page().name === 'tasks'),
  );

  /** The notices that apply on this page, in display order. */
  private readonly applicable = computed<Notice[]>(() =>
    this.install.beforeFirstGarden()
      ? []
      : [
          ...(this.restartHere() ? (['version'] as const) : []),
          ...(this.install.hint() ? (['install'] as const) : []),
        ],
  );

  /** Counts the returns to the app. */
  private readonly returns = signal(0);
  /** Whether a notice may still appear: nothing was touched since the last opening or page. */
  private readonly untouched = linkedSignal({
    source: () => [this.navigation(), this.returns()],
    computation: () => true,
  });
  private readonly offered = signal<Notice | null>(null);
  private readonly closed = signal(false);
  private readonly announced = new Set<Notice>();

  readonly notice = computed(() => {
    const offered = this.offered();
    return offered && !this.closed() && !this.quiet() && this.applicable().includes(offered)
      ? offered
      : null;
  });
  readonly content = computed<NoticeContent | null>(() => {
    switch (this.notice()) {
      case 'version':
        return {
          icon: 'hortinis:version',
          title: 'newVersionReady',
          text: 'restartToUse',
          action: 'restart',
        };
      case 'install':
        return {
          icon: 'hortinis:install',
          title: 'installHortinis',
          text: this.device.wide() ? 'installTextDesktop' : 'installTextPhone',
          action: this.install.asksBrowser() ? 'installAction' : 'showHow',
        };
      default:
        return null;
    }
  });

  /** Restart beside the version line, once the strip is closed. */
  readonly restartInMenu = computed(() => this.closed() && this.restartHere() && !this.quiet());

  constructor() {
    void this.update.check();
    fromEvent(this.document, 'visibilitychange')
      .pipe(
        filter(() => this.document.visibilityState === 'visible'),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.returns.update((count) => count + 1);
        void this.update.check();
      });
    merge(
      fromEvent(this.document, 'pointerdown', { capture: true }),
      fromEvent(this.document, 'keydown', { capture: true }),
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.untouched.set(false));
  }

  /**
   * Shows the first notice that applies, if one may appear now. The layout calls it after each
   * render that changes what it reads. A dialog, a menu or an Undo message holds it back until
   * the next return or page change.
   */
  offer(drawerOpen: boolean): void {
    this.navigation();
    this.returns();
    const next = this.applicable()[0] ?? null;
    if (
      this.untouched() &&
      !drawerOpen &&
      !this.document.querySelector('.cdk-overlay-pane, .mat-drawer-backdrop.mat-drawer-shown')
    ) {
      this.offered.set(next);
    }
    const notice = this.notice();
    const content = this.content();
    if (notice && content && !this.announced.has(notice)) {
      this.announced.add(notice);
      const text = untracked(
        () => `${this.language.text(content.title)}. ${this.language.text(content.text)}`,
      );
      void this.announcer.announce(text, 'polite');
    }
  }

  /** Runs the notice's action; resolves once the browser's question or the steps are closed. */
  async act(): Promise<void> {
    if (this.notice() === 'version') {
      this.update.restart();
      return;
    }
    const asked = this.install.asksBrowser();
    await this.install.open();
    // The browser's question can be asked only once, so its button is of no more use.
    if (asked) {
      this.closed.set(true);
    }
  }

  close(): void {
    if (this.notice() === 'install') {
      this.install.closeHint();
    }
    this.closed.set(true);
  }
}
