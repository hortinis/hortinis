import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type SpaceRecord } from './space-record';
import { type CreateSpaceInput, type Space } from '../../features/space';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

/** The garden is missing or disabled. */
export class GardenUnavailable extends Error {}

/** The space is missing or belongs to another garden. */
export class SpaceUnavailable extends Error {}

function toSpace({ id, gardenId, name }: SpaceRecord): Space {
  return { id, gardenId, name };
}

@Service()
export class SpacePersistence {
  private readonly database = inject(HortinisDatabase);

  /** A garden's spaces in creation order, which UUIDv7 IDs give. */
  async listSpaces(gardenId: HortinisUuid): Promise<Space[]> {
    const records = await this.database.space.where('gardenId').equals(gardenId).sortBy('id');
    return records.map(toSpace);
  }

  async createSpace(gardenId: HortinisUuid, input: CreateSpaceInput): Promise<Space> {
    return this.database.transaction('rw', this.database.garden, this.database.space, async () => {
      const garden = await this.database.garden.get(gardenId);
      if (!garden?.enabled) {
        throw new GardenUnavailable('Garden unavailable.');
      }
      const record: SpaceRecord = { id: generateUuidV7(), gardenId, name: input.name.trim() };
      await this.database.space.add(record);
      return toSpace(record);
    });
  }
}
