import {
  computed,
  inject,
  resource,
  type ResourceRef,
  type ResourceStatus,
  Service,
} from '@angular/core';
import {
  ForecastChanged,
  ForecastPersistence,
} from '../../persistence/features/forecast-persistence';
import { PlantingUnavailable } from '../../persistence/features/planting-persistence';
import { GardenUnavailable } from '../../persistence/features/space-persistence';
import { TaskUnavailable } from '../../persistence/features/task-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { type CommandResult } from '../../utils/command-result';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import {
  type Forecast,
  type ForecastEvaluation,
  type ForecastInput,
  type ForecastInputError,
  type FrostFacts,
  type PrecautionCopy,
  type Warning,
} from '../forecast';
import { CatalogEvidenceService } from '../suggestion/catalog-evidence';
import { type SuggestionRead } from '../suggestion/suggestion-service';
import {
  activeWarnings,
  classifyFrost,
  evaluateForecast,
  forecastExpired,
  gardenExample,
  precautionDue,
  precautionKey,
  validateForecast,
  warningThreshold,
} from './forecast.rule';

export type ForecastFailure =
  | ForecastInputError
  | 'garden-unavailable'
  | 'planting-unavailable'
  | 'task-unavailable'
  | 'forecast-expired'
  | 'forecast-changed'
  | 'warning-not-active'
  | 'planting-not-listed'
  | 'example';

/** A live read combined with the active catalog's frost facts, as views use a resource. */
export type ForecastRead<T> = SuggestionRead<T>;

/** The precaution task just added, or the one already added under the same key. */
export interface AddedPrecaution {
  taskId: HortinisUuid;
  precautionId: string;
  due: LocalDate;
}

/** Maps an expected persistence error to its failure; anything else is a bug and rethrown. */
function failureOf(error: unknown): ForecastFailure {
  if (error instanceof GardenUnavailable) {
    return 'garden-unavailable';
  }
  if (error instanceof PlantingUnavailable) {
    return 'planting-unavailable';
  }
  if (error instanceof TaskUnavailable) {
    return 'task-unavailable';
  }
  if (error instanceof ForecastChanged) {
    return 'forecast-changed';
  }
  throw error;
}

/**
 * A garden's manual forecast and the precaution tasks it leads to (ADR-0025). Hortinis
 * evaluates only the gardener's forecast, its own two thresholds and the catalog's
 * `frost_sensitivity`. Live reads must be called in an injection context; they stay idle
 * while a parameter returns `undefined`. Commands take IDs their caller generated, so a retry
 * never writes twice.
 */
@Service()
export class ForecastService {
  private readonly persistence = inject(ForecastPersistence);
  private readonly evidence = inject(CatalogEvidenceService);
  private readonly clock = inject(CLOCK);
  private readonly today = inject(Today);

  /** The active snapshot, live; `null` with no catalog. */
  private readonly snapshot = liveResource({ query: () => this.evidence.snapshot() });
  /** The active snapshot, equal by ID, `undefined` until read. */
  private readonly activeSnapshot = computed(
    () => (this.snapshot.hasValue() ? this.snapshot.value() : undefined),
    { equal: (a, b) => a === b || (!!a && !!b && a.id === b.id) },
  );
  /** The frost facts of the active snapshot, read once per snapshot ID (ADR-0024). */
  private readonly facts = resource({
    params: () => {
      const snapshot = this.activeSnapshot();
      return snapshot === undefined ? undefined : { snapshot };
    },
    loader: async ({ params: { snapshot } }) =>
      snapshot ? ((await this.evidence.frostFacts(snapshot)) ?? undefined) : null,
  });

  /** Live evaluation of a garden's forecast for today. It follows midnight. */
  evaluation(gardenId: () => HortinisUuid | undefined): ForecastRead<ForecastEvaluation> {
    const live = liveResource({
      params: () => gardenId(),
      query: (garden) => this.persistence.listGarden(garden),
    });
    return this.withFacts(live, (garden, facts, today) => evaluateForecast(garden, facts, today));
  }

  /**
   * Live evaluation of Hortinis's example, a frost tomorrow, against the garden's plantings.
   * It is never saved and shows no added task.
   */
  example(gardenId: () => HortinisUuid | undefined): ForecastRead<ForecastEvaluation> {
    const live = liveResource({
      params: () => gardenId(),
      query: async (garden) => ({ garden, read: await this.persistence.listGarden(garden) }),
    });
    return this.withFacts(live, ({ garden, read }, facts, today) =>
      evaluateForecast(
        { forecast: gardenExample(garden, today), plantings: read.plantings, precautions: [] },
        facts,
        today,
      ),
    );
  }

  /** Live saved copy of a precaution task; `undefined` for any other task. */
  taskPrecaution(
    gardenId: () => HortinisUuid | undefined,
    taskId: () => HortinisUuid | undefined,
  ): ResourceRef<PrecautionCopy | undefined> {
    return liveResource({
      params: () => {
        const garden = gardenId();
        const task = taskId();
        return garden && task ? { garden, task } : undefined;
      },
      query: ({ garden, task }) => this.persistence.forTask(garden, task),
    });
  }

