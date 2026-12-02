import { computed, inject, Service } from '@angular/core';
import type { MessageKey } from '../localization/messages.en';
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
  private readonly device = inject(Device);

  private readonly mainRoutes: readonly MainRoute[] = [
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
  ];

  /** The navigation entries for the current device. The layout marks the current page. */
  public readonly routes = computed(() =>
    this.mainRoutes.filter((r) => r.route || this.device.mobile()),
  );
}
