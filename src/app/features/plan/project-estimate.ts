import { Component, computed, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import {
  type CatalogSpacing,
  type CatalogYield,
  type DefaultSpacing,
  type EstimateBasis,
  type ProjectGoal,
  type SpacingDistance,
  type ValueRange,
} from '../crop-project';
import { displayName } from '../planting/crop-search.rule';
import { type Estimate } from '../season-draft';
import { estimateSeason, plantsPerSquareMetre } from '../season/season-estimate.rule';
import { contextText, joinedText, type Shown, shownText } from '../suggestion/catalog-text';
import { goalText } from './project-text';

const settingKeys: Readonly<Record<string, MessageKey>> = {
  outdoor: 'contextOutdoor',
  indoor: 'contextIndoor',
  greenhouse: 'settingGreenhouse',
  'heated-greenhouse': 'contextHeatedGreenhouse',
  'unheated-cover': 'settingUnheatedCover',
  unspecified: 'settingUnspecified',
};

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

/** A note with its label, such as "Growing context:". */
interface Note {
  label?: MessageKey;
  value: Shown;
}

let nextId = 0;

/**
 * "How this is estimated" of a project planned by harvest or area, collapsed: the arithmetic,
 * then the saved yield and spacing with their growing context, scope, source, review status and
 * release, or why a figure is missing (ADR-0025). It reads the saved copy only.
 */
@Component({
  imports: [MatIcon, NgTemplateOutlet],
  selector: 'hortinis-project-estimate',
  styleUrl: './project-estimate.scss',
  templateUrl: './project-estimate.html',
})
export class ProjectEstimate {
  protected readonly language = inject(AppLanguage);

  readonly goal = input.required<ProjectGoal>();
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
    const areaText =
      area.kind === 'entered' ? goalText(goal, this.language) : this.estimate(area, 1, ' m²');
    const yieldText = this.yieldUsed() && `${this.range(this.yieldUsed()!, 2)} kg/m²`;
    const steps: Calculation[] = [];
    if (goal.kind === 'harvest' && areaText && yieldText) {
      steps.push({
        label: 'estimateArea',
        text: `${goalText(goal, this.language)} ÷ ${yieldText}`,
        result: areaText,
      });
    }
    const plants = this.estimate(count, 0);
    if (plants && evidence.spacing) {
      const density = plantsPerSquareMetre(evidence.spacing);
      const densityText = this.range(density, density.minimum < 10 ? 1 : 0);
      steps.push({
        label: 'estimatePlants',
        text: `${areaText} × ${this.language.text('plantsPerArea', { value: densityText })}`,
        result: plants,
      });
    }
    const kilograms = goal.kind === 'area' && this.estimate(harvest, 1, ' kg');
    if (kilograms) {
      steps.push({
        label: 'estimateHarvest',
        text: `${areaText} × ${yieldText}`,
        result: kilograms,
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
      reasons.push(this.language.text('spacingNotChosen'));
    }
    return reasons;
  });

  protected readonly yieldValue = computed(() => {
    const used = this.yieldUsed();
    return used && this.language.text('yieldPerArea', { value: this.range(used, 2) });
  });

  protected readonly yieldNotes = computed<Note[]>(() => {
    const used = this.yieldUsed();
    return used ? this.notesOfYield(used) : [];
  });

  protected readonly spacingValue = computed(() => {
    const spacing = this.evidence().spacing;
    if (!spacing) {
      return undefined;
    }
    if (spacing.source === 'own') {
      return this.language.text('spacingRows', {
        inRow: this.language.number(spacing.withinRow),
        between: this.language.number(spacing.betweenRows),
      });
    }
    const { withinRow, betweenRows } = spacing.spacing;
    const layout = spacing.source === 'catalog' ? spacing.spacing.layout : undefined;
    const inRow = this.distance(withinRow);
    const between = this.distance(betweenRows);
    return layout === 'block' && inRow === between
      ? this.language.text('spacingBlock', { inRow })
      : this.language.text('spacingRows', { inRow, between });
  });

  protected readonly spacingNotes = computed<Note[]>(() => {
    const spacing = this.evidence().spacing;
    switch (spacing?.source) {
      case 'catalog':
        return this.notesOfSpacing(spacing.spacing);
      case 'default': {
        const key =
          spacing.spacing.method === 'sown' ? 'defaultSpacingSown' : 'defaultSpacingPlanted';
        return [
          { value: { text: this.language.text(key) } },
          ...this.contextNotes(spacing.spacing, []),
        ];
      }
      default:
        return [];
    }
  });

  protected scope({ scope }: CatalogYield | CatalogSpacing | DefaultSpacing): string {
    return this.language.text(
      scope === 'variety' ? 'scopeVariety' : scope === 'crop' ? 'scopeCrop' : 'scopeBroaderCrop',
    );
  }

  protected subject({
    subjectNames,
    subjectId,
  }: CatalogYield | CatalogSpacing | DefaultSpacing): Shown {
    return displayName(subjectNames, this.language.language()) ?? { text: subjectId };
  }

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
    return [...notes, ...this.contextNotes(used, used.notes)];
  }

  private notesOfSpacing(spacing: CatalogSpacing): Note[] {
    const notes: Note[] = [];
    const add = (label: MessageKey | undefined, texts: CatalogSpacing['conditions']) => {
      if (texts.length) {
        notes.push({ ...(label ? { label } : {}), value: joinedText(texts, this.language) });
      }
    };
    if (spacing.setting) {
      const key = settingKeys[spacing.setting];
      notes.push({ value: { text: key ? this.language.text(key) : spacing.setting } });
    }
    add('appliesToLabel', spacing.applicability);
    add('whenLabel', spacing.conditions);
    add(undefined, spacing.guidance ? [spacing.guidance] : []);
    add('settingLabel', spacing.sourceSetting ? [spacing.sourceSetting] : []);
    add('qualificationLabel', spacing.qualifications);
    const reference = spacing.withinRow.reference ?? spacing.betweenRows.reference;
    add(undefined, reference ? [reference] : []);
    return [...notes, ...this.contextNotes(spacing, [])];
  }

  private contextNotes(
    { context }: CatalogYield | CatalogSpacing | DefaultSpacing,
    written: CatalogYield['notes'],
  ): Note[] {
    const known = contextText(context, this.language);
    return [
      ...(known ? [{ label: 'growingContextLabel', value: { text: known } } as const] : []),
      // The catalog's notes name their own subject, such as "Growing system: …".
      ...written.map((note) => ({ value: shownText(note, this.language) })),
    ];
  }

  private distance(distance: SpacingDistance): string {
    const text = this.range(distance, 1);
    return distance.approximate ? this.language.text('amountAbout', { amount: text }) : text;
  }

  private estimate(estimate: Estimate, digits: number, unit = ''): string {
    return estimate.kind === 'estimated' ? `${this.range(estimate, digits)}${unit}` : '';
  }

  /**
   * "1.3–2", or one figure when both ends round to the same; small areas keep two decimals. A
   * value that would round to 0 keeps its first digit instead: "0.3–1".
   */
  private range({ minimum, maximum }: ValueRange, digits: number): string {
    const number = (value: number) => {
      const decimals = digits && value < 0.1 ? 2 : digits;
      return new Intl.NumberFormat(
        this.language.language(),
        value > 0 && Number(value.toFixed(decimals)) === 0
          ? { maximumSignificantDigits: 1 }
          : { maximumFractionDigits: decimals },
      ).format(value);
    };
    const [from, to] = [number(minimum), number(maximum)];
    return from === to ? from : `${from}⁠–⁠${to}`;
  }
}
