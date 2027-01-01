import { BreakpointObserver } from '@angular/cdk/layout';
import { computed, DOCUMENT, inject, Service, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom, fromEvent, map } from 'rxjs';
import { Device } from '../../utils/device';
import { CurrentGarden } from '../garden/current-garden';
import { shortDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type InstallDialogData } from './install-dialog';
import { installVariant } from './install-variant.rule';

const hintClosedKey = 'hortinis.installHintClosed';
const standaloneQuery = '(display-mode: standalone)';

/** Chrome and Edge offer to install through this event, which TypeScript does not know. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

/** Installing Hortinis from a browser tab: what this browser allows and whether to suggest it. */
@Service()
export class Install {
  private readonly window = inject(DOCUMENT).defaultView!;
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);
  private readonly gardens = inject(CurrentGarden).list;

  /** The browser's own question, kept until it is asked: it can be asked only once. */
  private readonly prompt = signal<InstallPromptEvent | null>(null);
  private readonly installed = signal(false);
  private readonly hintClosed = signal(this.readHintClosed());
  private readonly standalone = toSignal(
    this.breakpoints.observe(standaloneQuery).pipe(map(({ matches }) => matches)),
    { initialValue: this.breakpoints.isMatched(standaloneQuery) },
  );

  readonly variant = computed(() => {
    const { userAgent, maxTouchPoints } = this.window.navigator;
    const standalone = this.standalone() || this.installed();
    return installVariant({ userAgent, maxTouchPoints, standalone });
  });
  private readonly ios = computed(() => this.variant().startsWith('ios-'));

  /** An iPhone or iPad browser without a garden: installing comes before the first garden. */
  readonly beforeFirstGarden = computed(
    () => this.ios() && !this.hintClosed() && this.gardens()?.length === 0,
  );

  /** Whether to suggest installing in the notice strip. */
  readonly hint = computed(() => {
    if (this.hintClosed()) {
      return false;
    }
    switch (this.variant()) {
      case 'chromium-phone':
      case 'chromium-desktop':
        return !!this.prompt();
      case 'firefox-android':
        return true;
      case 'ios-safari':
      case 'ios-other':
        return !!this.gardens()?.length;
      case 'none':
        return false;
    }
  });
  /** Whether installing opens the browser's own question rather than the steps. */
  readonly asksBrowser = computed(() => !!this.prompt());

  constructor() {
    fromEvent<InstallPromptEvent>(this.window, 'beforeinstallprompt')
      .pipe(takeUntilDestroyed())
      .subscribe((event) => {
        event.preventDefault();
        this.prompt.set(event);
      });
    fromEvent(this.window, 'appinstalled')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.prompt.set(null);
        this.installed.set(true);
      });
  }

  /** Opens the browser's question, or the steps, and resolves once it is answered or closed. */
  async open(): Promise<void> {
    const prompt = this.prompt();
    if (prompt) {
      this.prompt.set(null);
      try {
        await prompt.prompt();
        return;
      } catch {
        // The browser refused to ask: the steps still work.
      }
    }
    const { InstallDialog: component } = await import('./install-dialog');
    const data: InstallDialogData = {
      variant: this.variant(),
      hasGarden: !!this.gardens()?.length,
    };
    const dialog = this.dialog.open(component, shortDialogConfig(this.device.wide(), data));
    await firstValueFrom(dialog.afterClosed());
  }

  /** Never suggests installing again on this device; the menu entry stays. */
  closeHint(): void {
    this.hintClosed.set(true);
    try {
      this.window.localStorage.setItem(hintClosedKey, 'true');
    } catch {
      // The hint stays closed for the current session.
    }
  }

  private readHintClosed(): boolean {
    try {
      return this.window.localStorage.getItem(hintClosedKey) === 'true';
    } catch {
      return false;
    }
  }
}
