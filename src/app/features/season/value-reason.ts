import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { CatalogOrigin } from './catalog-origin';
import { type Origin, type Reason, type ReasonAction } from './season-why-text';

const originKeys: Record<Exclude<Origin, 'info'>, MessageKey> = {
  catalog: 'originCatalog',
  frost: 'originFrost',
  garden: 'originGarden',
  rule: 'originRule',
};

const originIcons: Record<Origin, string> = {
  catalog: 'hortinis:book',
  frost: 'hortinis:snowflake',
  garden: 'hortinis:bed',
  rule: 'hortinis:rule',
  info: 'hortinis:info',
};

/**
 * What stands under a value of a season crop: why Hortinis filled it in, collapsed behind its
 * origins, why it left it empty, or "You entered". Dates come with a small calendar, which a
 * screen reader reads as one sentence.
 */
@Component({
  imports: [CatalogOrigin, MatButton, MatIcon],
  selector: 'hortinis-value-reason',
  styleUrl: './value-reason.scss',
  templateUrl: './value-reason.html',
})
export class ValueReason {
  protected readonly language = inject(AppLanguage);

  /** Missing for a value the gardener entered. */
  readonly reason = input<Reason>();
  /** The value explained, such as "Dates". */
  readonly name = input.required<string>();
  /** The ID of the line that describes the field above. */
  readonly lineId = input.required<string>();
  /** A run keeps the gardener's own value, which is worth saying once there was one. */
  readonly kept = input(false);
  readonly act = output<ReasonAction>();
  readonly chooseAnyway = output();

  /** What was left empty is explained at once. Another reason starts as its kind does. */
  protected readonly open = linkedSignal({
    source: () => this.reason()?.kind,
    computation: (kind) => kind === 'left',
  });
  protected readonly origins = computed(() =>
    (this.reason()?.origins ?? [])
      .map((origin) => this.language.text(originKeys[origin]))
      .join(', '),
  );
  /** Nothing to open: the one sentence says it all. */
  protected readonly plain = computed(() => {
    const reason = this.reason();
    return !!reason && !reason.lines.length && !reason.spaces;
  });
  protected readonly mine = computed(() => {
    const entered = this.language.text('youEntered');
    return this.kept() ? `${entered}. ${this.language.text('keptByFilling')}` : entered;
  });
  protected readonly lines = computed(() =>
    (this.reason()?.lines ?? []).map((line) => ({
      ...line,
      icon: originIcons[line.origin],
      from: line.origin === 'info' ? '' : this.language.text(originKeys[line.origin]),
    })),
  );
}
