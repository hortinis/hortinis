import { DOCUMENT, inject, Service } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { filter, map, merge, NEVER } from 'rxjs';

/** New versions of the app, downloaded by the service worker. A rollback is a new version too. */
@Service()
export class AppUpdate {
  private readonly document = inject(DOCUMENT);
  // Absent in tests that do not provide the service worker.
  private readonly updates = inject(SwUpdate, { optional: true });

  /** A new version is downloaded, or this one is broken: a restart loads the right one. */
  readonly ready = toSignal(
    this.updates
      ? merge(
          this.updates.versionUpdates.pipe(filter(({ type }) => type === 'VERSION_READY')),
          this.updates.unrecoverable,
        ).pipe(map(() => true))
      : NEVER,
    { initialValue: false },
  );

  /** Looks for a new version. Without a connection nothing happens. */
  async check(): Promise<void> {
    if (!this.updates?.isEnabled) {
      return;
    }
    try {
      await this.updates.checkForUpdate();
    } catch {
      // The next opening or return checks again.
    }
  }

  /** Opens the same page again, in the version that is ready. */
  restart(): void {
    this.document.location.reload();
  }
}
