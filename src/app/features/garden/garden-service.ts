import { inject, type ResourceRef, Service } from '@angular/core';
import {
  GardenPersistence,
  LastFrostInvalid,
  RecordNotFound,
  SizeInvalid,
  SpacesOutside,
} from '../../persistence/features/garden-persistence';
import { GardenUnavailable } from '../../persistence/features/space-persistence';
import { liveResource } from '../../persistence/live-resource';
import { type CommandResult } from '../../utils/command-result';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CreateGardenInput, type Garden, type GardenSize, type LastFrost } from '../garden';

@Service()
export class GardenService {
  private readonly persistence = inject(GardenPersistence);

  /** Live list of enabled gardens. Call it in an injection context, such as a field initializer. */
  enabledGardens(): ResourceRef<Garden[] | undefined> {
    return liveResource({ query: () => this.persistence.listEnabledGardens() });
  }

  createGarden(input: CreateGardenInput): Promise<Garden> {
    return this.persistence.createGarden(input);
  }

  async deleteGarden(id: HortinisUuid): Promise<CommandResult<'not-found'>> {
    try {
      await this.persistence.disableGarden(id);
      return { ok: true };
    } catch (error) {
      if (error instanceof RecordNotFound) {
        return { ok: false, failure: 'not-found' };
      }
      throw error;
    }
  }

  /**
   * Sets the garden's size in metres, rounded to the centimetre. A size that would leave a
   * space on the plan outside is refused; `checkGardenSize` names those spaces.
   */
  async setSize(
    id: HortinisUuid,
    size: GardenSize,
  ): Promise<CommandResult<'garden-unavailable' | 'size-invalid' | 'spaces-outside', Garden>> {
    try {
      return { ok: true, value: await this.persistence.setSize(id, size) };
    } catch (error) {
      if (error instanceof GardenUnavailable) {
        return { ok: false, failure: 'garden-unavailable' };
      }
      if (error instanceof SizeInvalid) {
        return { ok: false, failure: 'size-invalid' };
      }
      if (error instanceof SpacesOutside) {
        return { ok: false, failure: 'spaces-outside' };
      }
      throw error;
    }
  }

  /** Sets the garden's last spring frost, corrects it, or clears it with `undefined`. */
  async setLastFrost(
    id: HortinisUuid,
    lastFrost: LastFrost | undefined,
  ): Promise<CommandResult<'garden-unavailable' | 'frost-invalid'>> {
    try {
      await this.persistence.setLastFrost(id, lastFrost);
      return { ok: true };
    } catch (error) {
      if (error instanceof GardenUnavailable) {
        return { ok: false, failure: 'garden-unavailable' };
      }
      if (error instanceof LastFrostInvalid) {
        return { ok: false, failure: 'frost-invalid' };
      }
      throw error;
    }
  }
}
