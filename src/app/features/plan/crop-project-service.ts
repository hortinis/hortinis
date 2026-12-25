import {
  computed,
  inject,
  type ResourceRef,
  type ResourceStatus,
  Service,
  type Signal,
} from '@angular/core';
import {
  CropProjectPersistence,
  type GardenProjectRecords,
  PointOutside,
  PointWithoutPlan,
  ProjectDone,
  ProjectUnavailable,
  RemainderPlanned,
  RemainderUnavailable,
} from '../../persistence/features/crop-project-persistence';
import { GardenUnavailable, SpaceUnavailable } from '../../persistence/features/space-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import {
  type CropProject,
  type CropProjectInput,
  type GardenProjects,
  type ProjectView,
  type ProjectWindow,
} from '../crop-project';
import { type Planting } from '../planting';
import { cleanName } from '../planting/planting-service';
import {
  checkWindow,
  groupProjects,
  isAmount,
  plannedHere,
  projectStatus,
  remainingAmount,
  type WindowProblem,
} from './crop-project.rule';

export type CropProjectFailure =
  | 'garden-unavailable'
  | 'space-unavailable'
  | 'project-unavailable'
  | 'project-done'
  | 'crop-blank'
  | 'amount-invalid'
  | 'remainder-planned'
  | 'remainder-unavailable'
  | WindowProblem
  | 'point-without-plan'
  | 'point-outside'
  | 'date-in-future';

/** Maps an expected persistence error to its failure; anything else is a bug and rethrown. */
function failureOf(error: unknown): CropProjectFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof SpaceUnavailable) {
    return 'space-unavailable';
  }
  if (error instanceof ProjectUnavailable) {
    return 'project-unavailable';
  }
  if (error instanceof ProjectDone) {
    return 'project-done';
  }
  if (error instanceof RemainderPlanned) {
    return 'remainder-planned';
  }
  if (error instanceof RemainderUnavailable) {
    return 'remainder-unavailable';
  }
  if (error instanceof PointWithoutPlan) {
    return 'point-without-plan';
  }
  if (error instanceof PointOutside) {
    return 'point-outside';
  }
  throw error;
}

/**
 * A live read derived for today. It has the calls of a resource that views use; it changes
 * when the data or the day changes.
 */
export interface ProjectsRead<T> {
  readonly value: Signal<T | undefined>;
  readonly status: Signal<ResourceStatus>;
  readonly error: Signal<Error | undefined>;
  hasValue(): boolean;
  reload(): void;
}

function views(read: GardenProjectRecords, today: LocalDate): ProjectView[] {
  const names = new Map(read.spaces.map(({ id, name }) => [id, name]));
  return read.projects.map((project) => {
    const view: ProjectView = {
      project,
      spaceName: names.get(project.spaceId) ?? '',
      status: projectStatus(project, read.plantings, today),
    };
    const planting =
      project.recorded && read.plantings.find(({ id }) => id === project.recorded?.plantingId);
    // A planting changed between Sown and Planted no longer counts what the project does.
    if (planting?.amount !== undefined && planting.start === project.start) {
      view.recordedAmount = planting.amount;
    }
    const remaining = remainingAmount(project, planting, read.projects);
    if (remaining !== undefined) {
      view.remaining = remaining;
    }
    return view;
  });
}

/**
 * A garden's crop projects: what is planned in which space and when, and recording it as a
 * real planting. Live reads must be called in an injection context; they stay idle while a
 * parameter returns `undefined` and follow midnight. Commands take IDs their caller
 * generated, so a retry never writes twice.
 */
@Service()
export class CropProjectService {
  private readonly persistence = inject(CropProjectPersistence);
  private readonly clock = inject(CLOCK);
  private readonly today = inject(Today);

  /** Live projects of a garden, grouped as on Tasks, with their status for today. */
  projects(gardenId: () => HortinisUuid | undefined): ProjectsRead<GardenProjects> {
    return this.read(gardenId, (read, today) => groupProjects(views(read, today), today));
  }

  /** Live project of a garden with its status for today; `null` once it is gone. */
  project(
    gardenId: () => HortinisUuid | undefined,
    projectId: () => HortinisUuid | undefined,
  ): ProjectsRead<ProjectView | null> {
    return this.read(gardenId, (read, today) => {
      const id = projectId();
      return id === undefined
        ? undefined
        : (views(read, today).find(({ project }) => project.id === id) ?? null);
    });
  }

