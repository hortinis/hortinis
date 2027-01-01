import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatListItem, MatListItemIcon, MatListItemTitle, MatNavList } from '@angular/material/list';
import { MatSidenav, MatSidenavContainer, MatSidenavContent } from '@angular/material/sidenav';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AppUpdate } from '../features/app-shell/app-update';
import { versionText } from '../features/app-shell/app-version';
import { Install } from '../features/app-shell/install';
import { NoticeStrip } from '../features/app-shell/notice-strip';
import { Notices } from '../features/app-shell/notices';
import { StorageProtection } from '../features/app-shell/storage-protection';
import { CatalogDownload } from '../features/catalog-preview/catalog-download';
import { type Garden } from '../features/garden';
import { CreateGardenHandler } from '../features/garden/create-garden/create-garden-handler';
import { CurrentGarden } from '../features/garden/current-garden';
import { GardenSwitcher } from '../features/garden/garden-switcher/garden-switcher';
import { AppLanguage } from '../localization/app-language';
import { LanguageSelect } from '../localization/language-select';
import { Device } from '../utils/device';
import { destinations, keepsFocus } from '../utils/routing';

/** A phone held sideways, a zoomed page or an open keyboard: the notice strip then scrolls. */
const shortQuery = '(max-height: 499px)';

/** Pages whose URL names their garden. */
const gardenPages = new Set(['walk', 'tasks', 'plan', 'history']);

