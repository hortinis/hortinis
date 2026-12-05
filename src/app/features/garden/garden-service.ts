import { inject, type ResourceRef, Service } from '@angular/core';
import { GardenPersistence, RecordNotFound } from '../../persistence/features/garden-persistence';
import { liveResource } from '../../persistence/live-resource';
import { type CommandResult } from '../../utils/command-result';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CreateGardenInput, type Garden } from '../garden';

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
}