  /** Live "Planned here" of a space for the walk: projects not done whose window started. */
  plannedHere(
    gardenId: () => HortinisUuid | undefined,
    spaceId: () => HortinisUuid | undefined,
  ): ProjectsRead<ProjectView[]> {
    return this.read(gardenId, (read, today) => {
      const space = spaceId();
      if (space === undefined) {
        return undefined;
      }
      const shown = groupProjects(views(read, today), today).groups;
      return plannedHere([...shown.overdue, ...shown.today], space);
    });
  }

  /** Plans a crop. */
  async create(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: CropProjectInput,
  ): Promise<CommandResult<CropProjectFailure, CropProject>> {
    const checked = this.check(input);
    if (!checked.ok) {
      return checked;
    }
    return this.run(() => this.persistence.create(gardenId, id, checked.value));
  }

  /**
   * The project that plans what is left of a recorded one: a plain read, for the message after
   * undoing the recording.
   */
  remainderProject(gardenId: HortinisUuid, id: HortinisUuid): Promise<CropProject | undefined> {
    return this.persistence.remainderProject(gardenId, id);
  }

  /** The same from the planting the recording added: a plain read, before it is removed. */
  remainderOfPlanting(
    gardenId: HortinisUuid,
    plantingId: HortinisUuid,
  ): Promise<CropProject | undefined> {
    return this.persistence.remainderOfPlanting(gardenId, plantingId);
  }

  /** Changes a project not done. A changed window keeps the one it had as an earlier window. */
  async change(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    input: CropProjectInput,
  ): Promise<CommandResult<CropProjectFailure, CropProject>> {
    const checked = this.check(input);
    if (!checked.ok) {
      return checked;
    }
    return this.run(() => this.persistence.change(gardenId, id, checked.value, this.clock.today()));
  }

  /** Moves a project's window, keeping the one it had as an earlier window. */
  async reschedule(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    window: ProjectWindow | undefined,
  ): Promise<CommandResult<CropProjectFailure, CropProject>> {
    const problem = checkWindow(window?.start, window?.end);
    if (problem) {
      return { ok: false, failure: problem };
    }
    return this.run(() => this.persistence.reschedule(gardenId, id, window, this.clock.today()));
  }

  /** Deletes a project not yet recorded. A done project cannot be deleted. */
  async delete(
    gardenId: HortinisUuid,
    id: HortinisUuid,
  ): Promise<CommandResult<CropProjectFailure>> {
    try {
      await this.persistence.delete(gardenId, id);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /**
   * Records the sowing or planting on `day`, today or before: adds the planting with the ID
   * its form generated and the real amount, if given, and marks the project done. Recording
   * again returns the first planting.
   */
  async record(
    gardenId: HortinisUuid,
    id: HortinisUuid,
    plantingId: HortinisUuid,
    day: LocalDate,
    amount?: number,
  ): Promise<CommandResult<CropProjectFailure, Planting>> {
    if (amount !== undefined && !isAmount(amount)) {
      return { ok: false, failure: 'amount-invalid' };
    }
    if (day > this.clock.today()) {
      return { ok: false, failure: 'date-in-future' };
    }
    try {
      const { planting } = await this.persistence.record(gardenId, id, plantingId, day, amount);
      return { ok: true, value: planting };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  private read<T>(
    gardenId: () => HortinisUuid | undefined,
    derive: (read: GardenProjectRecords, today: LocalDate) => T | undefined,
  ): ProjectsRead<T> {
    const live: ResourceRef<GardenProjectRecords | undefined> = liveResource({
      params: () => gardenId(),
      query: (garden) => this.persistence.listGarden(garden),
    });
    const value = computed(() => {
      const read = live.hasValue() ? live.value() : undefined;
      return read && live.status() !== 'idle' ? derive(read, this.today.date()) : undefined;
    });
    return {
      value,
      status: live.status,
      error: live.error,
      hasValue: () => value() !== undefined,
      reload: () => live.reload(),
    };
  }

  private async run(
    write: () => Promise<CropProject>,
  ): Promise<CommandResult<CropProjectFailure, CropProject>> {
    try {
      return { ok: true, value: await write() };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  private check(input: CropProjectInput): CommandResult<CropProjectFailure, CropProjectInput> {
    const crop = cleanName(input.crop);
    if (!crop) {
      return { ok: false, failure: 'crop-blank' };
    }
    if (input.amount !== undefined && !isAmount(input.amount)) {
      return { ok: false, failure: 'amount-invalid' };
    }
    const problem = checkWindow(input.window?.start, input.window?.end);
    if (problem) {
      return { ok: false, failure: problem };
    }
    const checked: CropProjectInput = { ...input, crop };
    const variety = cleanName(input.variety);
    if (variety) {
      checked.variety = variety;
    } else {
      delete checked.variety;
    }
    return { ok: true, value: checked };
  }
}
