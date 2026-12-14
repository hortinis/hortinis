import { inject, type ResourceRef, Service } from '@angular/core';
import {
  ActivityPersistence,
  EntryUnavailable,
} from '../../persistence/features/activity-persistence';
import { PlantingUnavailable } from '../../persistence/features/planting-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import { TaskUnavailable } from '../../persistence/features/task-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Activity, type HistoryEntry, type LoggedWork, type LogWorkInput } from '../activity';
import { validLitres } from './litres.rule';

export type ActivityFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'planting-unavailable'
  | 'other-name-blank'
  | 'date-in-future'
  | 'litres-invalid'
  | 'entry-unavailable'
  | 'task-unavailable';

/** Maps an expected persistence error to its failure; anything else is a bug and rethrown. */
function failureOf(error: unknown): ActivityFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof SpaceUnavailable) {
    return 'space-unavailable';
  }
  if (error instanceof PlantingUnavailable) {
    return 'planting-unavailable';
  }
  if (error instanceof EntryUnavailable) {
    return 'entry-unavailable';
  }
  if (error instanceof TaskUnavailable) {
    return 'task-unavailable';
  }
  throw error;
}

/**
 * Activity history of a garden. Live reads must be called in an injection context; they stay
 * idle while their parameter returns `undefined`.
 */
@Service()
export class ActivityService {
  private readonly persistence = inject(ActivityPersistence);
  private readonly clock = inject(CLOCK);

  /**
   * Live history of a garden: logged work, Done entries and plantings' Sown or Planted and
   * Cleared entries, with their targets named. `historyDays` orders them. A Cleared entry is
   * changed with `PlantingService.clear` and deleted with `PlantingService.unclear`.
   */
  history(gardenId: () => HortinisUuid | undefined): ResourceRef<HistoryEntry[] | undefined> {
    return liveResource({ params: gardenId, query: (id) => this.persistence.history(id) });
  }

  /** Logs work with the ID its form generated, so a retry never logs it twice. */
  async logWork(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: LogWorkInput,
  ): Promise<CommandResult<ActivityFailure>> {
    let work: LoggedWork = input.work;
    if (work.kind === 'other') {
      const name = work.name.trim();
      if (!name) {
        return { ok: false, failure: 'other-name-blank' };
      }
      work = { kind: 'other', name };
    }
    if (work.kind === 'watering' && work.litres !== undefined && !validLitres(work.litres)) {
      return { ok: false, failure: 'litres-invalid' };
    }
    if (input.date > this.clock.today()) {
      return { ok: false, failure: 'date-in-future' };
    }
    const activity: Activity = { id, gardenId, work, target: input.target, date: input.date };
    const note = input.note?.trim();
    if (note) {
      activity.note = note;
    }
    try {
      await this.persistence.log(activity);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /**
   * Deletes an entry. Undo passes the activity its history entry shows to `restoreEntry`.
   * Deleting a Done entry opens its task again. Deleting an entry already gone succeeds.
   */
  async deleteEntry(
    gardenId: HortinisUuid,
    id: HortinisUuid,
  ): Promise<CommandResult<ActivityFailure>> {
    try {
      await this.persistence.delete(gardenId, id);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /**
   * Undoes `deleteEntry`. A Done entry completes its task again and takes the task's current
   * title and target.
   */
  async restoreEntry(entry: Activity): Promise<CommandResult<ActivityFailure>> {
    try {
      await this.persistence.restore(entry);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }
}
