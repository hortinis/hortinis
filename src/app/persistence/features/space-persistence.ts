import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type SpaceRecord } from './space-record';
import { type CreateSpaceInput, type Space } from '../../features/space';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

/** The garden is missing or disabled. */
export class GardenUnavailable extends Error {}

/** The space is missing or belongs to another garden. */
export class SpaceUnavailable extends Error {}

/** The space name is empty once trimmed. */
export class SpaceNameBlank extends Error {}

/** Another space in the garden has the same name, ignoring case. */
export class SpaceNameTaken extends Error {}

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
      const name = input.name.trim();
      if (!name) {
        throw new SpaceNameBlank('Space name blank.');
      }
      const key = name.toLowerCase();
      const taken = await this.database.space
        .where('gardenId')
        .equals(gardenId)
        .filter((space) => space.name.toLowerCase() === key)
        .count();
      if (taken > 0) {
        throw new SpaceNameTaken('Space name taken.');
      }
      const record: SpaceRecord = { id: generateUuidV7(), gardenId, name };
      await this.database.space.add(record);
      return toSpace(record);
    });
  }
}
