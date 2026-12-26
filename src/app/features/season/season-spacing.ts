import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { form, FormField, FormRoot, schema, validate } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type EstimateBasis } from '../crop-project';
import { type SeasonFacts, type SeasonRow, type SeasonSpacing } from '../season-draft';
import { type Space } from '../space';
import { CatalogOrigin } from './catalog-origin';
import { parsePositive } from './season-crop-model';
import { spaceArea } from './season-draft.rule';
import { estimateBasis, estimateSeason } from './season-estimate.rule';
import {
  densityText,
  entryText,
  mainEstimate,
  type Note,
  spacingNotes,
  spacingText,
} from './season-text';

export interface SeasonSpacingData {
  readonly row: SeasonRow;
  readonly space: Space | undefined;
  readonly facts: Extract<SeasonFacts, { status: 'facts' }>;
  readonly cropName: string;
}

/** The spacing chosen; `default` goes back to the catalog's, which is never stored. */
export type SpacingChoice = SeasonSpacing | 'default';

type Spacing = NonNullable<EstimateBasis['spacing']>;
type CatalogOption = Exclude<Spacing, { source: 'own' }>;

/** A spacing of the catalog with what it would mean for the amount entered. */
interface SpacingOption {
  key: string;
  spacing: CatalogOption;
  isDefault: boolean;
  text: string;
  density: string;
  result: string | undefined;
  notes: Note[];
}

/**
 * Every spacing of the catalog for a crop, as written, its default for Sow or Plant first, and
 * the gardener's own, each with its result for the amount entered. Cards full screen on a phone,
 * a comparison table on a larger screen. Closes with the choice.
 */
@Component({
  imports: [
    CatalogOrigin,
    FormField,
    FormRoot,
    MatButton,
    MatDialogModule,
    MatError,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    NgTemplateOutlet,
  ],
  selector: 'hortinis-season-spacing',
  styleUrl: './season-spacing.scss',
  templateUrl: './season-spacing.html',
})
export class SeasonSpacingDialog {
  protected readonly language = inject(AppLanguage);
  protected readonly wide = inject(Device).wide;
  protected readonly data = inject<SeasonSpacingData>(MAT_DIALOG_DATA);
  private readonly dialog = inject<MatDialogRef<SeasonSpacingDialog, SpacingChoice>>(MatDialogRef);

  private readonly standard = estimateBasis({ start: this.data.row.start }, this.data.facts)
    .spacing;
  protected readonly hasDefault = !!this.standard;
  protected readonly options = computed<SpacingOption[]>(() => {
    const spacings: CatalogOption[] = this.data.facts.spacings.map((spacing) => ({
      source: 'catalog',
      spacing,
    }));
    if (this.standard?.source === 'default') {
      spacings.unshift(this.standard);
    }
    return spacings.map((spacing) => ({
      key: spacing.source === 'default' ? 'default' : spacing.spacing.id,
      spacing,
      isDefault: spacing.source === 'default',
      text: spacingText(spacing, this.language),
      density: densityText(spacing, this.language),
      result: this.result(spacing),
      notes: spacingNotes(spacing, this.language).slice(spacing.source === 'default' ? 1 : 0),
    }));
  });

  private readonly model = signal(this.initialModel());
  protected readonly spacingForm = form(
    this.model,
    schema<{ choice: string; withinRow: string; betweenRows: string }>((spacing) => {
      for (const field of [spacing.withinRow, spacing.betweenRows]) {
        validate(field, ({ value, valueOf }) =>
          valueOf(spacing.choice) === 'own' && !parsePositive(value())
            ? { kind: 'spacing-invalid', message: this.language.text('decimalInvalid') }
            : undefined,
        );
      }
    }),
    {
      submission: {
        action: async () => {
          const choice = this.choice();
          if (choice) {
            this.dialog.close(choice);
          }
          return undefined;
        },
        onInvalid: () => {
          const { withinRow, betweenRows } = this.spacingForm;
          (withinRow().invalid() ? withinRow : betweenRows)().focusBoundControl();
        },
      },
    },
  );
  protected readonly chosen = computed(() => this.model().choice);

  /** The gardener's own spacing once both distances are numbers. */
  protected readonly own = computed<Extract<Spacing, { source: 'own' }> | undefined>(() => {
    const { withinRow, betweenRows } = this.model();
    const [inRow, between] = [parsePositive(withinRow), parsePositive(betweenRows)];
    return inRow && between ? { source: 'own', withinRow: inRow, betweenRows: between } : undefined;
  });
  protected readonly ownDensity = computed(() => {
    const own = this.own();
    return own && densityText(own, this.language);
  });
  protected readonly ownResult = computed(() => {
    const own = this.own();
    return own && this.result(own);
  });

  /** "6 plants", or nothing without an amount. */
  protected readonly amount = computed(() =>
    this.data.row.entry ? entryText(this.data.row, this.data.space, this.language) : undefined,
  );

  protected typedOwn(): void {
    this.model.update((model) => ({ ...model, choice: 'own' }));
  }

  private choice(): SpacingChoice | undefined {
    const { choice } = this.model();
    if (choice === 'default') {
      return choice;
    }
    return choice === 'own' ? this.own() : { source: 'catalog', id: choice };
  }

  private result(spacing: Spacing): string | undefined {
    const { row, space, facts } = this.data;
    return (
      row.entry &&
      mainEstimate(
        estimateSeason(row.entry, { ...estimateBasis(row, facts), spacing }, spaceArea(space)),
        this.language,
        row.entry.kind === 'count' ? 'area' : 'count',
      )
    );
  }

  private initialModel() {
    const { spacing } = estimateBasis(this.data.row, this.data.facts);
    const text = (value: number) =>
      new Intl.NumberFormat(this.language.language(), {
        maximumFractionDigits: 20,
        useGrouping: false,
      }).format(value);
    return {
      choice: spacing?.source === 'catalog' ? spacing.spacing.id : (spacing?.source ?? ''),
      withinRow: spacing?.source === 'own' ? text(spacing.withinRow) : '',
      betweenRows: spacing?.source === 'own' ? text(spacing.betweenRows) : '',
    };
  }
}
