import { Component, computed, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { displayName } from '../planting/crop-search.rule';
import { type EvidenceItem, type EvidenceScope } from '../suggestion';

const scopeKeys: Record<EvidenceScope, MessageKey> = {
  variety: 'scopeVariety',
  crop: 'scopeCrop',
  'broader-crop': 'scopeBroaderCrop',
};

/**
 * One catalog `frost_sensitivity` fact as recorded: its scope and subject, its value, its
 * source, its review status and its release. `row` sits under a planting of the forecast
 * view, `table` in a desktop table cell, `why` in Why this task.
 */
@Component({
  imports: [MatIcon],
  selector: 'hortinis-frost-evidence',
  host: { '[class.variety]': 'variety()', '[class.why]': "layout() === 'why'" },
  styleUrl: './frost-evidence.scss',
  templateUrl: './frost-evidence.html',
})
export class FrostEvidence {
  protected readonly language = inject(AppLanguage);

  readonly item = input.required<EvidenceItem>();
  readonly layout = input<'row' | 'table' | 'why'>('row');

  protected readonly variety = computed(() => this.item().scope === 'variety');
  protected readonly scope = computed(() => this.language.text(scopeKeys[this.item().scope]));
  protected readonly subject = computed(
    (): { text: string; language?: string } =>
      displayName(this.item().subjectNames, this.language.language()) ?? {
        text: this.item().subjectId,
      },
  );
  protected readonly value = computed(() =>
    this.language.text(this.item().frostSensitivity === 'hardy' ? 'frostHardy' : 'frostSensitive'),
  );
}
