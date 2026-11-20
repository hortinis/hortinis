import { JsonPipe, NgTemplateOutlet } from '@angular/common';
import { Component, OnDestroy, computed, inject, resource, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { CatalogPreviewService } from './catalog-preview-service';
import { CatalogImportError } from './catalog-record';
import { AppLanguage } from '../../localization/app-language';
import type { MessageKey } from '../../localization/messages.en';
import { catalogText } from './catalog-language';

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
  protected readonly importing = computed(() => this.controller() !== undefined);
  protected readonly busy = signal(false);
  protected readonly message = signal<MessageKey | undefined>(undefined);
  protected readonly failure = signal<MessageKey | CatalogImportError | undefined>(undefined);
  protected readonly selectedId = signal('');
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
  private readonly detailSelection = computed(() => {
    const snapshotId = this.snapshot()?.active.id;
    const subjectId = this.selectedId();
    return snapshotId && subjectId ? { snapshotId, subjectId } : undefined;
  });
  protected readonly details = resource({
    params: this.detailSelection,
    loader: ({ params }) => this.service.subject(params.snapshotId, params.subjectId),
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

  protected failureText(error: MessageKey | CatalogImportError): string {
    return error instanceof CatalogImportError
      ? this.language.text(error.key, error.parameters)
      : this.language.text(error);
  }

  ngOnDestroy(): void {
    this.controller()?.abort();
  }

  protected async import(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || this.busy()) {
      return;
    }

    const controller = new AbortController();
    this.controller.set(controller);
    await this.run(async () => {
      await this.service.import(files, controller.signal);
      this.message.set('catalogImported');
    });
    this.controller.set(undefined);
  }

  protected cancel(): void {
    this.controller()?.abort();
  }

  protected async rollback(): Promise<void> {
    if (!this.busy()) {
      await this.run(async () => {
        await this.service.rollback();
        this.message.set('catalogRestored');
      });
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.failure.set(undefined);
    this.message.set(undefined);
    try {
      await action();
      this.selectedId.set('');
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
