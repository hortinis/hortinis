import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output, type TemplateRef } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { goalText } from '../plan/project-text';
import { ProjectEstimate } from '../plan/project-estimate';
import {
  type Estimate,
  type MissingReason,
  type SeasonEstimate,
  type SeasonFacts,
  type SeasonRow,
} from '../season-draft';
import { type Space } from '../space';
import { joinedText } from '../suggestion/catalog-text';
import { type EntryKind, type SeasonCropModel } from './season-crop-model';
import { spaceArea } from './season-draft.rule';
import { estimateBasis, estimateSeason } from './season-estimate.rule';
import {
  entryText,
  estimateText,
  seasonCountText,
  spaceAreaText,
  spacingText,
} from './season-text';

/** One of the three values: entered, estimated or without a number, with the reason. */
interface ResultLine {
  kind: EntryKind;
  label: MessageKey;
  state: Estimate['kind'];
  text: string;
  notes: string[];
}

const kinds: readonly EntryKind[] = ['count', 'area', 'harvest'];

/**
 * How much of a season crop: one entry as seeds or plants, an area or a harvest, the spacing
 * used, and the three values with "How this is estimated" (ADR-0025). A crop of the gardener's
 * own, or no catalog, leaves one number field, and a green manure its area.
 */
@Component({
  imports: [
    FormField,
    MatButton,
    MatButtonToggle,
    MatButtonToggleGroup,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    NgTemplateOutlet,
    ProjectEstimate,
  ],
  selector: 'hortinis-season-amount',
  styleUrl: './season-amount.scss',
  templateUrl: './season-amount.html',
})
export class SeasonAmount {
  protected readonly language = inject(AppLanguage);

  readonly fields = input.required<FieldTree<SeasonCropModel>>();
  /** The row as last saved or waiting to be: results never use a value with an error. */
  readonly row = input.required<SeasonRow>();
  readonly space = input<Space>();
  /** `undefined` while the catalog is read. */
  readonly facts = input<SeasonFacts>();
  readonly factsFailed = input(false);
  readonly cropName = input('');
  /** A green manure is planned by its area only. */
  readonly green = input(false);
  /** Hortinis filled the area in. */
  readonly filled = input(false);
  /** Where the value comes from, shown under its field. */
  readonly origin = input<TemplateRef<unknown>>();
  readonly chooseSpacing = output();

  protected readonly sow = computed(() => this.row().start === 'sown');
  /** What a number entered counts; both while Sow or Plant is not chosen. */
  protected readonly countWord = computed<MessageKey>(() => {
    const start = this.row().start;
    return !start ? 'countColumn' : start === 'sown' ? 'seedsWord' : 'plantsWord';
  });
  /** Nothing to estimate from: only a number can be entered. */
  protected readonly plain = computed(
    () =>
      this.row().crop.source === 'own' ||
      this.facts()?.status === 'no-catalog' ||
      this.factsFailed(),
  );
  protected readonly plainNote = computed(() => {
    const crop = this.cropName();
    if (this.facts()?.status === 'no-catalog') {
      return this.language.text('noCatalogAmount');
    }
    if (this.row().crop.source === 'own') {
      return crop && this.language.text('ownCropAmount', { crop });
    }
    return this.language.text('seasonFactsFailed');
  });
  /** An area or a harvest entered before the crop had nothing to estimate from. */
  protected readonly keptGoal = computed(() => {
    const entry = this.row().entry;
    if (!entry || entry.kind === 'count') {
      return undefined;
    }
    return entry.kind === 'whole-space'
      ? this.language.text('wholeSpace')
      : goalText(entry, this.language);
  });

  /** What a green manure had for an amount before it was one. */
  protected readonly keptOther = computed(() => {
    const row = this.row();
    return row.entry && row.entry.kind !== 'area' && row.entry.kind !== 'whole-space'
      ? entryText(row, this.space(), this.language)
      : undefined;
  });

  protected readonly heading = computed<MessageKey>(() =>
    this.green()
      ? 'greenAmount'
      : this.row().repeat
        ? this.row().start === 'planted'
          ? 'howMuchEachPlanting'
          : 'howMuchEachSowing'
        : 'howMuch',
  );
  protected readonly choices = computed(() =>
    kinds.map((kind) => ({
      kind,
      label: this.label(kind, true),
      chosen: this.fields().kind().value() === kind,
    })),
  );
  /** "4 × 60 seeds = 240 in total". */
  protected readonly total = computed(() => {
    const { entry, repeat, start } = this.row();
    return entry?.kind === 'count' && repeat
      ? this.language.text('totalAmount', {
          count: this.language.number(repeat.count),
          each: seasonCountText(start, entry.amount, this.language),
          total: this.language.number(repeat.count * entry.amount),
        })
      : undefined;
  });

  protected readonly area = computed(() => spaceAreaText(this.space(), this.language));

  protected readonly basis = computed(() => {
    const facts = this.facts();
    return facts && estimateBasis(this.row(), facts);
  });
  /** Sow or Plant would give a default spacing, and either would, or there is no other to choose. */
  private readonly needsStart = computed(() => {
    const facts = this.facts();
    if (this.row().start || facts?.status !== 'facts') {
      return false;
    }
    const methods = new Set(facts.defaults.map(({ method }) => method));
    return methods.size === 2 || (methods.size === 1 && !facts.spacings.length);
  });
  protected readonly spacing = computed(() => {
    const spacing = this.basis()?.spacing;
    const facts = this.facts();
    if (spacing) {
      return spacingText(spacing, this.language);
    }
    if (this.needsStart()) {
      return this.language.text('chooseStartFirst');
    }
    const count = facts?.status === 'facts' ? facts.spacings.length : 0;
    return count
      ? this.language.text('spacingNone', { count: this.language.number(count) })
      : this.language.text('noSpacingFor', { crop: this.cropName() });
  });
  protected readonly spacingNote = computed<MessageKey | undefined>(() => {
    const source = this.basis()?.spacing?.source;
    if (source === 'default') {
      return this.sow() ? 'defaultSpacingSown' : 'defaultSpacingPlanted';
    }
    return source === 'own' ? 'ownSpacing' : undefined;
  });

