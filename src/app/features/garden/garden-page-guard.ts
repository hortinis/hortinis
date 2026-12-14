import { inject } from '@angular/core';
import { type CanActivateFn, Router, type UrlMatchResult, type UrlSegment } from '@angular/router';
import { WalkNavigation } from '../walk/walk-navigation';

/** A page that shows one garden's data and names that garden in its URL. */
export type GardenPage = 'tasks' | 'plan' | 'history';

/**
 * Matches `/<page>` and `/<page>/:gardenId` with one route, so switching garden keeps the same
 * page instance.
 */
export function gardenPageMatcher(page: GardenPage) {
  return (segments: UrlSegment[]): UrlMatchResult | null => {
    const [first, gardenId, ...rest] = segments;
    if (first?.path !== page || rest.length > 0) {
      return null;
    }
    return { consumed: segments, posParams: gardenId ? { gardenId } : {} };
  };
}

/**
 * Resolves the garden of a Tasks, Plan or Activity history URL as the walk does: a valid enabled
 * garden is stored as the current garden; anything else redirects to the current garden, or to
 * the page without a garden when there is none. Query and matrix parameters are dropped, so
 * they cannot reach the page's `gardenId` input. If IndexedDB fails, the page still opens and
 * its live reads show the error with Try again.
 */
export const gardenPageGuard: CanActivateFn = async (route) => {
  const router = inject(Router);
  const [page, requested] = route.url.map(({ path }) => path);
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
  return router.createUrlTree(gardenId ? ['/', page, gardenId] : ['/', page]);
};
