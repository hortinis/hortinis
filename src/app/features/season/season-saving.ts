import { computed, effect, inject, linkedSignal, Service, signal, untracked } from '@angular/core';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type SeasonRow } from '../season-draft';
import { SeasonService } from './season-service';

/** A change on its way to the draft. */
interface Unsaved {
  gardenId: HortinisUuid;
  row: SeasonRow;
  /** Once written: the row the live read showed then, as text. The change shows until it moves on. */
  written?: string;
}

const textOf = (row: SeasonRow | undefined) => JSON.stringify(row) ?? '';

/**
 * The rows of a season draft as its page edits them: every change shows at once and is saved in
 * order, the latest one of a row. A change that cannot be saved stays on screen for Try again.
 * The page provides it, and sets the garden it shows.
 */
@Service({ autoProvided: false })
export class SeasonSaving {
  private readonly service = inject(SeasonService);

  readonly gardenId = signal<HortinisUuid | undefined>(undefined);
  readonly draft = this.service.draft(() => this.gardenId());
  private readonly stored = computed(() =>
    this.draft.hasValue() ? (this.draft.value()?.rows ?? []) : undefined,
  );
  private readonly unsaved = linkedSignal<HortinisUuid | undefined, ReadonlyMap<string, Unsaved>>({
    source: this.gardenId,
    computation: () => new Map(),
  });
  /** Rows removed here, hidden before the live read shows it. */
  private readonly removed = linkedSignal<HortinisUuid | undefined, ReadonlySet<string>>({
    source: this.gardenId,
    computation: () => new Set(),
  });
  /** Rows this page added, which the live read may not show yet. */
  private readonly added = new Set<string>();
  private running: Promise<void> | undefined;

  private readonly saveFailed = signal(false);
  /** A change is not saved: it stays until Try again or the next change saves it. */
  readonly failed = this.saveFailed.asReadonly();
  /** The rows in creation order, with the changes not saved yet; `undefined` while they load. */
  readonly rows = computed(() => {
    const stored = this.stored();
    if (!stored) {
      return undefined;
    }
    const rows = new Map<string, SeasonRow>();
    for (const row of stored) {
      if (!this.removed().has(row.id)) {
        rows.set(row.id, row);
      }
    }
    for (const { row } of this.unsaved().values()) {
      rows.set(row.id, row);
    }
    return [...rows.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  });

  constructor() {
    // Drops each written change once the live read shows it, or a later one of another tab.
    effect(() => {
      const stored = this.stored();
      const unsaved = this.unsaved();
      const settled = [...unsaved.values()].filter(({ row, written }) => {
        const shown = textOf(stored?.find(({ id }) => id === row.id));
        return written !== undefined && (shown === textOf(row) || shown !== written);
      });
      if (settled.length) {
        untracked(() => settled.forEach((item) => this.drop(item)));
      }
    });
  }

  /** Shows and saves a row, adding it when it is not in the draft. */
  save(row: SeasonRow): void {
    const gardenId = this.gardenId();
    if (gardenId) {
      this.put({ gardenId, row });
      void this.run();
    }
  }

  retry(): Promise<boolean> {
    return this.settled();
  }

  /** Waits for every change; `false` when one could not be saved. */
  async settled(): Promise<boolean> {
    await this.run();
    return !this.failed();
  }

  /** Removes a row, with any change of it not saved yet. `save` puts it back. */
  async remove(rowId: HortinisUuid): Promise<boolean> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return false;
    }
    await this.running;
    try {
      const result = await this.service.removeRow(gardenId, rowId);
      if (!result.ok) {
        return false;
      }
    } catch {
      return false;
    }
    this.added.delete(rowId);
    this.removed.update((removed) => new Set(removed).add(rowId));
    const item = this.unsaved().get(rowId);
    if (item) {
      this.drop(item);
    }
    this.saveFailed.set(this.waiting().length > 0);
    return true;
  }

  private waiting(): Unsaved[] {
    return [...this.unsaved().values()].filter(({ written }) => written === undefined);
  }

  private run(): Promise<void> {
    this.running ??= this.write().finally(() => (this.running = undefined));
    return this.running;
  }

  /** Writes the waiting changes one by one and stops at the first that fails. */
  private async write(): Promise<void> {
    for (let [item] = this.waiting(); item; [item] = this.waiting()) {
      const { gardenId, row } = item;
      const add =
        !this.added.has(row.id) &&
        (this.removed().has(row.id) || !this.stored()?.some(({ id }) => id === row.id));
      try {
        const result = add
          ? await this.service.addRow(gardenId, row)
          : await this.service.changeRow(gardenId, row);
        if (!result.ok) {
          if (result.failure === 'row-unavailable') {
            // Another tab removed or created it: it leaves this page too.
            this.added.delete(row.id);
            const latest = this.unsaved().get(row.id);
            if (latest) {
              this.drop(latest);
            }
            continue;
          }
          this.saveFailed.set(true);
          return;
        }
      } catch {
        this.saveFailed.set(true);
        return;
      }
      if (add) {
        this.added.add(row.id);
        this.removed.update((removed) => new Set([...removed].filter((id) => id !== row.id)));
      }
      // A newer change of the row waits for its own turn.
      if (this.unsaved().get(row.id) === item) {
        const written = textOf(this.stored()?.find(({ id }) => id === row.id));
        this.put({ ...item, written });
      }
    }
    this.saveFailed.set(false);
  }

  private put(item: Unsaved): void {
    this.unsaved.update((unsaved) => new Map(unsaved).set(item.row.id, item));
  }

  private drop(item: Unsaved): void {
    this.unsaved.update((unsaved) => new Map([...unsaved].filter(([, other]) => other !== item)));
  }
}
