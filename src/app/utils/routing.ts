import { computed, inject, Service, type Signal, signal } from '@angular/core';
import type { MessageKey } from '../localization/messages.en';
import { isActive, Router } from '@angular/router';
import { Device } from './device';

export type MainRoute = {
  label: MessageKey;
  icon: string;
  badge?: {
    value: string;
  };
} & (
  | {
      route: false;
      click: () => void;
    }
  | { route: true; routerLink: string }
);

@Service()
export class Routing {
  private readonly router = inject(Router);
  private readonly device = inject(Device);

  isActive = isActive('/settings', this.router, {
    paths: 'subset',
    queryParams: 'ignored',
    fragment: 'ignored',
    matrixParams: 'ignored',
  });
  private readonly mainRoutes: Signal<MainRoute[]> = signal([
    {
      icon: 'hortinis:home',
      label: 'home',
      route: true,
      routerLink: 'home',
    },
    {
      icon: 'hortinis:garden',
      label: 'garden',
      route: true,
      routerLink: 'garden',
    },
    {
      icon: 'hortinis:note',
      label: 'recordNote',
      route: false,
      // Recording a note arrives with Garden walk activity history.
      click: () => undefined,
    },
    {
      icon: 'hortinis:schedule',
      label: 'schedule',
      route: true,
      routerLink: 'schedule',
    },
    {
      icon: 'hortinis:diary',
      label: 'diary',
      route: true,
      routerLink: 'diary',
    },
  ]);
  public readonly routes = computed(() => {
    return this.mainRoutes()
      .filter((r) => r.route || this.device.mobile())
      .map((r) => ({
        ...r,
        active: r.route ? isActive('/' + r.routerLink, this.router)() : undefined,
      }));
  });
}
