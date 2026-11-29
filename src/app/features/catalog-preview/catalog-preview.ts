import { JsonPipe, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  type OnDestroy,
  computed,
  effect,
  inject,
  resource,
  signal,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { CatalogPreviewService } from './catalog-preview-service';
import { CatalogImportError } from './catalog-record';
import { AppLanguage } from '../../localization/app-language';
import type { MessageKey } from '../../localization/messages.en';
import { catalogText } from './catalog-language';
import {
  reviewDomains,
  reviewRevisions,
  unboundReviewScopes,
} from './catalog-yield-spacing-review';

@Component({
  imports: [JsonPipe, MatButton, NgTemplateOutlet],
  selector: 'hortinis-catalog-preview',
  templateUrl: './catalog-preview.html',
  styleUrl: './catalog-preview.scss',
})
export class CatalogPreview implements OnDestroy {
  protected readonly language = inject(AppLanguage);
  private readonly service = inject(CatalogPreviewService);
  private readonly controller = signal<AbortController | undefined>(undefined);
  protected readonly cancellable = computed(() => this.controller() !== undefined);
  protected readonly busy = signal(false);
  protected readonly message = signal<MessageKey | undefined>(undefined);
  protected readonly failure = signal<MessageKey | CatalogImportError | undefined>(undefined);
  protected readonly selectedId = signal('');
  protected readonly categoryId = signal('');
  protected readonly reviewScopeId = signal('');
  protected readonly reviewDomain = signal('');
  protected readonly photoUrls = signal(new Map<string, string>());
  protected readonly catalog = resource({ loader: () => this.service.browse() });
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
    params: () => (this.snapshot()?.active.imagesInstalled ? this.detailSelection() : undefined),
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

  ngOnDestroy(): void {
    this.controller()?.abort();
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
      this.selectCategory('');
      this.reviewDomain.set('');
      this.message.set('catalogImported');
    });
  }

  protected async installImages(input: HTMLInputElement): Promise<void> {
    const snapshotId = this.snapshot()?.active.id;
    if (snapshotId) {
      await this.readSelection(input, async (files, signal) => {
        await this.service.installImages(snapshotId, files, signal);
        this.images.reload();
        this.message.set('catalogImagesInstalled');
      });
    }
  }

  protected cancel(): void {
    this.controller()?.abort();
  }

  protected async rollback(): Promise<void> {
    if (!this.busy()) {
      await this.run(async () => {
        await this.service.rollback();
        this.selectCategory('');
        this.reviewDomain.set('');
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
    if (!files.length || this.busy()) {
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
    this.failure.set(undefined);
    this.message.set(undefined);
    try {
      await action();
    } catch (error) {
      const name = (error as { name?: string } | undefined)?.name;
      if (name === 'AbortError') {
        this.message.set('catalogCancelled');
      } else if (error instanceof CatalogImportError) {
        this.failure.set(error);
      } else if (
        name === 'QuotaExceededError' ||
        (error as { inner?: { name?: string } } | undefined)?.inner?.name === 'QuotaExceededError'
      ) {
        this.failure.set('catalogQuota');
      } else {
        this.failure.set('catalogOperationFailed');
      }
    } finally {
      this.busy.set(false);
      this.catalog.reload();
    }
  }
}