/**
 * The navigation shell: a bottom bar and a left drawer below 760 px, a permanent sidebar from
 * 760 px. Both show the same garden switcher, destinations and language toggle. The season
 * draft hides them.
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
    NgTemplateOutlet,
    NoticeStrip,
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
  protected readonly notices = inject(Notices);
  protected readonly update = inject(AppUpdate);
  protected readonly install = inject(Install);
  private readonly catalog = inject(CatalogDownload);
  /** The second line of the Plant catalog entry, so that a closed offer can be found again. */
  protected readonly catalogNote = computed(() => {
    const installed = this.catalog.installed();
    if (installed && !installed.active) {
      return 'catalogNotInstalled' as const;
    }
    return this.catalog.offer() === 'new' ? ('newCatalogAvailable' as const) : null;
  });
  private readonly breakpoints = inject(BreakpointObserver);
  protected readonly shortScreen = toSignal(
    this.breakpoints.observe(shortQuery).pipe(map(({ matches }) => matches)),
    { initialValue: this.breakpoints.isMatched(shortQuery) },
  );
  protected readonly version = computed(() => versionText(this.language));

  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /**
   * Whether the phone drawer is open; crossing 760 px closes it. The sidebar is always open.
   * Material closes the drawer itself on Escape or a tap outside. The template hears of it from
   * `closedStart`, which reads the drawer as it is; `openedChange` can deliver an earlier state
   * and undo a tap on Menu.
   */
  protected readonly drawerOpen = linkedSignal({
    source: this.device.wide,
    computation: () => false,
  });

  private readonly menuButton = viewChild<ElementRef<HTMLElement>>('menuButton');
  private readonly sidenav = viewChild.required(MatSidenav, { read: ElementRef });
  private previousWide: boolean | undefined;
  private previousInstallEntry = false;
  /** Whether the strip had focus just before its content changed. */
  private noticeHadFocus = false;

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

  /** The page and garden ID in the URL: `walk`, `tasks`, `plan` or `history` name their garden. */
  private readonly urlGarden = computed(() => {
    const url = this.navigationEnd()?.url ?? this.router.url;
    const [page, gardenId, child] =
      this.router.parseUrl(url).root.children['primary']?.segments ?? [];
    return { page: page?.path, gardenId: gardenId?.path, child: child?.path };
  });

  /** The season draft has the whole screen: no bottom bar and no sidebar. */
  protected readonly fullPage = computed(() => {
    const { page, child } = this.urlGarden();
    return page === 'plan' && child === 'season';
  });

  /**
   * The garden the switcher shows. On the walk, Tasks, Plan and Activity history it is the
   * garden in the URL, like the page beside it; elsewhere it is the stored current garden,
   * which every tab shares.
   */
  protected readonly shownGarden = computed(() => {
    const { page, gardenId } = this.urlGarden();
    const urlGarden =
      page && gardenPages.has(page)
        ? this.currentGarden.list()?.find(({ id }) => id === gardenId)
        : undefined;
    return urlGarden ?? this.currentGarden.current();
  });

  constructor() {
    inject(StorageProtection).protectOnOpening();
    // After the page has rendered, so that a dialog or message it opened holds the notice back.
    afterRenderEffect(() => this.notices.offer(this.drawerOpen()));

    // The Install entry of the menu goes once the app is installed, which the browser can report
    // after its question has closed. Focus left on the entry moves to the page heading.
    afterRenderEffect(() => {
      const entry = this.install.variant() !== 'none';
      const gone = this.previousInstallEntry && !entry;
      this.previousInstallEntry = entry;
      const active = this.document.activeElement;
      if (gone && (!active || active === this.document.body)) {
        this.focusHeading(true);
      }
    });

    // The strip's button goes when a download ends well. Focus left on it does the same. The first
    // effect runs before the strip is rendered again, while the button is still there.
    effect(() => {
      this.notices.content();
      this.noticeHadFocus = !!this.document.activeElement?.closest('hortinis-notice-strip');
    });
    afterRenderEffect(() => {
      const shown = !!this.notices.content();
      const active = this.document.activeElement;
      if (shown && this.noticeHadFocus && (!active || active === this.document.body)) {
        this.focusHeading(true);
      }
    });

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
      if (!crossed || untracked(this.fullPage)) {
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

  /**
   * The drawer starts to close, whatever closed it. After a quick close and Menu, Material gives
   * focus back to the drawer's own Close button, so focus still inside goes to Menu. A route
   * change then focuses the page.
   */
  protected drawerClosing(): void {
    this.drawerOpen.set(false);
    const sidenav = this.sidenav().nativeElement as HTMLElement;
    if (sidenav.contains(this.document.activeElement)) {
      this.menuButton()?.nativeElement.focus();
    }
  }

  /**
   * The fading backdrop still covers the screen while the drawer closes, which keeps a second tap
   * outside from the page. A tap on it at the place of Menu opens the drawer again. The tap that
   * closes the drawer does not: `drawerOpen` is then still true.
   */
  protected shellTapped({ target, clientX, clientY }: MouseEvent): void {
    const menu = this.menuButton()?.nativeElement.getBoundingClientRect();
    if (
      menu &&
      !this.drawerOpen() &&
      (target as Element).classList.contains('mat-drawer-backdrop') &&
      clientX >= menu.left &&
      clientX <= menu.right &&
      clientY >= menu.top &&
      clientY <= menu.bottom
    ) {
      this.drawerOpen.set(true);
    }
  }

  protected async runNotice(): Promise<void> {
    await this.notices.act();
    // Nothing took focus back when the strip is gone.
    if (!this.notices.notice()) {
      this.focusHeading(true);
    }
  }

  protected closeNotice(): void {
    this.notices.close();
    this.focusHeading(true);
  }

  /** Installs from the menu. The drawer closes first, so focus then goes back to Menu. */
  protected async installApp(): Promise<void> {
    this.closeDrawer();
    await this.install.open();
    this.menuButton()?.nativeElement.focus();
  }

  protected async selectGarden(garden: Garden): Promise<void> {
    this.closeDrawer();
    await this.router.navigate([this.gardenPage(), garden.id]);
  }

  /**
   * Creates a garden and opens it on Tasks, Plan or Activity history when one of them is
   * shown, and on the walk otherwise; the page's guard makes it the current garden. A page
   * without a garden (`/walk`, `/tasks`, `/plan`, `/history`) opens the new garden through its
   * own stale-URL correction and replaces the entry, so the layout only moves focus to the page
   * heading once the drawer has closed.
   */
  protected async createGarden(): Promise<void> {
    const { page, gardenId } = this.urlGarden();
    const fromEmptyPage = !!page && gardenPages.has(page) && !gardenId;
    const target = this.gardenPage();
    const garden = await this.createGardenHandler.createGarden();
    if (!garden) {
      return;
    }
    this.closeDrawer();
    if (fromEmptyPage) {
      afterNextRender(() => this.focusHeading(), { injector: this.injector });
    } else {
      await this.router.navigate([target, garden.id]);
    }
  }

  /** Tasks, Plan and Activity history stay shown when the garden changes; others open the walk. */
  private gardenPage(): string {
    const { page } = this.urlGarden();
    return page === 'tasks' || page === 'plan' || page === 'history' ? `/${page}` : '/walk';
  }

  /** `preventScroll` keeps the gardener's place on a page that stays shown. */
  private focusHeading(preventScroll = false): void {
    const heading = this.document.querySelector<HTMLElement>('main h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll });
    }
  }

  protected async manageGardens(): Promise<void> {
    this.closeDrawer();
    await this.router.navigate(['/gardens']);
  }
}
