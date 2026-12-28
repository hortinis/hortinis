import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type SpaceRecord } from './space-record';
import { checkRectangle, roundRectangle } from '../../features/plan/plan-geometry.rule';
import {
  type CreateSpaceInput,
  type Rectangle,
  type Space,
  type SpaceSun,
} from '../../features/space';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

/** The garden is missing or disabled. */
export class GardenUnavailable extends Error {}

/** The space is missing or belongs to another garden. */
export class SpaceUnavailable extends Error {}

/** The space name is empty once trimmed. */
export class SpaceNameBlank extends Error {}

/** Another space in the garden has the same name, ignoring case. */
export class SpaceNameTaken extends Error {}

/** The garden has no size, so its spaces cannot go on a plan. */
export class GardenWithoutSize extends Error {}

/** A rectangle has a number that is not finite, a negative position or a size of 0. */
export class RectangleInvalid extends Error {}

/** A rectangle reaches past the garden's right or bottom edge. */
export class OutsideGarden extends Error {}

/** A rectangle overlaps another space on the plan. */
export class SpaceOverlap extends Error {}

export function toSpace({ id, gardenId, name, rectangle, sun }: SpaceRecord): Space {
  const space: Space = { id, gardenId, name };
  if (rectangle) {
    space.rectangle = { ...rectangle };
  }
  if (sun) {
    space.sun = sun;
  }
  return space;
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

  /**
   * Places, moves or resizes a space on the plan, rounded to the centimetre. It must lie
   * inside the garden and overlap no other space; touching edges is fine.
   */
  async place(gardenId: HortinisUuid, spaceId: HortinisUuid, rectangle: Rectangle): Promise<Space> {
    return this.database.transaction('rw', this.database.garden, this.database.space, async () => {
      const garden = await this.database.garden.get(gardenId);
      if (!garden?.enabled) {
        throw new GardenUnavailable('Garden unavailable.');
      }
      const record = await this.requireSpace(gardenId, spaceId);
      if (!garden.size) {
        throw new GardenWithoutSize('Garden without size.');
      }
      const rounded = roundRectangle(rectangle);
      const others = (await this.database.space.where('gardenId').equals(gardenId).sortBy('id'))
        .filter((other) => other.id !== spaceId)
        .flatMap(({ id, name, rectangle: drawn }) =>
          drawn ? [{ id, name, rectangle: drawn }] : [],
        );
      const problems = checkRectangle(rounded, garden.size, others);
      if (problems.some(({ kind }) => kind === 'invalid')) {
        throw new RectangleInvalid('Rectangle invalid.');
      }
      if (problems.some(({ kind }) => kind === 'overlap')) {
        throw new SpaceOverlap('Space overlap.');
      }
      if (problems.length) {
        throw new OutsideGarden('Outside garden.');
      }
      const placed: SpaceRecord = { ...record, rectangle: rounded };
      await this.database.space.put(placed);
      return toSpace(placed);
    });
  }

  /** Takes a space off the plan. The space, its plantings and its projects stay. */
  async removeFromPlan(gardenId: HortinisUuid, spaceId: HortinisUuid): Promise<void> {
    await this.database.transaction('rw', this.database.garden, this.database.space, async () => {
      if (!(await this.database.garden.get(gardenId))?.enabled) {
        throw new GardenUnavailable('Garden unavailable.');
      }
      const record = { ...(await this.requireSpace(gardenId, spaceId)) };
      delete record.rectangle;
      await this.database.space.put(record);
    });
  }

  /** Sets how much sun a space gets, or clears it with `undefined`. */
  async setSun(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid,
    sun: SpaceSun | undefined,
  ): Promise<void> {
    await this.database.transaction('rw', this.database.garden, this.database.space, async () => {
      if (!(await this.database.garden.get(gardenId))?.enabled) {
        throw new GardenUnavailable('Garden unavailable.');
      }
      const record = { ...(await this.requireSpace(gardenId, spaceId)) };
      delete record.sun;
      await this.database.space.put(sun ? { ...record, sun } : record);
    });
  }

  private async requireSpace(gardenId: HortinisUuid, spaceId: HortinisUuid): Promise<SpaceRecord> {
    const record = await this.database.space.get(spaceId);
    if (record?.gardenId !== gardenId) {
      throw new SpaceUnavailable('Space unavailable.');
    }
    return record;
  }
}
