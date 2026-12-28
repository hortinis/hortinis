import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { type GardenRecord } from './garden-record';
import { GardenUnavailable } from './space-persistence';
import {
  type CreateGardenInput,
  type Garden,
  type GardenSize,
  type LastFrost,
} from '../../features/garden';
import { checkGardenSize, roundMetres } from '../../features/plan/plan-geometry.rule';
import { generateUuidV7, type HortinisUuid } from '../../utils/uuid-v7';

export class RecordNotFound extends Error {}

/** A garden width or length is not a number above 0. */
export class SizeInvalid extends Error {}

/** A smaller garden would leave a space on the plan outside it. */
export class SpacesOutside extends Error {}

/** The last spring frost is not a day of every year. */
export class LastFrostInvalid extends Error {}

/** Whether a day comes every year, so 29 February does not. */
function isYearlyDay(month: number, day: number): boolean {
  const date = new Date(Date.UTC(2001, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function toGarden({ id, name, enabled, size, lastFrost }: GardenRecord): Garden {
  const garden: Garden = { id, name, enabled };
  if (size) {
    garden.size = { ...size };
  }
  if (lastFrost) {
    garden.lastFrost = { ...lastFrost };
  }
  return garden;
}

@Service()
export class GardenPersistence {
  private readonly database = inject(HortinisDatabase);

  public async listEnabledGardens(): Promise<Garden[]> {
    const records = await this.database.garden.filter((record) => record.enabled).toArray();
    return records.map(toGarden);
  }

  public async createGarden(input: CreateGardenInput): Promise<Garden> {
    const record: GardenRecord = {
      id: generateUuidV7(),
      name: input.name.trim(),
      enabled: true,
    };
    await this.database.garden.add(record);
    return toGarden(record);
  }

  /** Disables a garden and clears the walk preferences that point at it. */
  public async disableGarden(id: HortinisUuid): Promise<void> {
    await this.database.transaction(
      'rw',
      this.database.garden,
      this.database.walkPreference,
      this.database.appPreference,
      async () => {
        const record = await this.database.garden.get(id);
        if (!record) {
          throw new RecordNotFound('Garden not found.');
        }
        await this.database.garden.update(record.id, { enabled: false });
        await this.database.walkPreference.delete(record.id);
        const current = await this.database.appPreference.get('current-garden');
        if (current?.gardenId === record.id) {
          await this.database.appPreference.delete('current-garden');
        }
      },
    );
  }

  /**
   * Sets a garden's size, rounded to the centimetre. A size that would leave a space on the
   * plan outside the garden is refused.
   */
  async setSize(id: HortinisUuid, size: GardenSize): Promise<Garden> {
    const { garden, space } = this.database;
    return this.database.transaction('rw', garden, space, async () => {
      const record = await garden.get(id);
      if (!record?.enabled) {
        throw new GardenUnavailable('Garden unavailable.');
      }
      const rounded = { width: roundMetres(size.width), length: roundMetres(size.length) };
      const drawn = (await space.where('gardenId').equals(id).sortBy('id')).flatMap(
        ({ id: spaceId, name, rectangle }) => (rectangle ? [{ id: spaceId, name, rectangle }] : []),
      );
      const problems = checkGardenSize(rounded, drawn);
      if (problems.some(({ kind }) => kind === 'invalid')) {
        throw new SizeInvalid('Size invalid.');
      }
      if (problems.length) {
        throw new SpacesOutside('Spaces outside.');
      }
      const updated: GardenRecord = { ...record, size: rounded };
      await garden.put(updated);
      return toGarden(updated);
    });
  }

  /** Sets the garden's last spring frost, or clears the answer with `undefined`. */
  async setLastFrost(id: HortinisUuid, lastFrost: LastFrost | undefined): Promise<void> {
    const { garden } = this.database;
    await this.database.transaction('rw', garden, async () => {
      const record = await garden.get(id);
      if (!record?.enabled) {
        throw new GardenUnavailable('Garden unavailable.');
      }
      if (lastFrost?.kind === 'date' && !isYearlyDay(lastFrost.month, lastFrost.day)) {
        throw new LastFrostInvalid('Last frost invalid.');
      }
      const updated: GardenRecord = { ...record };
      delete updated.lastFrost;
      await garden.put(lastFrost ? { ...updated, lastFrost: { ...lastFrost } } : updated);
    });
  }
}
