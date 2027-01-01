import { JsonPipe, NgTemplateOutlet } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import {
  afterRenderEffect,
  Component,
  computed,
  DOCUMENT,
  effect,
  type ElementRef,
  inject,
  linkedSignal,
  type OnDestroy,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { map } from 'rxjs';
import { dateLocale } from '../../utils/day-text.rule';
import { AppUpdate } from '../app-shell/app-update';
import { CatalogDownload, isStorageFull } from './catalog-download';
import { downloadProgress, failureReason, releaseSizes } from './catalog-download-text';
import { CatalogPreviewService, folderFiles } from './catalog-preview-service';
import { CatalogProgress, type ProgressView } from './catalog-progress';
import { CatalogImportError } from './catalog-record';
import { AppLanguage } from '../../localization/app-language';
import type { MessageKey } from '../../localization/messages.en';
import { catalogText } from './catalog-language';
import {
  reviewDomains,
  reviewRevisions,
  unboundReviewScopes,
} from './catalog-yield-spacing-review';

/** Wide enough for what is on this device beside the current action. */
const twoColumnsQuery = '(min-width: 1100px)';

/** What the first card of the page is about. */
type Card =
  'unreadable' | 'none' | 'first' | 'new' | 'photos' | 'running' | 'stopped' | 'failed' | 'done';

/** The plant catalog: downloading it, what is on this device, its content and the file import. */
@Component({
  imports: [CatalogProgress, JsonPipe, MatButton, MatIcon, NgTemplateOutlet],
  selector: 'hortinis-catalog-preview',
  templateUrl: './catalog-preview.html',
  styleUrl: './catalog-preview.scss',
})
export class CatalogPreview implements OnDestroy {
  protected readonly language = inject(AppLanguage);
  private readonly service = inject(CatalogPreviewService);
  protected readonly download = inject(CatalogDownload);
  protected readonly update = inject(AppUpdate);
  private readonly document = inject(DOCUMENT);
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  protected readonly twoColumns = toSignal(
    this.breakpoints.observe(twoColumnsQuery).pipe(map(({ matches }) => matches)),
    { initialValue: this.breakpoints.isMatched(twoColumnsQuery) },
  );

  protected readonly active = computed(() => this.download.installed()?.active);
  private readonly activeId = computed(() => this.active()?.id);
  protected readonly failure = computed(() => {
    const state = this.download.state();
    return state.step === 'failed' ? state : undefined;
  });
  protected readonly card = computed<Card | null>(() => {
    const offer = this.download.offer();
    if (this.download.running()) {
      return 'running';
    }
    if (this.download.unreadable()) {
      return 'unreadable';
    }
    const failure = this.failure()?.failure;
    if (failure) {
      return failure === 'photos' || failure === 'photos-space' ? 'photos' : 'failed';
    }
    if (this.download.step() === 'stopped' && offer && offer !== 'photos') {
      return 'stopped';
    }
    if (offer) {
      return offer;
    }
    if (this.download.step() === 'done') {
      return 'done';
    }
    return this.download.installed() && !this.active() ? 'none' : null;
  });
  /** Whether the button of the card had focus just before the card changed. */
  private cardHadFocus = false;
  protected readonly sizes = computed(() => {
    const release = this.download.release();
    return release && releaseSizes(this.language, release);
  });
  protected readonly stays = computed(() =>
    this.language.text(this.active() ? 'catalogStays' : 'catalogStaysNone'),
  );
  protected readonly restarts = computed(
    () => this.failure()?.failure === 'version' && this.update.ready(),
  );
  protected readonly failedReason = computed(() => {
    const failure = this.failure();
    return failure && failureReason(this.language, failure, this.update.ready());
  });
  /** The plant data and the photos of a running download. */
  protected readonly parts = computed<{ icon: string; ready: boolean; progress: ProgressView }[]>(
    () => {
      const progress = downloadProgress(this.language, this.download.state());
      if (!progress) {
        return [];
      }
      const photos = this.download.step() === 'photos';
      const part = (label: 'catalogData' | 'catalogPhotos', text: MessageKey) => ({
        label: this.language.text(label),
        text: this.language.text(text),
        value: 0,
      });
      return [
        {
          icon: 'hortinis:book',
          ready: photos,
          progress: photos ? part('catalogData', 'catalogDataReady') : progress,
        },
        {
          icon: 'hortinis:photo',
          ready: false,
          progress: photos ? progress : part('catalogPhotos', 'catalogPending'),
        },
      ];
    },
  );
  protected readonly installedOn = computed(() => {
    const date = this.active()?.installedAt;
    return (
      date &&
      new Intl.DateTimeFormat(dateLocale(this.language.language()), {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(date)
    );
  });

  private readonly controller = signal<AbortController | undefined>(undefined);
  protected readonly cancellable = computed(() => this.controller() !== undefined);
  /** A file import, an image install or a restore runs. */
  protected readonly busy = signal(false);
  /** Nothing else may change the catalog while it is downloaded. */
  protected readonly locked = computed(() => this.busy() || this.download.running());
  protected readonly message = signal<MessageKey | undefined>(undefined);
  protected readonly fileFailure = signal<MessageKey | CatalogImportError | undefined>(undefined);
  /** Another catalog starts without a selection. */
  protected readonly selectedId = this.forCatalog();
  protected readonly categoryId = this.forCatalog();
  protected readonly reviewScopeId = this.forCatalog();
  protected readonly reviewDomain = this.forCatalog();
  protected readonly photoUrls = signal(new Map<string, string>());
  protected readonly browsing = signal(false);
  protected readonly catalog = resource({
    params: () => (this.browsing() ? this.activeId() : undefined),
    loader: () => this.service.browse(),
  });
  protected readonly snapshot = computed(() =>
    this.catalog.hasValue() ? this.catalog.value() : undefined,
  );
  protected readonly subjects = computed(() => {
    const language = this.language.language();
    const collator = new Intl.Collator(language);
    return this.snapshot()
      ?.subjects.map((subject) => ({ ...subject, label: subject.labels[language] }))
      .sort((a, b) => collator.compare(a.label.text, b.label.text) || a.id.localeCompare(b.id));
  });
  protected readonly selected = computed(() =>
    this.subjects()?.find(({ id }) => id === this.selectedId()),
  );
  protected readonly yieldSpacingReview = computed(
    () => this.snapshot()?.active.yieldSpacingReview,
  );
  protected readonly reviewScopes = computed(() => unboundReviewScopes(this.yieldSpacingReview()));
  protected readonly reviewDomains = computed(() => reviewDomains(this.yieldSpacingReview()));
  protected readonly reviewRevisions = computed(() =>
    reviewRevisions(
      this.yieldSpacingReview(),
      this.selectedId(),
      this.reviewScopeId(),
      this.reviewDomain(),
      this.language.language(),
    ),
  );
  protected readonly reviewSummary = computed(() => {
    const reviews = this.yieldSpacingReview()?.reviews ?? [];
    const recommendations = reviews
      .flatMap(({ claims }) => claims)
      .filter(({ recommendation }) => recommendation === 'select').length;
    const approved = reviews.reduce(
      (count, { approval }) => count + (approval?.approvedClaimIds.length ?? 0),
      0,
    );
    return this.language.text('catalogReviewSummary', {
      revisions: this.language.number(reviews.length),
      plants: this.language.number(new Set(reviews.map(({ id }) => id)).size),
      recommendations: this.language.number(recommendations),
      approved: this.language.number(approved),
      pending: this.language.number(recommendations - approved),
    });
  });
  protected readonly discovery = computed(() => this.snapshot()?.active.discovery);
  protected readonly browseOptions = computed(() => {
    const categoryId = this.categoryId();
    if (!categoryId) {
      return this.subjects();
    }
    const memberIds = new Set(
      this.discovery()
        ?.memberships.filter((membership) => membership.categoryId === categoryId)
        .map(({ subject }) => subject.id),
    );
    return this.subjects()?.filter(({ id }) => memberIds.has(id));
  });
  protected readonly memberships = computed(() => {
    const discovery = this.discovery();
    const ids = new Set(
      discovery?.memberships
        .filter(({ subject }) => subject.id === this.selectedId())
        .map(({ categoryId }) => categoryId),
    );
    return discovery?.categories.filter(({ id }) => ids.has(id)) ?? [];
  });
  protected readonly photos = computed(
    () =>
      this.discovery()?.photoPlacements.filter(({ subject }) => subject.id === this.selectedId()) ??
      [],
  );
  protected readonly subjectLabels = computed(
    () => new Map(this.subjects()?.map(({ id, label }) => [id, label])),
  );
  private readonly detailSelection = computed(() => {
    const snapshotId = this.snapshot()?.active.id;
    const subjectId = this.selectedId();
    return snapshotId && subjectId ? { snapshotId, subjectId } : undefined;
  });
  protected readonly details = resource({
    params: this.detailSelection,
    loader: ({ params }) => this.service.subject(params.snapshotId, params.subjectId),
  });

  private readonly images = resource({
    params: () => (this.active()?.photos === 'installed' ? this.detailSelection() : undefined),
    loader: ({ params }) => this.service.subjectImages(params.snapshotId, params.subjectId),
  });
  protected readonly imageReadError = computed(() => this.images.error());
  private readonly renderImages = effect((onCleanup) => {
    const images = this.images.hasValue() ? this.images.value() : [];
    const urls = new Map(images.map(({ sha256, blob }) => [sha256, URL.createObjectURL(blob)]));
    this.photoUrls.set(urls);
    onCleanup(() => {
      for (const url of urls.values()) {
        URL.revokeObjectURL(url);
      }
    });
  });

  protected readonly localizedDetails = computed(() => {
    const detail = this.details.value();
    const language = this.language.language();
    return (
      detail &&
      detail.claims.map((claim) => ({
        ...claim,
        displayValue: catalogText(claim.value, language),
        displayContext: catalogText(claim.context, language),
        displayNotes: catalogText(claim.review.notes, language),
      }))
    );
  });

  protected readonly summary = computed(() => {
    const snapshot = this.snapshot();
    if (!snapshot) {
      return '';
    }
    const count = snapshot.subjects.length;
    return this.language.text(
      this.language.plural(count, 'catalogSummaryOne', 'catalogSummaryOther'),
      {
        version: snapshot.active.catalogVersion,
        schema: snapshot.active.schemaVersion,
        count: this.language.number(count),
      },
    );
  });

  constructor() {
    void this.download.check();
    // The button just used goes with its card. Focus left on it moves to the page heading. This
    // effect runs before the page is rendered again, while the button is still there.
    effect(() => {
      this.card();
      this.cardHadFocus = !!this.document.activeElement?.closest('.main-action');
    });
    afterRenderEffect(() => {
      this.card();
      const active = this.document.activeElement;
      if (this.cardHadFocus && (!active || active === this.document.body)) {
        this.heading().nativeElement.focus({ preventScroll: true });
      }
    });
  }

  private forCatalog() {
    return linkedSignal({ source: () => this.activeId(), computation: () => '' });
  }

  protected catalogText(value: unknown): unknown {
    return catalogText(value, this.language.language());
  }

  protected subjectKind(kind: string): string {
    switch (kind) {
      case 'generic':
        return this.language.text('subjectGeneric');
      case 'growing-type':
        return this.language.text('subjectGrowingType');
      case 'cultivar':
        return this.language.text('subjectCultivar');
      case 'cultivar-group':
        return this.language.text('subjectCultivarGroup');
      default:
        return kind;
    }
  }

  protected reviewDomainLabel(domain: string | undefined): string {
    const keys: Record<string, MessageKey> = {
      harvest: 'catalogReviewDomainHarvest',
      planting: 'catalogReviewDomainPlanting',
      temperature: 'catalogReviewDomainTemperature',
      care: 'catalogReviewDomainCare',
      water: 'catalogReviewDomainWater',
      nutrition: 'catalogReviewDomainNutrition',
      environment: 'catalogReviewDomainEnvironment',
      identity: 'catalogReviewDomainIdentity',
    };
    const key = domain && Object.hasOwn(keys, domain) ? keys[domain] : undefined;
    return key ? this.language.text(key) : (domain ?? '');
  }

  protected failureText(error: MessageKey | CatalogImportError): string {
    return error instanceof CatalogImportError
      ? this.language.text(error.key, error.parameters)
      : this.language.text(error);
  }

  protected stop(): void {
    if (!this.download.justStarted()) {
      this.download.stop();
    }
  }

  ngOnDestroy(): void {
    this.controller()?.abort();
    // The page told how the download ended, so the notice strip does not repeat it.
    if (this.download.resultInStrip()) {
      this.download.markSeen();
    }
  }

  protected selectCategory(id: string): void {
    this.categoryId.set(id);
    this.selectSubject('');
  }

  protected selectSubject(id: string): void {
    this.selectedId.set(id);
    this.reviewScopeId.set('');
  }

  protected selectReviewScope(id: string): void {
    this.reviewScopeId.set(id);
    if (id) {
      this.selectedId.set('');
    }
  }

  protected async import(input: HTMLInputElement): Promise<void> {
    await this.readSelection(input, async (files, signal) => {
      await this.service.import(files, signal);
      this.download.clearResult();
      this.message.set('catalogImported');
    });
  }

  protected async installImages(input: HTMLInputElement): Promise<void> {
    const snapshotId = this.activeId();
    if (snapshotId) {
      await this.readSelection(input, async (files, signal) => {
        await this.service.installImages(snapshotId, folderFiles(files), signal);
        if (this.images.error()) {
          this.images.reload();
        }
        this.download.clearResult();
        this.message.set('catalogImagesInstalled');
      });
    }
  }

  protected cancel(): void {
    this.controller()?.abort();
  }

  protected async rollback(): Promise<void> {
    if (!this.locked()) {
      await this.run(async () => {
        await this.service.rollback();
        this.download.clearResult();
        this.message.set('catalogRestored');
      });
    }
  }

  private async readSelection(
    input: HTMLInputElement,
    action: (files: File[], signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || this.locked()) {
      return;
    }
    const controller = new AbortController();
    this.controller.set(controller);
    try {
      await this.run(() => action(files, controller.signal));
    } finally {
      this.controller.set(undefined);
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.fileFailure.set(undefined);
    this.message.set(undefined);
    try {
      await action();
    } catch (error) {
      const name = (error as { name?: string } | undefined)?.name;
      if (name === 'AbortError') {
        this.message.set('catalogCancelled');
      } else if (error instanceof CatalogImportError) {
        this.fileFailure.set(error);
      } else if (isStorageFull(error)) {
        this.fileFailure.set('catalogQuota');
      } else {
        this.fileFailure.set('catalogOperationFailed');
      }
    } finally {
      this.busy.set(false);
    }
  }
}
