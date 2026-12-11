import { Component, computed, inject, input, type ResourceRef } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { Today } from '../../utils/today';
import { type PlantingTargetDetails } from '../activity';
import { type CatalogEvidence, type EvidenceCopy, type Suggestion } from '../suggestion';
import { type ForecastEvaluation, type PrecautionCopy } from '../forecast';
import { longDay, shortDay, temperatureText } from '../forecast/forecast-text.rule';
import { FrostEvidence } from '../forecast/frost-evidence';
import { plantNameText } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import { type CatalogSnapshotRef } from './catalog-evidence';
import { EvidenceBlocks } from './evidence-blocks';
import {
  catalogChanged,
  forecastReplaced,
  plantingChanged,
  precautionCatalogChanged,
  releaseOf,
} from './why-task.rule';

/** What Why this task shows: for a task made from a suggestion or from the forecast. */
export type TaskWhy = SuggestionWhy | ForecastWhy;

/** Why this task for a task made from a suggestion. */
export interface SuggestionWhy {
  kind: 'suggestion';
  copy: EvidenceCopy;
  /** The planting as the copy was saved for: its space now, the crop and variety then. */
  target: PlantingTargetDetails;
  /** The installed catalog is another release than the copy's. */
  catalogChanged: boolean;
  /** The planting's crop or variety differs from the copy's. */
  plantingChanged: boolean;
}

/** Why this task for a precaution task added from the forecast. */
export interface ForecastWhy {
  kind: 'forecast';
  copy: PrecautionCopy;
  /** The gardener has entered another forecast since. */
  forecastReplaced: boolean;
  /** Frost only: the installed catalog is another release than the copy's. */
  catalogChanged: boolean;
}

/** Why this task from the live suggestion of a task and the live catalog evidence. */
export function taskWhy(
  suggestion: ResourceRef<Suggestion | undefined>,
  live: ResourceRef<CatalogEvidence | undefined>,
): SuggestionWhy | undefined {
  const current = suggestion.hasValue() ? suggestion.value() : undefined;
  const copy = current?.evidence;
  if (!current || !copy) {
    return undefined;
  }
  const evidence = live.hasValue() ? live.value() : undefined;
  const { kind, plantingId, spaceId, spaceName } = current.target;
  return {
    kind: 'suggestion',
    copy,
    target: { kind, plantingId, spaceId, spaceName, ...copy.planting },
    catalogChanged: catalogChanged(copy, evidence),
    plantingChanged: plantingChanged(copy, current.target),
  };
}

/**
 * Why this task from a precaution task's saved copy, the garden's forecast now and the active
 * catalog snapshot (`null` with no catalog). Each is `undefined` while it is read.
 */
export function forecastWhy(
  copy: PrecautionCopy | undefined,
  evaluation: ForecastEvaluation | undefined,
  active: CatalogSnapshotRef | null | undefined,
): ForecastWhy | undefined {
  if (!copy) {
    return undefined;
  }
  const current =
    evaluation && evaluation.status !== 'no-forecast' ? evaluation.forecast : undefined;
  return {
    kind: 'forecast',
    copy,
    forecastReplaced: forecastReplaced(copy, current),
    catalogChanged: precautionCatalogChanged(
      copy,
      active === undefined ? undefined : (active?.release ?? null),
    ),
  };
}

/**
 * Why this task: the evidence copy saved with a task made from a suggestion, never the
 * current catalog, named for the crop and variety it was saved for. A note says when the
 * planting or the catalog has changed since.
 */
@Component({
  imports: [EvidenceBlocks, FrostEvidence, MatIcon],
  selector: 'hortinis-why-task',
  styleUrl: './why-task.scss',
  templateUrl: './why-task.html',
})
export class WhyTask {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly why = input.required<TaskWhy>();

  /** "This is the guidance saved for Carrot · Touchon." after the planting changed. */
  protected readonly plantingNote = computed(() =>
    this.language.text('plantingChanged', {
      name: plantingText(this.why().copy.planting, this.language.language()),
    }),
  );

  /** "Saved with the task on 16 June, from catalog 2026.12.1-internal." */
  protected readonly savedNote = computed(() => {
    const why = this.why();
    const date = dayText(why.copy.savedOn, dateLocale(this.language.language()), this.today());
    const release = why.kind === 'suggestion' ? releaseOf(why.copy.catalog) : why.copy.release;
    return release
      ? this.language.text('savedWithTask', { date, release })
      : this.language.text('savedWithTaskNoCatalog', { date });
  });

  /** The forecast as saved: "Wednesday 6 May · Low −2 °C · High 13 °C". */
  protected readonly forecastLine = computed(() => {
    const why = this.why();
    if (why.kind !== 'forecast') {
      return undefined;
    }
    const language = this.language.language();
    const { date, low, high, enteredOn } = why.copy.forecast;
    return {
      say: `${longDay(date, language)} · ${this.language.text('forecastLowHigh', {
        low: temperatureText(low, language),
        high: temperatureText(high, language),
      })}`,
      entered: this.language.text('forecastEnteredOn', { date: shortDay(enteredOn, language) }),
    };
  });

  /** Why a frost task's sensitivity was not known when it was added. */
  protected readonly notKnown = computed(() => {
    const why = this.why();
    const frost = why.kind === 'forecast' ? why.copy.frost : undefined;
    if (frost?.kind !== 'not-known' || why.kind !== 'forecast') {
      return undefined;
    }
    if (frost.reason === 'no-catalog') {
      return this.language.text('noCatalogGuidance');
    }
    const crop = plantNameText(why.copy.planting.crop, this.language.language()).text;
    return this.language.text(frost.reason === 'own-crop' ? 'frostOwnCrop' : 'frostNotSaid', {
      crop,
    });
  });
}
