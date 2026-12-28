import { inject, type ResourceRef, Service } from '@angular/core';
import {
  GardenUnavailable,
  GardenWithoutSize,
  OutsideGarden,
  RectangleInvalid,
  SpaceNameBlank,
  SpaceNameTaken,
  SpaceOverlap,
  SpacePersistence,
  SpaceUnavailable,
} from '../../persistence/features/space-persistence';
import { WalkPreferencePersistence } from '../../persistence/features/walk-preference-persistence';
import { liveResource } from '../../persistence/live-resource';
import { type CommandResult } from '../../utils/command-result';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CreateSpaceInput, type Rectangle, type Space, type SpaceSun } from '../space';

export type PlaceFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'garden-without-size'
  | 'rectangle-invalid'
  | 'outside-garden'
  | 'overlap';

/** Maps an expected placing error to its failure; anything else is a bug and rethrown. */
function placeFailure(error: unknown): PlaceFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof SpaceUnavailable) {
    return 'space-unavailable';
  }
  if (error instanceof GardenWithoutSize) {
    return 'garden-without-size';
  }
  if (error instanceof RectangleInvalid) {
    return 'rectangle-invalid';
  }
  if (error instanceof OutsideGarden) {
    return 'outside-garden';
  }
  if (error instanceof SpaceOverlap) {
    return 'overlap';
  }
  throw error;
}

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

  /** Whether a garden has at least one space: a plain read for commands. */
  async hasSpaces(gardenId: HortinisUuid): Promise<boolean> {
    return (await this.spacePersistence.listSpaces(gardenId)).length > 0;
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

  /**
   * Places, moves or resizes a space on the garden plan. Its walk order does not change.
   * `checkRectangle` gives the details of a refusal, such as the space it overlaps.
   */
  async placeSpace(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid,
    rectangle: Rectangle,
  ): Promise<CommandResult<PlaceFailure, Space>> {
    try {
      return { ok: true, value: await this.spacePersistence.place(gardenId, spaceId, rectangle) };
    } catch (error) {
      return { ok: false, failure: placeFailure(error) };
    }
  }

  /** Takes a space off the plan; it stays on the walk with its plantings and projects. */
  async removeFromPlan(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid,
  ): Promise<CommandResult<'garden-unavailable' | 'space-unavailable'>> {
    try {
      await this.spacePersistence.removeFromPlan(gardenId, spaceId);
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

  /** Sets how much sun a space gets, or clears it with `undefined`. */
  async setSun(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid,
    sun: SpaceSun | undefined,
  ): Promise<CommandResult<'garden-unavailable' | 'space-unavailable'>> {
    try {
      await this.spacePersistence.setSun(gardenId, spaceId, sun);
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
