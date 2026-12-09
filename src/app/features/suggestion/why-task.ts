import { Component, computed, inject, input, type ResourceRef } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { Today } from '../../utils/today';
import { type PlantingTargetDetails } from '../activity';
import { type CatalogEvidence, type EvidenceCopy, type Suggestion } from '../suggestion';
import { plantingText } from '../planting/planting-form/planting-model';
import { EvidenceBlocks } from './evidence-blocks';
import { catalogChanged, plantingChanged, releaseOf } from './why-task.rule';

/** What Why this task shows for a task made from a suggestion. */
export interface TaskWhy {
  copy: EvidenceCopy;
  /** The planting as the copy was saved for: its space now, the crop and variety then. */
  target: PlantingTargetDetails;
  /** The installed catalog is another release than the copy's. */
  catalogChanged: boolean;
  /** The planting's crop or variety differs from the copy's. */
  plantingChanged: boolean;
}

/** Why this task from the live suggestion of a task and the live catalog evidence. */
export function taskWhy(
  suggestion: ResourceRef<Suggestion | undefined>,
  live: ResourceRef<CatalogEvidence | undefined>,
): TaskWhy | undefined {
  const current = suggestion.hasValue() ? suggestion.value() : undefined;
  const copy = current?.evidence;
  if (!current || !copy) {
    return undefined;
  }
  const evidence = live.hasValue() ? live.value() : undefined;
  const { kind, plantingId, spaceId, spaceName } = current.target;
  return {
    copy,
    target: { kind, plantingId, spaceId, spaceName, ...copy.planting },
    catalogChanged: catalogChanged(copy, evidence),
    plantingChanged: plantingChanged(copy, current.target),
  };
}

/**
 * Why this task: the evidence copy saved with a task made from a suggestion, never the
 * current catalog, named for the crop and variety it was saved for. A note says when the
 * planting or the catalog has changed since.
 */
@Component({
  imports: [EvidenceBlocks, MatIcon],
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
    const copy = this.why().copy;
    const date = dayText(copy.savedOn, dateLocale(this.language.language()), this.today());
    const release = releaseOf(copy.catalog);
    return release
      ? this.language.text('savedWithTask', { date, release })
      : this.language.text('savedWithTaskNoCatalog', { date });
  });
}
