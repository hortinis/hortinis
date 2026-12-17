import { Component, inject, signal } from '@angular/core';
import { type FieldTree, FormField, FormRoot, form } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type GardenSize as Size } from '../garden';
import { GardenService } from '../garden/garden-service';
import { drawnSpaces, type PlanSpace } from './garden-plan';
import { metresText, parseMetres } from './metres.rule';
import { checkGardenSize, type DrawnSpace, type SizeField } from './plan-geometry.rule';

/** The two size fields as typed. */
export interface SizeTexts {
  width: string;
  length: string;
}

/**
 * Reads the typed size: the size in metres, or a message for each field in error, naming the
 * drawn spaces a smaller size would leave outside.
 */
export function readSize(
  language: AppLanguage,
  texts: SizeTexts,
  drawn: readonly DrawnSpace[],
): { size: Size } | { errors: { field: SizeField; message: string }[] } {
  const errors: { field: SizeField; message: string }[] = [];
  const values: Partial<Size> = {};
  for (const field of ['width', 'length'] as const) {
    const value = parseMetres(texts[field]);
    if (value === undefined) {
      errors.push({ field, message: language.text('sizeNotANumber') });
    } else if (value === null || Math.round(value * 100) <= 0) {
      const key = field === 'width' ? 'sizeWidthEmpty' : 'sizeLengthEmpty';
      errors.push({ field, message: language.text(key) });
    } else {
      values[field] = value;
    }
  }
  // A field in error is checked as if it were huge, so the other one still names its spaces.
  const huge = 1e6;
  const size = { width: values.width ?? huge, length: values.length ?? huge };
  for (const problem of checkGardenSize(size, drawn)) {
    if (problem.kind !== 'too-small' || values[problem.field] === undefined) {
      continue;
    }
    const lang = language.language();
    const names = new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(
      problem.spaces.map(({ name }) => name),
    );
    const plural = problem.spaces.length > 1;
    const key =
      problem.field === 'width'
        ? plural
          ? 'shrinkWidthOther'
          : 'shrinkWidthOne'
        : plural
          ? 'shrinkLengthOther'
          : 'shrinkLengthOne';
    const value = language.text('metres', { value: metresText(problem.minimum, lang) });
    errors.push({ field: problem.field, message: language.text(key, { spaces: names, value }) });
  }
  // Width comes first, so focus goes to the first field in error.
  errors.sort((a, b) => (a.field === b.field ? 0 : a.field === 'width' ? -1 : 1));
  return errors.length ? { errors } : { size: { width: size.width, length: size.length } };
}

export interface GardenSizeData {
  readonly gardenId: HortinisUuid;
  readonly gardenName: string;
  readonly size?: Size;
  readonly spaces: readonly PlanSpace[];
}

/** `saved` once the size is saved. */
export type GardenSizeResult = 'saved' | undefined;

/**
 * Garden size: width left to right and length top to bottom, in metres with a point or a
 * comma. A short sheet on a phone, a small dialog on a larger screen. A size that would leave
 * a drawn space outside is refused and names it.
 */
@Component({
  imports: [
    FormField,
    FormRoot,
    MatButton,
    MatDialogModule,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
  ],
  selector: 'hortinis-garden-size',
  styleUrl: './garden-size.scss',
  templateUrl: './garden-size.html',
})
export class GardenSize {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<GardenSizeData>(MAT_DIALOG_DATA);

  private readonly dialog = inject<MatDialogRef<GardenSize, GardenSizeResult>>(MatDialogRef);
  private readonly service = inject(GardenService);

  protected readonly failed = signal(false);
  /** A save is under way; a second tap waits for it. */
  private saving = false;

  private readonly model = signal<SizeTexts>({
    width: this.data.size ? metresText(this.data.size.width, this.language.language()) : '',
    length: this.data.size ? metresText(this.data.size.length, this.language.language()) : '',
  });
  protected readonly sizeForm = form(this.model, {
    submission: { action: async (fields) => this.submit(fields) },
  });

  private async submit(fields: FieldTree<SizeTexts>) {
    if (this.saving) {
      return undefined;
    }
    this.failed.set(false);
    const read = readSize(this.language, this.model(), drawnSpaces(this.data.spaces));
    if ('errors' in read) {
      const first = read.errors[0];
      if (first) {
        fields[first.field]().focusBoundControl();
      }
      return read.errors.map(({ field, message }) => ({
        kind: 'size',
        message,
        fieldTree: fields[field],
      }));
    }
    this.saving = true;
    // Escape and the backdrop wait while the size is written.
    this.dialog.disableClose = true;
    try {
      const result = await this.service.setSize(this.data.gardenId, read.size);
      if (result.ok) {
        this.dialog.close('saved');
        return undefined;
      }
      this.failed.set(true);
    } catch {
      this.failed.set(true);
    } finally {
      this.saving = false;
      this.dialog.disableClose = false;
    }
    return undefined;
  }
}
