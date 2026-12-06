import { DestroyRef, inject, Service, signal } from '@angular/core';
import { CLOCK } from './clock';

/**
 * The current local day from `CLOCK`, updated at local midnight, so day groups and
 * "Today" labels change while a page stays open.
 */
@Service()
export class Today {
  private readonly clock = inject(CLOCK);
  private readonly day = signal(this.clock.today());
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly date = this.day.asReadonly();

  constructor() {
    this.scheduleMidnight();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private scheduleMidnight(): void {
    const now = this.clock.now();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    this.timer = setTimeout(() => {
      this.day.set(this.clock.today());
      this.scheduleMidnight();
    }, midnight.getTime() - now.getTime());
  }
}
