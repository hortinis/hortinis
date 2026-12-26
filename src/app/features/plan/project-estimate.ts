import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type CatalogYield, type EstimateBasis, type ProjectGoal } from '../crop-project';
import { type Estimate, type SeasonEstimate } from '../season-draft';
import { CatalogOrigin } from '../season/catalog-origin';
import { estimateSeason } from '../season/season-estimate.rule';
import {
  contextNotes,
  densityText,
  estimateText,
  type Note,
  rangeText,
  spacingNotes,
  spacingText,
} from '../season/season-text';
import { joinedText, shownText } from '../suggestion/catalog-text';
import { countText, goalText } from './project-text';

const timeBasisKeys: Readonly<Record<string, MessageKey>> = {
  'crop-cycle': 'yieldPerCropCycle',
  'production-year': 'yieldPerYear',
};

/** One step of the arithmetic: "Area:", "10 kg ÷ 5–8 kg/m²" and "1.3–2 m²". */
interface Calculation {
  label: MessageKey;
  text: string;
  result: string;
}

let nextId = 0;

/**
 * "How this is estimated" of a project planned by harvest or area, or of a crop of the season
 * draft, collapsed: the arithmetic, then the yield and spacing used with their growing context,
 * scope, source, review status and release, or why a figure is missing (ADR-0025). It reads the
 * evidence given only: a project's saved copy, or the active catalog's for a draft.
 */
@Component({
  imports: [CatalogOrigin, MatIcon, NgTemplateOutlet],
  selector: 'hortinis-project-estimate',
  styleUrl: './project-estimate.scss',
  templateUrl: './project-estimate.html',
})
export class ProjectEstimate {
  protected readonly language = inject(AppLanguage);

  /** What the gardener entered: a number of seeds or plants only in a season draft. */
  readonly goal = input.required<ProjectGoal | { kind: 'count'; amount: number }>();
  readonly evidence = input.required<EstimateBasis>();
  /** The project sows, so its plants are not the seeds to sow. */
  readonly sow = input(false);
  readonly cropName = input('');

  protected readonly id = `project-estimate-${nextId++}`;
  protected readonly open = signal(false);

  protected readonly yieldUsed = computed(() => {
    const used = this.evidence().yield;
    return used.kind === 'used' ? used.yield : undefined;
  });

  /** The catalog spacing used, chosen or the default; an own one has no source. */
  protected readonly spacing = computed(() => {
    const spacing = this.evidence().spacing;
    return spacing && spacing.source !== 'own' ? spacing.spacing : undefined;
  });

  protected readonly calculations = computed<Calculation[]>(() => {
    const goal = this.goal();
    const evidence = this.evidence();
    const { count, area, harvest } = estimateSeason(goal, evidence);
    const entered =
      goal.kind === 'count'
        ? countText(this.sow() ? 'sown' : 'planted', goal.amount, this.language)
        : goalText(goal, this.language);
    const areaText = area.kind === 'entered' ? entered : this.estimate('area', area);
    const yieldText = this.yieldUsed() && `${rangeText(this.yieldUsed()!, 2, this.language)} kg/m²`;
    const perArea =
      evidence.spacing &&
      this.language.text('plantsPerArea', { value: densityText(evidence.spacing, this.language) });
    const steps: Calculation[] = [];
    if (area.kind === 'estimated') {
      steps.push({
        label: 'estimateArea',
        text: `${entered} ÷ ${goal.kind === 'count' ? perArea : yieldText}`,
        result: areaText,
      });
    }
    if (count.kind === 'estimated') {
      steps.push({
        label: 'estimatePlants',
        text: `${areaText} × ${perArea}`,
        result: this.estimate('count', count),
      });
    }
    if (harvest.kind === 'estimated') {
      steps.push({
        label: 'estimateHarvest',
        text: `${areaText} × ${yieldText}`,
        result: this.estimate('harvest', harvest),
      });
    }
    return steps;
  });

  /** Why a figure is missing. */
  protected readonly missing = computed(() => {
    const { yield: used, spacing } = this.evidence();
    const crop = this.cropName();
    const reasons: string[] = [];
    if (used.kind === 'missing') {
      const key = {
        'no-yield': 'noYieldFor',
        'yield-not-used': 'yieldNotUsed',
        'several-yields': 'severalYields',
        'own-crop': 'estimateOwnCrop',
        'no-catalog': 'estimateNoCatalog',
      } as const;
      reasons.push(this.language.text(key[used.reason], { crop }));
    }
    if (!spacing) {
      reasons.push(
        this.language.text(
          this.goal().kind === 'count' ? 'spacingNotChosenArea' : 'spacingNotChosen',
        ),
      );
    }
    return reasons;
  });

  protected readonly yieldValue = computed(() => {
    const used = this.yieldUsed();
    return used && this.language.text('yieldPerArea', { value: rangeText(used, 2, this.language) });
  });

  protected readonly yieldNotes = computed<Note[]>(() => {
    const used = this.yieldUsed();
    return used ? this.notesOfYield(used) : [];
  });

  protected readonly spacingValue = computed(() => {
    const spacing = this.evidence().spacing;
    return spacing && spacingText(spacing, this.language);
  });

  protected readonly spacingNotes = computed<Note[]>(() => {
    const spacing = this.evidence().spacing;
    return spacing ? spacingNotes(spacing, this.language) : [];
  });

  /**
   * The note under a result that uses a yield. Only a catalog spacing from another source than
   * the yield's comes from other growing conditions.
   */
  protected readonly caution = computed<MessageKey | undefined>(() => {
    const used = this.yieldUsed();
    const spacing = this.spacing();
    if (!used) {
      return undefined;
    }
    const sourceOf = ({ source }: { source?: CatalogYield['source'] }) =>
      source?.url ?? source?.label;
    return spacing && (!sourceOf(used) || sourceOf(used) !== sourceOf(spacing))
      ? 'estimateMixed'
      : 'estimateYieldOnly';
  });

  private notesOfYield(used: CatalogYield): Note[] {
    const notes: Note[] = [];
    if (used.harvestedPart) {
      const { text: part, language } = shownText(used.harvestedPart, this.language);
      const text =
        used.massBasis === 'not-stated' ? part : this.language.text('yieldFreshWeight', { part });
      notes.push({
        value: {
          text: text.charAt(0).toLocaleUpperCase() + text.slice(1),
          ...(language ? { language } : {}),
        },
      });
    }
    if (used.massBasis === 'not-stated') {
      notes.push({ value: { text: this.language.text('yieldWeightNotStated') } });
    }
    if (used.timeBasis) {
      const key = timeBasisKeys[used.timeBasis];
      notes.push({ value: { text: key ? this.language.text(key) : used.timeBasis } });
    }
    if (used.places.length) {
      notes.push({ value: joinedText(used.places, this.language, ', ') });
    }
    return [...notes, ...contextNotes(used, used.notes, this.language)];
  }

  private estimate(kind: keyof SeasonEstimate, estimate: Estimate): string {
    return estimate.kind === 'estimated' ? estimateText(kind, estimate, this.language) : '';
  }
}
