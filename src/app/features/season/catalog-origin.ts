import { Component, computed, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { displayName } from '../planting/crop-search.rule';
import { type PlanningOrigin } from '../season-draft';
import { type CatalogText } from '../suggestion';
import { joinedText, type Shown } from '../suggestion/catalog-text';

/**
 * Where a catalog spacing, yield or planning value comes from: its scope and subject, source,
 * review and release.
 */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-catalog-origin',
  styleUrl: './catalog-origin.scss',
  templateUrl: './catalog-origin.html',
})
export class CatalogOrigin {
  protected readonly language = inject(AppLanguage);

  readonly item = input.required<Omit<PlanningOrigin, 'id'>>();
  /**
   * The comparison table shows the scope and the source in their own columns; `line` puts the
   * scope, and the places the source describes, on the line of the source.
   */
  readonly part = input<'all' | 'scope' | 'source' | 'line'>('all');
  readonly regions = input<readonly CatalogText[]>([]);

  protected readonly scope = computed(() => {
    const { scope } = this.item();
    return this.language.text(
      scope === 'variety' ? 'scopeVariety' : scope === 'crop' ? 'scopeCrop' : 'scopeBroaderCrop',
    );
  });

  protected readonly subject = computed<Shown>(() => {
    const { subjectNames, subjectId } = this.item();
    return displayName(subjectNames, this.language.language()) ?? { text: subjectId };
  });

  protected readonly places = computed(() =>
    this.regions().length ? joinedText(this.regions(), this.language, ', ') : undefined,
  );
}
