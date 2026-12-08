import { inject, type ResourceRef, Service } from '@angular/core';
import { PlantingUnavailable } from '../../persistence/features/planting-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import {
  DueDatePast,
  TaskPersistence,
  TaskUnavailable,
} from '../../persistence/features/task-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type Task, type TaskInput } from '../task';

export type TaskFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'planting-unavailable'
  | 'title-blank'
  | 'due-date-past'
  | 'task-unavailable';

/** Maps an expected persistence error to its failure; anything else is a bug and rethrown. */
function failureOf(error: unknown): TaskFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof SpaceUnavailable) {
    return 'space-unavailable';
  }
  if (error instanceof PlantingUnavailable) {
    return 'planting-unavailable';
  }
  if (error instanceof DueDatePast) {
    return 'due-date-past';
  }
  if (error instanceof TaskUnavailable) {
    return 'task-unavailable';
  }
  throw error;
}

/**
 * A garden's open tasks. Live reads must be called in an injection context; they stay idle
 * while a parameter returns `undefined`.
 */
@Service()
export class TaskService {
  private readonly persistence = inject(TaskPersistence);
  private readonly clock = inject(CLOCK);
  private readonly today = inject(Today);

  /** Live open tasks of a garden in creation order. */
  openTasks(gardenId: () => HortinisUuid | undefined): ResourceRef<Task[] | undefined> {
    return liveResource({ params: gardenId, query: (id) => this.persistence.listOpen(id) });
  }

  /** Live open tasks due today or overdue for a space or a planting in it. It follows midnight. */
  dueHere(
    gardenId: () => HortinisUuid | undefined,
    spaceId: () => HortinisUuid | undefined,
  ): ResourceRef<Task[] | undefined> {
    return liveResource({
      params: () => {
        const garden = gardenId();
        const space = spaceId();
        return garden && space ? { garden, space, today: this.today.date() } : undefined;
      },
      query: ({ garden, space, today }) => this.persistence.listDueHere(garden, space, today),
    });
  }

  /** Whether a garden has at least one task, open or done: a plain read for commands. */
  hasTasks(gardenId: HortinisUuid): Promise<boolean> {
    return this.persistence.hasTasks(gardenId);
  }

  /** Adds a task with the ID its form generated, so a retry never adds a second one. */
  async add(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: TaskInput,
  ): Promise<CommandResult<TaskFailure>> {
    const title = input.title.trim();
    if (!title) {
      return { ok: false, failure: 'title-blank' };
    }
    return this.run(() =>
      this.persistence.add(gardenId, id, { ...input, title }, this.clock.today()),
    );
  }

  /** Changes an open task. It may keep its past due date; a newly chosen one is today or later. */
  async change(id: HortinisUuid, input: TaskInput): Promise<CommandResult<TaskFailure>> {
    const title = input.title.trim();
    if (!title) {
      return { ok: false, failure: 'title-blank' };
    }
    return this.run(() => this.persistence.change(id, { ...input, title }, this.clock.today()));
  }

  delete(id: HortinisUuid): Promise<CommandResult<TaskFailure>> {
    return this.run(() => this.persistence.delete(id));
  }

  /**
   * Completes a task and records "Done: <title>" on its target today, undone by `reopen`. A
   * task made from a suggestion records a Watering entry instead, which settles the
   * suggestion. Completing a done task again succeeds without a second entry.
   */
  complete(gardenId: HortinisUuid, id: HortinisUuid): Promise<CommandResult<TaskFailure>> {
    return this.run(() => this.persistence.complete(gardenId, id, this.clock.today()));
  }

  /**
   * Opens a done task again and removes its Done or Watering entry. An open task stays as it
   * is.
   */
  reopen(gardenId: HortinisUuid, id: HortinisUuid): Promise<CommandResult<TaskFailure>> {
    return this.run(() => this.persistence.reopen(gardenId, id));
  }

  private async run(write: () => Promise<void>): Promise<CommandResult<TaskFailure>> {
    try {
      await write();
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }
}
