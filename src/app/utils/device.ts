import { BreakpointObserver } from '@angular/cdk/layout';
import { inject, Service } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

/** The width from which the desktop shell replaces the phone shell. */
export const wideQuery = '(min-width: 760px)';

@Service()
export class Device {
  private readonly breakpoints = inject(BreakpointObserver);

  /** Whether the viewport is at least 760 CSS px wide: the desktop shell applies. */
  readonly wide = toSignal(
    this.breakpoints.observe(wideQuery).pipe(map(({ matches }) => matches)),
    {
      initialValue: this.breakpoints.isMatched(wideQuery),
    },
  );
}
