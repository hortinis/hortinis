import { DOCUMENT, effect, inject, Service } from '@angular/core';
import { CurrentGarden } from '../garden/current-garden';

/** Asks the browser not to delete the gardens to free up space. Its answer is never shown. */
@Service()
export class StorageProtection {
  private readonly navigator = inject(DOCUMENT).defaultView!.navigator;
  // Not there on an insecure address or in an old browser.
  private readonly storage = this.navigator.storage as Partial<StorageManager> | undefined;
  /** Firefox asks the gardener; other browsers decide by themselves. */
  private readonly firefox = /Firefox\//.test(this.navigator.userAgent);

  /** Whether the browser will ask the gardener after the first garden. */
  readonly asksGardener = this.firefox && !!this.storage?.persist;

  /** Asks again on opening, when a garden exists; not in Firefox, where it is a question. */
  protectOnOpening(): void {
    const gardens = inject(CurrentGarden).list;
    const opening = effect(() => {
      const list = gardens();
      if (!list) {
        return;
      }
      opening.destroy();
      if (list.length && !this.firefox) {
        void this.protect();
      }
    });
  }

  async protect(): Promise<void> {
    try {
      if (!(await this.storage?.persisted?.())) {
        await this.storage?.persist?.();
      }
    } catch {
      // The gardens are kept as before, without the protection.
    }
  }
}
