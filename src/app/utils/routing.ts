import { type Router } from '@angular/router';
import type { MessageKey } from '../localization/messages.en';

/** A page reachable from the phone drawer and the desktop sidebar. */
export interface Destination {
  readonly path: string;
  readonly label: MessageKey;
  readonly icon: string;
}

/** The single destination list that feeds both shells, in display order. */
export const destinations: readonly Destination[] = [
  { path: '/walk', label: 'gardenWalk', icon: 'hortinis:walk' },
  { path: '/tasks', label: 'tasks', icon: 'hortinis:tasks' },
  { path: '/plan', label: 'plan', icon: 'hortinis:plan' },
  { path: '/history', label: 'activityHistory', icon: 'hortinis:history' },
  { path: '/gardens', label: 'gardens', icon: 'hortinis:gardens' },
  { path: '/catalog-preview', label: 'catalogPreview', icon: 'hortinis:book' },
];

/** Navigation `info` for a route change that moves focus itself instead of to the page heading. */
export const keepFocusInfo = { keepFocus: true } as const;

/** Whether the navigation in progress was started with `keepFocusInfo`. */
export function keepsFocus(router: Router): boolean {
  const info = router.currentNavigation()?.extras.info;
  return typeof info === 'object' && info !== null && 'keepFocus' in info;
}
