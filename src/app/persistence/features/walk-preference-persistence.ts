import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { GardenUnavailable, SpaceUnavailable } from './space-persistence';
import { type HortinisUuid } from '../../utils/uuid-v7';

/**
 * Remembers the current garden and the last space of each garden's walk. Disabling a garden
 * clears its preferences (see `GardenPersistence`). Reads return the stored ID or `null`; the
 * walk rules still fall back when an ID is not among the available gardens or spaces.
 */
@Service()
export class WalkPreferencePersistence {
  private readonly database = inject(HortinisDatabase);

  async currentGardenId(): Promise<HortinisUuid | null> {
    const record = await this.database.appPreference.get('current-garden');
    return record?.gardenId ?? null;
  }

  async setCurrentGarden(gardenId: HortinisUuid): Promise<void> {
    await this.database.transaction(
      'rw',
      this.database.garden,
      this.database.appPreference,
      async () => {
        await this.requireEnabledGarden(gardenId);
        await this.database.appPreference.put({ id: 'current-garden', gardenId });
      },
    );
  }

  async lastSpaceId(gardenId: HortinisUuid): Promise<HortinisUuid | null> {
    const record = await this.database.walkPreference.get(gardenId);
    return record?.spaceId ?? null;
  }

  async setLastSpace(gardenId: HortinisUuid, spaceId: HortinisUuid): Promise<void> {
    await this.database.transaction(
      'rw',
      this.database.garden,
      this.database.space,
      this.database.walkPreference,
      async () => {
        await this.requireEnabledGarden(gardenId);
        const space = await this.database.space.get(spaceId);
        if (space?.gardenId !== gardenId) {
          throw new SpaceUnavailable('Space unavailable.');
        }
        await this.database.walkPreference.put({ gardenId, spaceId });
      },
    );
  }

  private async requireEnabledGarden(gardenId: HortinisUuid): Promise<void> {
    const garden = await this.database.garden.get(gardenId);
    if (!garden?.enabled) {
      throw new GardenUnavailable('Garden unavailable.');
    }
  }
}
