import { Component, computed, inject, input, type ResourceRef } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { Today } from '../../utils/today';
import { type PlantingTargetDetails } from '../activity';
import { type CatalogEvidence, type EvidenceCopy, type Suggestion } from '../suggestion';
import { EvidenceBlocks } from './evidence-blocks';
import { catalogChanged, releaseOf } from './why-task.rule';

/** What Why this task shows for a task made from a suggestion. */
export interface TaskWhy {
  copy: EvidenceCopy;
  target: PlantingTargetDetails;
  changed: boolean;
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
  return { copy, target: current.target, changed: catalogChanged(copy, evidence) };
}

/**
 * Why this task: the evidence copy saved with a task made from a suggestion, never the
 * current catalog, with a note when the catalog has changed since.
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

  readonly copy = input.required<EvidenceCopy>();
  readonly target = input.required<PlantingTargetDetails>();
  readonly changed = input(false);

  /** "Saved with the task on 16 June, from catalog 2026.12.1-internal." */
  protected readonly savedNote = computed(() => {
    const copy = this.copy();
    const date = dayText(copy.savedOn, dateLocale(this.language.language()), this.today());
    const release = releaseOf(copy.catalog);
    return release
      ? this.language.text('savedWithTask', { date, release })
      : this.language.text('savedWithTaskNoCatalog', { date });
  });
}
