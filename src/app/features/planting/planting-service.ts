import { inject, type ResourceRef, Service } from '@angular/core';
import {
  ClearedBeforeStart,
  DateAfterCleared,
  PlantingPersistence,
  PlantingUnavailable,
} from '../../persistence/features/planting-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CropProject } from '../crop-project';
import { isAmount } from '../plan/crop-project.rule';
import {
  type GardenPlanting,
  type Planting,
  type PlantingInput,
  type PlantingUsage,
  type PlantName,
} from '../planting';

export type PlantingFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'planting-unavailable'
  | 'crop-blank'
  | 'amount-invalid'
  | 'date-in-future'
  | 'cleared-before-start'
  | 'date-after-cleared';

/** Trims a typed name. A blank name, or a catalog choice without any name, gives `undefined`. */
export function cleanName(name: PlantName | undefined): PlantName | undefined {
  if (name?.source === 'own') {
    const trimmed = name.name.trim();
    return trimmed ? { source: 'own', name: trimmed } : undefined;
  }
  return name && (name.names.en?.trim() || name.names.fr?.trim()) ? name : undefined;
}

/** Maps an expected persistence error to its failure; anything else is a bug and rethrown. */
function failureOf(error: unknown): PlantingFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof SpaceUnavailable) {
    return 'space-unavailable';
  }
  if (error instanceof PlantingUnavailable) {
    return 'planting-unavailable';
  }
  if (error instanceof ClearedBeforeStart) {
    return 'cleared-before-start';
  }
  if (error instanceof DateAfterCleared) {
    return 'date-after-cleared';
  }
  throw error;
}

/**
 * Plantings of a garden's spaces. Live reads must be called in an injection context; they
 * stay idle while their parameter returns `undefined`.
 */
@Service()
export class PlantingService {
  private readonly persistence = inject(PlantingPersistence);
  private readonly clock = inject(CLOCK);

  /** Live plantings of a space not cleared, in creation order. */
  plantings(spaceId: () => HortinisUuid | undefined): ResourceRef<Planting[] | undefined> {
    return liveResource({ params: spaceId, query: (id) => this.persistence.listBySpace(id) });
  }

  /** Live plantings of a garden not cleared, with their space names, for target pickers. */
  gardenPlantings(
    gardenId: () => HortinisUuid | undefined,
  ): ResourceRef<GardenPlanting[] | undefined> {
    return liveResource({ params: gardenId, query: (id) => this.persistence.listByGarden(id) });
  }

  /** What removing the planting would also remove: a plain read for the confirmation. */
  usage(id: HortinisUuid): Promise<PlantingUsage> {
    return this.persistence.usage(id);
  }

  /** Adds a planting with the ID its form generated, so a retry never adds a second one. */
  async add(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: PlantingInput,
  ): Promise<CommandResult<PlantingFailure, Planting>> {
    const checked = this.check(input);
    if (!checked.ok) {
      return checked;
    }
    try {
      return { ok: true, value: await this.persistence.add(gardenId, id, checked.value) };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /** Changes crop, variety, Sown or Planted, amount, date or space. History and tasks follow. */
  async change(
    id: HortinisUuid,
    input: PlantingInput,
  ): Promise<CommandResult<PlantingFailure, Planting>> {
    const checked = this.check(input);
    if (!checked.ok) {
      return checked;
    }
    try {
      return { ok: true, value: await this.persistence.change(id, checked.value) };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /** Removes a planting with its history entries and tasks. */
  async remove(id: HortinisUuid): Promise<CommandResult<PlantingFailure>> {
    try {
      await this.persistence.remove(id);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /**
   * Clears a planting on `day`, from its sowing or planting day through today, or changes the
   * day it was cleared. It leaves the walk, Log work, checks and the forecast; its history
   * stays. Returns the crop projects that this makes ready. `entryId` brings back the Cleared
   * entry that deleting it removed, for its Undo.
   */
  async clear(
    id: HortinisUuid,
    day: LocalDate,
    entryId?: HortinisUuid,
  ): Promise<CommandResult<PlantingFailure, CropProject[]>> {
    if (day > this.clock.today()) {
      return { ok: false, failure: 'date-in-future' };
    }
    try {
      return { ok: true, value: await this.persistence.setCleared(id, day, entryId) };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /** Un-clears a planting, as deleting its Cleared history entry does. */
  async unclear(id: HortinisUuid): Promise<CommandResult<PlantingFailure>> {
    try {
      await this.persistence.setCleared(id, undefined);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  private check(
    input: PlantingInput,
  ): CommandResult<'crop-blank' | 'amount-invalid' | 'date-in-future', PlantingInput> {
    const crop = cleanName(input.crop);
    if (!crop) {
      return { ok: false, failure: 'crop-blank' };
    }
    if (input.amount !== undefined && !isAmount(input.amount)) {
      return { ok: false, failure: 'amount-invalid' };
    }
    if (input.date > this.clock.today()) {
      return { ok: false, failure: 'date-in-future' };
    }
    const checked: PlantingInput = { ...input, crop };
    const variety = cleanName(input.variety);
    if (variety) {
      checked.variety = variety;
    } else {
      delete checked.variety;
    }
    return { ok: true, value: checked };
  }
}
