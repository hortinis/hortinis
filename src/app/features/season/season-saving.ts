import { computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type SeasonRow } from '../season-draft';
import { SeasonService } from './season-service';

/** A change on its way to the draft. */
interface Unsaved {
  gardenId: HortinisUuid;
  id: HortinisUuid;
  /** Missing for a row to take out of the draft. */
  row?: SeasonRow;
  /** Once written: the row the live read showed then, as text. The change shows until it moves on. */
  written?: string;
}

const textOf = (row: SeasonRow | undefined) => JSON.stringify(row) ?? '';

/**
 * The rows of a season draft as its page edits them: every change shows at once and is saved in
 * order, the latest one of a row. A change that cannot be saved stays on screen for Try again.
 * `gardenId` reads the garden the page shows. Create it in an injection context.
 */
export class SeasonSaving {
  private readonly service = inject(SeasonService);

  readonly draft: ReturnType<SeasonService['draft']>;
  private readonly stored = computed(() =>
    this.draft.hasValue() ? (this.draft.value()?.rows ?? []) : undefined,
  );
  private readonly unsaved = linkedSignal<HortinisUuid | undefined, ReadonlyMap<string, Unsaved>>({
    source: () => this.gardenId(),
    computation: () => new Map(),
  });
  /** Rows removed here, hidden before the live read shows it. */
  private readonly removed = linkedSignal<HortinisUuid | undefined, ReadonlySet<string>>({
    source: () => this.gardenId(),
    computation: () => new Set(),
  });
  /**
   * Rows known to be in the draft. The live read may not show one just added yet, and shows none
   * once the page is left.
   */
  private readonly known = new Set<string>();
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
    for (const { id, row } of this.unsaved().values()) {
      if (row) {
        rows.set(id, row);
      } else {
        rows.delete(id);
      }
    }
    return [...rows.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  });

  constructor(private readonly gardenId: () => HortinisUuid | undefined) {
    this.draft = this.service.draft(gardenId);
    // Drops each written change once the live read shows it, or a later one of another tab.
    effect(() => {
      const stored = this.stored();
      const unsaved = this.unsaved();
      const settled = [...unsaved.values()].filter(({ id, row, written }) => {
        const shown = textOf(stored?.find((other) => other.id === id));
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
      if (!this.removed().has(row.id) && this.stored()?.some(({ id }) => id === row.id)) {
        this.known.add(row.id);
      }
      this.put({ gardenId, id: row.id, row });
      void this.run();
    }
  }

  /** Takes a row out, in its turn, as when the name of a crop being added is erased. */
  withdraw(id: HortinisUuid): void {
    const gardenId = this.gardenId();
    if (gardenId) {
      this.put({ gardenId, id });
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

  /**
   * Removes a row, with any change of it not saved yet; one that cannot be removed stays, and so
   * does its change.
   * `save` puts it back.
   */
  async remove(id: HortinisUuid): Promise<boolean> {
    const gardenId = this.gardenId();
    if (!gardenId) {
      return false;
    }
    await this.running;
    const previous = this.unsaved().get(id);
    const item: Unsaved = { gardenId, id };
    this.put(item);
    await this.run();
    if (this.unsaved().get(id) !== item) {
      return true;
    }
    if (previous) {
      this.put(previous);
    } else {
      this.drop(item);
    }
    this.saveFailed.set(this.waiting().length > 0);
    return false;
  }

  /** The changes to write: removals first, so a change that fails never holds one back. */
  private waiting(): Unsaved[] {
    const waiting = [...this.unsaved().values()].filter(({ written }) => written === undefined);
    return waiting.sort((a, b) => Number(!!a.row) - Number(!!b.row));
  }

  private run(): Promise<void> {
    this.running ??= this.write().finally(() => (this.running = undefined));
    return this.running;
  }

  /** Writes the waiting changes one by one and stops at the first that fails. */
  private async write(): Promise<void> {
    for (let [item] = this.waiting(); item; [item] = this.waiting()) {
      const { gardenId, id, row } = item;
      const add = !this.known.has(id);
      try {
        const result = !row
          ? await this.service.removeRow(gardenId, id)
          : add
            ? await this.service.addRow(gardenId, row)
            : await this.service.changeRow(gardenId, row);
        if (!result.ok) {
          if (result.failure === 'row-unavailable') {
            // Another tab removed or created it: it leaves this page too.
            this.known.delete(id);
            const latest = this.unsaved().get(id);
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
      if (!row) {
        this.known.delete(id);
        this.removed.update((removed) => new Set(removed).add(id));
        this.drop(item);
        continue;
      }
      if (add) {
        this.known.add(id);
        this.removed.update((removed) => new Set([...removed].filter((other) => other !== id)));
      }
      // A newer change of the row waits for its own turn.
      if (this.unsaved().get(id) === item) {
        const written = textOf(this.stored()?.find((other) => other.id === id));
        this.put({ ...item, written });
      }
    }
    this.saveFailed.set(false);
  }

  private put(item: Unsaved): void {
    this.unsaved.update((unsaved) => new Map(unsaved).set(item.id, item));
  }

  private drop(item: Unsaved): void {
    this.unsaved.update((unsaved) => new Map([...unsaved].filter(([, other]) => other !== item)));
  }
}
