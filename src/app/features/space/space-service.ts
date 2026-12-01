import { inject, type ResourceRef, Service } from '@angular/core';
import {
  GardenUnavailable,
  SpaceNameBlank,
  SpaceNameTaken,
  SpacePersistence,
  SpaceUnavailable,
} from '../../persistence/features/space-persistence';
import { WalkPreferencePersistence } from '../../persistence/features/walk-preference-persistence';
import { liveResource } from '../../persistence/live-resource';
import { type CommandResult } from '../../utils/command-result';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CreateSpaceInput, type Space } from '../space';

/**
 * Spaces and the walk preferences that point at them. Live reads must be called in an
 * injection context, such as a field initializer; they stay idle while `gardenId` returns
 * `undefined`.
 */
@Service()
export class SpaceService {
  private readonly spacePersistence = inject(SpacePersistence);
  private readonly walkPreference = inject(WalkPreferencePersistence);

  /** Live list of a garden's spaces in creation order. */
  spaces(gardenId: () => HortinisUuid | undefined): ResourceRef<Space[] | undefined> {
    return liveResource({ params: gardenId, query: (id) => this.spacePersistence.listSpaces(id) });
  }

  /** Live ID of the stored current garden, or `null`. */
  currentGardenId(): ResourceRef<HortinisUuid | null | undefined> {
    return liveResource({ query: () => this.walkPreference.currentGardenId() });
  }

  /** Live ID of a garden's last space, or `null`. */
  lastSpaceId(
    gardenId: () => HortinisUuid | undefined,
  ): ResourceRef<HortinisUuid | null | undefined> {
    return liveResource({ params: gardenId, query: (id) => this.walkPreference.lastSpaceId(id) });
  }

  async createSpace(
    gardenId: HortinisUuid,
    input: CreateSpaceInput,
  ): Promise<CommandResult<'garden-unavailable' | 'space-name-blank' | 'space-name-taken', Space>> {
    try {
      return { ok: true, value: await this.spacePersistence.createSpace(gardenId, input) };
    } catch (error) {
      if (error instanceof GardenUnavailable) {
        return { ok: false, failure: 'garden-unavailable' };
      }
      if (error instanceof SpaceNameBlank) {
        return { ok: false, failure: 'space-name-blank' };
      }
      if (error instanceof SpaceNameTaken) {
        return { ok: false, failure: 'space-name-taken' };
      }
      throw error;
    }
  }

  async setCurrentGarden(gardenId: HortinisUuid): Promise<CommandResult<'garden-unavailable'>> {
    try {
      await this.walkPreference.setCurrentGarden(gardenId);
      return { ok: true };
    } catch (error) {
      if (error instanceof GardenUnavailable) {
        return { ok: false, failure: 'garden-unavailable' };
      }
      throw error;
    }
  }

  async setLastSpace(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid,
  ): Promise<CommandResult<'garden-unavailable' | 'space-unavailable'>> {
    try {
      await this.walkPreference.setLastSpace(gardenId, spaceId);
      return { ok: true };
    } catch (error) {
      if (error instanceof GardenUnavailable) {
        return { ok: false, failure: 'garden-unavailable' };
      }
      if (error instanceof SpaceUnavailable) {
        return { ok: false, failure: 'space-unavailable' };
      }
      throw error;
    }
  }
}
