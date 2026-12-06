import { DestroyRef, DOCUMENT, inject, Service, signal } from '@angular/core';
import { CLOCK } from './clock';

/**
 * The current local day from `CLOCK`, updated at local midnight, so day groups and
 * "Today" labels change while a page stays open. Mobile browsers delay timers while the
 * device sleeps, so the day is also read again when the page becomes visible.
 */
@Service()
export class Today {
  private readonly clock = inject(CLOCK);
  private readonly day = signal(this.clock.today());
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly date = this.day.asReadonly();

  constructor() {
    const document = inject(DOCUMENT);
    const window = document.defaultView;
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') {
        this.refresh();
      }
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window?.addEventListener('pageshow', refreshWhenVisible);
    this.scheduleMidnight();
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window?.removeEventListener('pageshow', refreshWhenVisible);
    });
  }

  /** Reads the day again and schedules the next midnight from now. */
  private refresh(): void {
    clearTimeout(this.timer);
    const today = this.clock.today();
    if (today !== this.day()) {
      this.day.set(today);
    }
    this.scheduleMidnight();
  }

  private scheduleMidnight(): void {
    const now = this.clock.now();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    this.timer = setTimeout(() => this.refresh(), midnight.getTime() - now.getTime());
  }
}
