import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, resource, type Signal, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { Device } from '../../utils/device';
import { type PlantName } from '../planting';
import { type CropCatalogState } from '../planting/crop-catalog';
import { displayName, searchNames } from '../planting/crop-search.rule';
import { CropKinds } from './crop-kinds';
import { countedText } from './season-text';

export interface CropPickerData {
  /** The crops of the installed catalog, live. */
  readonly catalog: Signal<CropCatalogState | undefined>;
  /** The catalog IDs of the crops already in the draft. */
  readonly inDraft: ReadonlySet<string>;
}

/** A crop to add to the draft. A green manure is always sown. */
export interface ChosenCrop {
  crop: PlantName;
  green: boolean;
}

export interface CropPickerResult {
  crops: ChosenCrop[];
  /** The gardener goes on to add one crop by its name. */
  byName?: true;
}

type Tab = 'crops' | 'green';

/**
 * Several crops of the catalog at once, from one list to search and tick, with the green manures
 * in a tab of their own. A search covers both and offers its text as an own name. Full screen on
 * a phone, a dialog on a larger screen.
 */
@Component({
  imports: [
    FormField,
    MatButton,
    MatCheckbox,
    MatDialogModule,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatSuffix,
    NgTemplateOutlet,
  ],
  selector: 'hortinis-crop-picker',
  styleUrl: './crop-picker.scss',
  templateUrl: './crop-picker.html',
})
export class CropPicker {
  protected readonly language = inject(AppLanguage);
  protected readonly wide = inject(Device).wide;
  private readonly data = inject<CropPickerData>(MAT_DIALOG_DATA);
  private readonly dialog = inject<MatDialogRef<CropPicker, CropPickerResult>>(MatDialogRef);
  private readonly cropKinds = inject(CropKinds);

  protected readonly search = form(signal(''));
  protected readonly query = computed(() => this.search().value().trim());
  protected readonly tab = signal<Tab>('crops');
  /** The IDs ticked, in the order they were. */
  private readonly ticked = signal<readonly string[]>([]);

  private readonly crops = computed(() => {
    const catalog = this.data.catalog();
    return catalog?.status === 'installed'
      ? catalog.crops.map(({ subjectId, names, description }) => ({
          subjectId,
          names,
          description,
          crop: { source: 'catalog', subjectId, release: catalog.release, names } as PlantName,
        }))
      : [];
  });
  /** Which crops are green manures or not planned: read once for the crops of a release. */
  private readonly kinds = resource({
    params: () => {
      const catalog = this.data.catalog();
      return catalog?.status === 'installed'
        ? { release: catalog.release, ids: catalog.crops.map(({ subjectId }) => subjectId).join() }
        : undefined;
    },
    loader: () => this.cropKinds.read(),
  });
  private readonly kindOf = (subjectId: string) =>
    this.kinds.hasValue() ? this.kinds.value().get(subjectId) : undefined;

  protected readonly items = computed(() => {
    const [query, language, ticked] = [this.query(), this.language.language(), this.ticked()];
    const wanted = this.tab() === 'green';
    return searchNames(this.crops(), query, language)
      .filter(({ subjectId }) => query || (this.kindOf(subjectId) === 'green-manure') === wanted)
      .map(({ subjectId, names, description }) => {
        const kind = this.kindOf(subjectId);
        const inDraft = this.data.inDraft.has(subjectId);
        return {
          id: subjectId,
          name: displayName(names, language),
          ticked: ticked.includes(subjectId),
          tags: [
            ...(inDraft ? [this.language.text('inTheDraft')] : []),
            ...(kind === 'lasting' ? [this.language.text('yoursToPlan')] : []),
            ...(query && kind === 'green-manure' ? [this.language.text('greenManure')] : []),
          ],
          description: query || wanted ? description?.[language] : undefined,
        };
      });
  });
  protected readonly tabs = computed(() => {
    const green = this.crops().filter(({ subjectId }) => this.kindOf(subjectId) === 'green-manure');
    return [
      { tab: 'crops' as const, label: this.language.text('cropsTab') },
      {
        tab: 'green' as const,
        label: `${this.language.text('greenManures')}${green.length ? ` · ${green.length}` : ''}`,
      },
    ];
  });
  protected readonly count = computed(() => this.ticked().length);
  protected readonly chosenText = computed(() =>
    this.count() ? countedText(this.count(), 'chosenOne', 'chosenOther', this.language) : '',
  );
  protected readonly addText = computed(() =>
    countedText(this.count(), 'addCropsOne', 'addCropsOther', this.language),
  );
  protected readonly reading = computed(() => !this.data.catalog() || this.kinds.isLoading());

  protected tick(id: string, on: boolean): void {
    this.ticked.update((ids) => (on ? [...ids, id] : ids.filter((other) => other !== id)));
  }

  /** The arrow keys move between the two tabs. */
  protected moveTab(event: Event): void {
    event.preventDefault();
    const next: Tab = this.tab() === 'crops' ? 'green' : 'crops';
    this.tab.set(next);
    const tabs = (event.currentTarget as HTMLElement).parentElement;
    tabs?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  }

  /** An own name joins the crops ticked. */
  protected addOwn(): void {
    const name = this.query();
    this.dialog.close({
      crops: [...this.chosen(), { crop: { source: 'own', name }, green: false }],
    });
  }

  protected addByName(): void {
    this.dialog.close({ crops: this.chosen(), byName: true });
  }

  protected add(): void {
    this.dialog.close({ crops: this.chosen() });
  }

  private chosen(): ChosenCrop[] {
    return this.ticked().flatMap((id) => {
      const found = this.crops().find(({ subjectId }) => subjectId === id);
      return found ? [{ crop: found.crop, green: this.kindOf(id) === 'green-manure' }] : [];
    });
  }
}
