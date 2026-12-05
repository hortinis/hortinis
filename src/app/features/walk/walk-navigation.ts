import { inject, Service } from '@angular/core';
import { type CanActivateFn, Router, type UrlMatchResult, type UrlSegment } from '@angular/router';
import { GardenPersistence } from '../../persistence/features/garden-persistence';
import { SpacePersistence } from '../../persistence/features/space-persistence';
import { WalkPreferencePersistence } from '../../persistence/features/walk-preference-persistence';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { SpaceService } from '../space/space-service';
import { rememberedOrFirst } from './walk-stop.rule';

/**
 * Resolves walk URLs. `/walk/:gardenId/:spaceId` names the shown space, `/walk/:gardenId` a
 * garden without spaces and `/walk` the case with no garden. A valid requested garden and
 * space are stored as the current garden and its last space; anything else falls back to the
 * stored choices with `rememberedOrFirst`.
 */
@Service()
export class WalkNavigation {
  private readonly gardens = inject(GardenPersistence);
  private readonly spaces = inject(SpacePersistence);
  private readonly preferences = inject(WalkPreferencePersistence);
  private readonly spaceService = inject(SpaceService);

  /** Stores the requested garden and space when they are valid, then returns the walk URL. */
  async resolve(gardenId: string | null, spaceId: string | null): Promise<string[]> {
    if (gardenId) {
      const current = await this.spaceService.setCurrentGarden(gardenId as HortinisUuid);
      if (current.ok && spaceId) {
        await this.spaceService.setLastSpace(gardenId as HortinisUuid, spaceId as HortinisUuid);
      }
    }
    const garden = rememberedOrFirst(
      await this.gardens.listEnabledGardens(),
      await this.preferences.currentGardenId(),
    );
    if (!garden) {
      return ['/walk'];
    }
    const space = rememberedOrFirst(
      await this.spaces.listSpaces(garden.id),
      await this.preferences.lastSpaceId(garden.id),
    );
    return space ? ['/walk', garden.id, space.id] : ['/walk', garden.id];
  }
}

/**
 * Lets a walk URL through when it is the resolved one, otherwise redirects to that URL. Query
 * and matrix parameters are dropped, so they cannot reach the walk's `gardenId` and `spaceId`
 * inputs; the walk route re-runs this guard when only query parameters change. If IndexedDB
 * fails, the walk still opens and its live reads show the error with Try again.
 */
export const walkGuard: CanActivateFn = async (route) => {
  const router = inject(Router);
  // IDs come from the path segments only; matrix parameters could override route params.
  const [, gardenId = null, spaceId = null] = route.url.map(({ path }) => path);
  let resolved: string[];
  try {
    resolved = await inject(WalkNavigation).resolve(gardenId, spaceId);
  } catch {
    return true;
  }
  const requested = '/' + route.url.map(({ path }) => path).join('/');
  const extraParameters =
    route.queryParamMap.keys.length > 0 ||
    route.url.some(({ parameters }) => Object.keys(parameters).length > 0);
  const matches = resolved.join('/') === requested && !extraParameters;
  return matches ? true : router.createUrlTree(resolved);
};

/**
 * Matches `/walk`, `/walk/:gardenId` and `/walk/:gardenId/:spaceId` with one route, so moving
 * between spaces or gardens keeps the same walk page.
 */
export function walkMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  const [walk, gardenId, spaceId, ...rest] = segments;
  if (walk?.path !== 'walk' || rest.length > 0) {
    return null;
  }
  return {
    consumed: segments,
    posParams: { ...(gardenId && { gardenId }), ...(spaceId && { spaceId }) },
  };
}
