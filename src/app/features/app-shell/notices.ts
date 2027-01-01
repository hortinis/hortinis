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
import { Device } from '../../utils/device';
import { CatalogDownload, type DownloadFailure } from '../catalog-preview/catalog-download';
import {
  downloadProgress,
  failureReason,
  failureText,
  releaseSizes,
} from '../catalog-preview/catalog-download-text';
import { AppUpdate } from './app-update';
import { Install } from './install';
import { type NoticeContent } from './notice-strip';

export type Notice = 'version' | 'catalog' | 'install';

const catalogPage = '/catalog-preview';

/**
 * The one notice shown above the page: a catalog download that runs or has just ended, then a new
 * version, the catalog the server offers and installing. It appears on opening, on coming back or
 * on a page change, until the gardener touches the screen or a key, so that the page never moves
 * under a finger. Closing it leaves no notice until the next opening or download.
 */
@Service()
export class Notices {
  private readonly document = inject(DOCUMENT);
  private readonly language = inject(AppLanguage);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly device = inject(Device);
  private readonly update = inject(AppUpdate);
  private readonly install = inject(Install);
  private readonly catalog = inject(CatalogDownload);
  private readonly router = inject(Router);

  private readonly navigation = this.router.lastSuccessfulNavigation;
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
    () =>
      this.update.ready() &&
      !this.catalog.running() &&
      !(this.device.wide() && this.page().name === 'tasks'),
  );
  /** The Plant catalog page says the same itself. */
  private readonly onCatalogPage = computed(() => `/${this.page().name}` === catalogPage);

  /** A download that runs, or has ended and was not seen. It shows even after a notice was closed. */
  private readonly downloadToTell = computed(
    () => this.catalog.running() || this.catalog.resultInStrip(),
  );

  /** The notices that apply on this page, in display order. */
  private readonly applicable = computed<Notice[]>(() =>
    this.install.beforeFirstGarden()
      ? []
      : [
          ...(!this.onCatalogPage() && this.downloadToTell() ? (['catalog'] as const) : []),
          ...(this.restartHere() ? (['version'] as const) : []),
          ...(!this.onCatalogPage() && this.catalog.offeredInStrip() ? (['catalog'] as const) : []),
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
  /** The step of the download that was announced last. */
  private announcedStep: string | undefined;

  readonly notice = computed(() => {
    const offered = this.offered();
    const closed = this.closed() && !(offered === 'catalog' && this.downloadToTell());
    return offered && !closed && !this.quiet() && this.applicable().includes(offered)
      ? offered
      : null;
  });
  readonly content = computed<NoticeContent | null>(() => {
    switch (this.notice()) {
      case 'version':
        return {
          icon: 'hortinis:version',
          title: this.language.text('newVersionReady'),
          text: this.language.text('restartToUse'),
          textOptional: true,
          action: this.language.text('restart'),
        };
      case 'catalog':
        return this.catalogContent();
      case 'install':
        return {
          icon: 'hortinis:install',
          title: this.language.text('installHortinis'),
          text: this.language.text(this.device.wide() ? 'installTextDesktop' : 'installTextPhone'),
          textOptional: true,
          action: this.language.text(this.install.asksBrowser() ? 'installAction' : 'showHow'),
        };
      default:
        return null;
    }
  });

  /** Restart beside the version line, once the strip is closed. */
  readonly restartInMenu = computed(() => this.closed() && this.restartHere() && !this.quiet());

  constructor() {
    void this.update.check();
    void this.catalog.check();
    fromEvent(this.document, 'visibilitychange')
      .pipe(
        filter(() => this.document.visibilityState === 'visible'),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.returns.update((count) => count + 1);
        void this.update.check();
        void this.catalog.check();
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
    // A download takes the place of the version. At its end the version is offered again like any
    // notice, never under a finger.
    if (this.catalog.running() && this.offered() === 'version') {
      this.offered.set(null);
    }
    this.announceDownload();
    const notice = this.notice();
    const content = this.content();
    // A download is announced by its steps.
    const offers = notice !== 'catalog' || this.catalog.offeredInStrip();
    if (notice && content && offers && !this.announced.has(notice)) {
      this.announced.add(notice);
      void this.announcer.announce(`${content.title}. ${content.text}`, 'polite');
    }
  }

  /** Runs the notice's action; resolves once the browser's question or the steps are closed. */
  async act(): Promise<void> {
    const notice = this.notice();
    if (notice === 'version') {
      this.update.restart();
      return;
    }
    if (notice === 'catalog') {
      await this.actOnCatalog();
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
    } else if (this.notice() === 'catalog') {
      this.catalog.close();
    }
    this.closed.set(true);
  }

  /** The offer, the progress, or how the download ended. */
  private catalogContent(): NoticeContent | null {
    const text = this.language.text.bind(this.language);
    const state = this.catalog.state();
    const progress = downloadProgress(this.language, state);
    if (progress) {
      return {
        icon: 'hortinis:download',
        title: progress.label,
        text: progress.text,
        action: text('catalogDetails'),
        actionLook: 'text',
        progress,
      };
    }
    if (state.step === 'done') {
      return {
        icon: 'hortinis:check',
        title: text('catalogReady'),
        text: text('catalogReadyText'),
      };
    }
    if (state.step === 'failed') {
      const failure = failureText(state.failure, this.update.ready());
      const action = this.failureAction(state.failure);
      return {
        icon: 'hortinis:error',
        error: true,
        title: text(failure.title),
        text: text(
          failure.text ?? (this.catalog.installed()?.active ? 'catalogStays' : 'catalogStaysNone'),
        ),
        action: action && text(action),
        actionLook: 'outlined',
      };
    }
    const release = this.catalog.release();
    return (
      release && {
        icon: 'hortinis:book',
        title: text(this.catalog.offer() === 'new' ? 'newPlantCatalog' : 'plantCatalog'),
        text: text('catalogWithPhotos', { size: releaseSizes(this.language, release).total }),
        action: text('downloadCatalog'),
      }
    );
  }

  /** What the strip offers after a failed download; nothing where a restart would lose work. */
  private failureAction(failure: DownloadFailure) {
    switch (failure) {
      case 'photos':
      case 'photos-space':
        return 'downloadPhotos';
      case 'other':
        return 'catalogDetails';
      case 'version':
        if (this.update.ready()) {
          return this.restartHere() ? 'restart' : undefined;
        }
    }
    return 'tryAgain';
  }

  private async actOnCatalog(): Promise<void> {
    if (this.catalog.justStarted()) {
      return;
    }
    const state = this.catalog.state();
    const action = state.step === 'failed' ? this.failureAction(state.failure) : undefined;
    if (action === 'restart') {
      this.update.restart();
    } else if (this.catalog.running() || action === 'catalogDetails') {
      await this.router.navigateByUrl(catalogPage);
    } else {
      // Its progress shows in the strip, so this does not wait for the end.
      void this.catalog.download();
    }
  }

  /**
   * Says when a download starts, when the catalog can be used and how it ended, once each, on any
   * page but those left alone. Never the progress in between.
   */
  private announceDownload(): void {
    const step = this.catalog.step();
    if (this.quiet() || step === 'checking' || step === this.announcedStep) {
      return;
    }
    this.announcedStep = step;
    const text = this.language.text.bind(this.language);
    const state = untracked(this.catalog.state);
    if (state.step === 'data') {
      void this.announcer.announce(text('downloadingCatalog'), 'polite');
    } else if (state.step === 'photos') {
      void this.announcer.announce(text('catalogUsable'), 'polite');
    } else if (state.step === 'done') {
      void this.announcer.announce(
        `${text('catalogReady')}. ${text('catalogReadyText')}`,
        'polite',
      );
    } else if (state.step === 'failed') {
      const { title } = failureText(state.failure, this.update.ready());
      const reason = failureReason(this.language, state, this.update.ready());
      void this.announcer.announce(`${text(title)}. ${reason}`, 'assertive');
    }
  }
}