  /** Whether the shown field has an error, so the last results would not match it. */
  private readonly invalid = computed(() => {
    const fields = this.fields();
    return fields[fields.kind().value()]().invalid();
  });
  private readonly estimate = computed(() => {
    const entry = this.row().entry;
    const basis = this.basis();
    return entry && basis && !this.invalid()
      ? estimateSeason(entry, basis, spaceArea(this.space()))
      : undefined;
  });
  /** What "How this is estimated" explains: nothing while a whole space has no size. */
  protected readonly goal = computed(() => {
    const entry = this.row().entry;
    if (!entry || !this.estimate()) {
      return undefined;
    }
    if (entry.kind !== 'whole-space') {
      return entry;
    }
    const squareMetres = spaceArea(this.space());
    return squareMetres === undefined ? undefined : { kind: 'area' as const, squareMetres };
  });
  protected readonly lines = computed(() => {
    const estimate = this.estimate();
    return estimate ? kinds.map((kind) => this.line(kind, estimate)) : [];
  });

  protected fill(): void {
    const area = spaceArea(this.space());
    if (area !== undefined) {
      this.fields().whole().value.set(true);
      this.fields()
        .area()
        .value.set(
          new Intl.NumberFormat(this.language.language(), { useGrouping: false }).format(area),
        );
    }
  }

  /** A number typed for a crop without estimates replaces an area or a harvest. */
  protected typedCount(): void {
    this.fields().kind().value.set('count');
  }

  protected typedArea(): void {
    this.fields().whole().value.set(false);
    this.fields().kind().value.set('area');
  }

  private label(kind: EntryKind, entered: boolean): MessageKey {
    if (kind === 'count') {
      return entered ? this.countWord() : 'plantsWord';
    }
    return kind === 'area' ? 'areaWord' : 'harvestWord';
  }

  private line(kind: EntryKind, estimate: SeasonEstimate): ResultLine {
    const value = estimate[kind];
    return {
      kind,
      label: this.label(kind, value.kind === 'entered'),
      state: value.kind,
      text: this.valueText(kind, value, estimate),
      notes: this.notes(kind, estimate),
    };
  }

  private valueText(kind: EntryKind, value: Estimate, estimate: SeasonEstimate): string {
    switch (value.kind) {
      case 'entered':
        return kind === 'count'
          ? this.language.number(value.value)
          : goalText(
              kind === 'area'
                ? { kind, squareMetres: value.value }
                : { kind, kilograms: value.value },
              this.language,
            );
      case 'estimated': {
        const text = this.language.text('amountAbout', {
          amount: estimateText(kind, value, this.language),
        });
        return text.charAt(0).toLocaleUpperCase() + text.slice(1);
      }
      default:
        // Without a yield, the area says why; the plants that follow from it need not.
        return kind === 'count' && estimate.area.kind === 'missing'
          ? this.language.text('notEstimated')
          : this.reason(value.reason);
    }
  }

  private reason(reason: MissingReason): string {
    const crop = this.cropName();
    const facts = this.facts();
    switch (reason) {
      case 'no-yield':
        return this.language.text('noYieldLine', { crop });
      case 'yield-not-used':
        return this.language.text('yieldNotUsed');
      case 'several-yields':
        return this.language.text('severalYields', { crop });
      case 'no-spacing-chosen':
        if (this.needsStart()) {
          return this.language.text('chooseStartFirst');
        }
        return facts?.status === 'facts' && facts.spacings.length
          ? this.language.text('chooseSpacingFirst')
          : this.language.text('noSpacingFor', { crop });
      case 'space-not-on-plan':
        return this.language.text('needSpaceSize');
      default:
        return this.language.text('notEstimated');
    }
  }

  private notes(kind: EntryKind, estimate: SeasonEstimate): string[] {
    const { count, area, harvest } = estimate;
    const notes: string[] = [];
    const used = this.basis()?.yield;
    const fromYield =
      kind === 'harvest'
        ? harvest.kind === 'estimated'
        : kind === 'area' && harvest.kind === 'entered' && area.kind === 'estimated';
    if (fromYield && used?.kind === 'used' && used.yield.places.length) {
      const { text } = joinedText(used.yield.places, this.language, ', ');
      notes.push(this.language.text('yieldFrom', { place: text }));
    }
    if (kind === 'count' && count.kind === 'estimated' && this.sow()) {
      notes.push(this.language.text('plantsLeftGrowing'));
    }
    if (kind === 'area') {
      if (count.kind === 'entered' && area.kind === 'estimated' && this.sow()) {
        notes.push(this.language.text('everySeedPlant'));
      }
      const space = this.space();
      if (space) {
        const size = this.area();
        notes.push(
          size
            ? this.language.text('spaceArea', { space: space.name, area: size })
            : this.language.text('spaceAreaUnknown', { space: space.name }),
        );
      }
    }
    if (kind === 'harvest' && harvest.kind === 'entered' && area.kind === 'missing') {
      notes.push(this.language.text('harvestKept'));
    }
    return notes;
  }
}
