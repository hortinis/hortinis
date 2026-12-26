import { Component, computed, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type CatalogSpacing, type CatalogYield, type DefaultSpacing } from '../crop-project';
import { displayName } from '../planting/crop-search.rule';
import { type Shown } from '../suggestion/catalog-text';

/** Where a catalog spacing or yield comes from: its scope and subject, source, review and release. */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-catalog-origin',
  styleUrl: './catalog-origin.scss',
  templateUrl: './catalog-origin.html',
})
export class CatalogOrigin {
  protected readonly language = inject(AppLanguage);

  readonly item = input.required<CatalogYield | CatalogSpacing | DefaultSpacing>();
  /** The comparison table shows the scope and the source in their own columns. */
  readonly part = input<'all' | 'scope' | 'source'>('all');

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
}