  /** Replaces the garden's forecast with one entered today. */
  async saveForecast(
    gardenId: HortinisUuid,
    input: ForecastInput,
  ): Promise<CommandResult<ForecastFailure>> {
    const today = this.clock.today();
    const [error] = validateForecast(input, today);
    if (error) {
      return { ok: false, failure: error };
    }
    const forecast: Forecast = {
      gardenId,
      date: input.date as LocalDate,
      low: input.low as number,
      high: input.high as number,
      enteredOn: today,
      source: 'gardener',
    };
    try {
      await this.persistence.save(forecast);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /**
   * Adds the precaution task of a listed planting under an alert of the garden's current
   * forecast, titled `title`, with its saved copy. A taken key returns the task already
   * added.
   */
  async addPrecautionTask(
    forecast: Forecast,
    plantingId: HortinisUuid,
    warning: Warning,
    taskId: HortinisUuid,
    title: string,
  ): Promise<CommandResult<ForecastFailure, AddedPrecaution>> {
    if (forecast.source === 'example') {
      return { ok: false, failure: 'example' };
    }
    const today = this.clock.today();
    if (forecastExpired(forecast.date, today)) {
      return { ok: false, failure: 'forecast-expired' };
    }
    if (!activeWarnings(forecast.low, forecast.high).includes(warning)) {
      return { ok: false, failure: 'warning-not-active' };
    }
    const { plantings } = await this.persistence.listGarden(forecast.gardenId);
    const target = plantings.find((planting) => planting.plantingId === plantingId);
    if (!target) {
      return { ok: false, failure: 'planting-unavailable' };
    }
    const due = precautionDue(warning, forecast.date, today);
    const copy: PrecautionCopy = {
      warning,
      threshold: warningThreshold(warning),
      due,
      forecast: {
        date: forecast.date,
        low: forecast.low,
        high: forecast.high,
        enteredOn: forecast.enteredOn,
      },
      planting: { crop: target.crop, ...(target.variety ? { variety: target.variety } : {}) },
      savedOn: today,
    };
    if (warning === 'frost') {
      const facts = await this.readFacts();
      const frost = classifyFrost(target, facts);
      if (frost.kind === 'hardy') {
        return { ok: false, failure: 'planting-not-listed' };
      }
      copy.frost = frost;
      if (facts) {
        copy.release = facts.release;
      }
    }
    try {
      const added = await this.persistence.addTask({
        forecast,
        plantingId,
        warning,
        taskId,
        title: title.trim(),
        due,
        copy,
      });
      const precautionId = precautionKey(forecast.gardenId, plantingId, warning, forecast.date);
      return { ok: true, value: { taskId: added, precautionId, due } };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /** Undoes `addPrecautionTask`: deletes the open task and frees its key. */
  async undoAddPrecautionTask(
    gardenId: HortinisUuid,
    precautionId: string,
    taskId: HortinisUuid,
  ): Promise<CommandResult<ForecastFailure>> {
    try {
      await this.persistence.undoAdd(gardenId, precautionId, taskId);
      return { ok: true };
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }
  }

  /** A plain read of the active snapshot's frost facts, for commands. */
  private async readFacts(): Promise<FrostFacts | null> {
    for (;;) {
      const snapshot = await this.evidence.snapshot();
      if (!snapshot) {
        return null;
      }
      const facts = await this.evidence.frostFacts(snapshot);
      // `undefined` means another snapshot became active during the read: read it instead.
      if (facts) {
        return facts;
      }
    }
  }

  /**
   * Combines a live read with the frost facts once both are read. A catalog change shows the
   * read as loading until the new facts are read.
   */
  private withFacts<I, T>(
    live: ResourceRef<I | undefined>,
    derive: (inputs: I, facts: FrostFacts | null, today: LocalDate) => T,
  ): ForecastRead<T> {
    const facts = computed(() => {
      const value = this.facts.hasValue() ? this.facts.value() : undefined;
      return this.facts.status() === 'resolved' && value !== undefined ? { value } : undefined;
    });
    const status = computed<ResourceStatus>(() => {
      if (live.error() || this.snapshot.error() || this.facts.error()) {
        return 'error';
      }
      if (live.status() === 'idle') {
        return 'idle';
      }
      return live.status() === 'resolved' && facts() ? 'resolved' : 'loading';
    });
    const value = computed(() => {
      const read = facts();
      return status() === 'resolved' && live.hasValue() && read
        ? derive(live.value() as I, read.value, this.today.date())
        : undefined;
    });
    return {
      value,
      status,
      error: computed(() => live.error() ?? this.snapshot.error() ?? this.facts.error()),
      hasValue: () => value() !== undefined,
      reload: () => {
        for (const read of [live, this.snapshot, this.facts]) {
          if (read.error()) {
            read.reload();
          }
        }
      },
    };
  }
}
