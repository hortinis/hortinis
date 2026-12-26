import { inject } from '@angular/core';
import { type CanActivateFn, Router, type UrlMatchResult, type UrlSegment } from '@angular/router';
import { WalkNavigation } from '../walk/walk-navigation';

/** A page that shows one garden's data and names that garden in its URL. */
export type GardenPage = 'tasks' | 'plan' | 'history';

/**
 * Matches `/<page>` and `/<page>/:gardenId` with one route, so switching garden keeps the same
 * page instance; with `child`, `/<page>/:gardenId/<child>` only.
 */
export function gardenPageMatcher(page: GardenPage, child?: 'season') {
  return (segments: UrlSegment[]): UrlMatchResult | null => {
    const [first, gardenId, last, ...rest] = segments;
    if (first?.path !== page || last?.path !== child || rest.length > 0) {
      return null;
    }
    return { consumed: segments, posParams: gardenId ? { gardenId } : {} };
  };
}

/**
 * Resolves the garden of a Tasks, Plan or Activity history URL as the walk does: a valid enabled
 * garden is stored as the current garden; anything else redirects to the current garden, or to
 * the page without a garden when there is none. A page below one, such as the season draft,
 * gives way to it when the garden changes. Query and matrix parameters are dropped, so
 * they cannot reach the page's `gardenId` input. If IndexedDB fails, the page still opens and
 * its live reads show the error with Try again.
 */
export const gardenPageGuard: CanActivateFn = async (route) => {
  const router = inject(Router);
  const [page, requested, child] = route.url.map(({ path }) => path);
  let gardenId: string | undefined;
  try {
    // The walk URL it returns is `/walk/:gardenId/...`, or `/walk` without a garden.
    [, gardenId] = await inject(WalkNavigation).resolve(requested ?? null, null);
  } catch {
    return true;
  }
  const extraParameters =
    route.queryParamMap.keys.length > 0 ||
    route.url.some(({ parameters }) => Object.keys(parameters).length > 0);
  if (gardenId === requested && !extraParameters) {
    return true;
  }
  if (!gardenId) {
    return router.createUrlTree(['/', page]);
  }
  const kept = child && gardenId === requested ? [child] : [];
  return router.createUrlTree(['/', page, gardenId, ...kept]);
};
