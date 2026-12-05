import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgOptimizedImage } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatListItem, MatListItemIcon, MatListItemTitle, MatNavList } from '@angular/material/list';
import { MatSidenav, MatSidenavContainer, MatSidenavContent } from '@angular/material/sidenav';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { type Garden } from '../features/garden';
import { CreateGardenHandler } from '../features/garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../features/garden/current-garden';
import { GardenSwitcher } from '../features/garden/garden-switcher/garden-switcher';
import { AppLanguage } from '../localization/app-language';
import { LanguageSelect } from '../localization/language-select';
import { Device } from '../utils/device';
import { destinations, keepsFocus } from '../utils/routing';

/**
 * The navigation shell: a bottom bar and a left drawer below 760 px, a permanent sidebar from
 * 760 px. Both show the same garden switcher, destinations and language toggle.
 */
@Component({
  imports: [
    GardenSwitcher,
    LanguageSelect,
    MatButton,
    MatIcon,
    MatListItem,
    MatListItemIcon,
    MatListItemTitle,
    MatNavList,
    MatSidenav,
    MatSidenavContainer,
    MatSidenavContent,
    NgOptimizedImage,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
  ],
  selector: 'hortinis-layout',
  styleUrl: './layout.scss',
  templateUrl: './layout.html',
})
export class Layout {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly currentGarden = inject(CurrentGarden);
  protected readonly destinations = destinations;

  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /** Whether the phone drawer is open; crossing 760 px closes it. The sidebar is always open. */
  protected readonly drawerOpen = linkedSignal({
    source: this.device.wide,
    computation: () => false,
  });

  private readonly menuButton = viewChild<ElementRef<HTMLElement>>('menuButton');
  private readonly sidenav = viewChild.required(MatSidenav, { read: ElementRef });
  private previousWide: boolean | undefined;

  private readonly navigationEnd = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event, index) => ({
        first: index === 0,
        keepFocus: keepsFocus(this.router),
        url: event.urlAfterRedirects,
      })),
    ),
  );

  /**
   * The garden the switcher shows. On a walk page it is the garden in the URL, like the walk
   * beside it; elsewhere it is the stored current garden, which every tab shares.
   */
  protected readonly shownGarden = computed(() => {
    const url = this.navigationEnd()?.url ?? this.router.url;
    const [walk, gardenId] = this.router.parseUrl(url).root.children['primary']?.segments ?? [];
    const walkGarden =
      walk?.path === 'walk'
        ? this.currentGarden.list()?.find(({ id }) => id === gardenId?.path)
        : undefined;
    return walkGarden ?? this.currentGarden.current();
  });

  constructor() {
    // Move focus to the page heading after each route change except the first load.
    afterRenderEffect(() => {
      const navigation = this.navigationEnd();
      if (!navigation || navigation.first || navigation.keepFocus) {
        return;
      }
      this.focusHeading();
    });

    // Crossing 760 px removes the controls of the other shell. Focus left on one of them moves
    // to the current sidebar item or to Menu.
    afterRenderEffect(() => {
      const wide = this.device.wide();
      const crossed = this.previousWide !== undefined && this.previousWide !== wide;
      this.previousWide = wide;
      if (!crossed) {
        return;
      }
      untracked(() => {
        const active = this.document.activeElement;
        const sidenav = this.sidenav().nativeElement as HTMLElement;
        if (wide && (!active || active === this.document.body)) {
          sidenav.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
        } else if (!wide && sidenav.contains(active)) {
          this.menuButton()?.nativeElement.focus();
        }
      });
    });
  }

  /** Closes the drawer when a destination is chosen; the route change then focuses the page. */
  protected closeDrawer(): void {
    this.drawerOpen.set(false);
  }

  protected async selectGarden(garden: Garden): Promise<void> {
    this.closeDrawer();
    await this.router.navigate(['/walk', garden.id]);
  }

  /**
   * Creates a garden and opens its walk, which makes it the current garden. On "Create your first
   * garden" (`/walk`) the walk's own stale-URL correction opens the new garden and replaces the
   * entry, so the layout only moves focus to the page heading once the drawer has closed.
   */
  protected async createGarden(): Promise<void> {
    const fromEmptyWalk = this.router.url === '/walk';
    const garden = await this.createGardenHandler.createGarden();
    if (!garden) {
      return;
    }
    this.closeDrawer();
    if (fromEmptyWalk) {
      afterNextRender(() => this.focusHeading(), { injector: this.injector });
    } else {
      await this.router.navigate(['/walk', garden.id]);
    }
  }

  private focusHeading(): void {
    const heading = this.document.querySelector<HTMLElement>('main h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }

  protected async manageGardens(): Promise<void> {
    this.closeDrawer();
    await this.router.navigate(['/gardens']);
  }
}
