import {
  afterNextRender,
  Component,
  effect,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatButtonToggle, MatButtonToggleGroup } from '@angular/material/button-toggle';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type SpaceSun } from '../space';

/** The name of each level of sun. */
export const sunKeys: Record<SpaceSun, MessageKey> = {
  'full-sun': 'fullSun',
  'partial-shade': 'partialShade',
  shade: 'shade',
};

/** How much sun a space gets: one of three levels, or not known. Clear takes the answer back. */
@Component({
  imports: [MatButton, MatButtonToggle, MatButtonToggleGroup, MatIcon],
  selector: 'hortinis-sun-field',
  styleUrl: './sun-field.scss',
  templateUrl: './sun-field.html',
})
export class SunField {
  protected readonly language = inject(AppLanguage);
  private readonly injector = inject(Injector);

  /** The name of the space. */
  readonly space = input.required<string>();
  /** What the heading says: "Sun (optional)", or the name of the space in a list of them. */
  readonly heading = input<'sun' | 'space'>('sun');
  readonly sun = input<SpaceSun | undefined>();
  /** The saves that failed in a row; each new one shows the saved sun again. */
  readonly failures = input(0);
  readonly sunChange = output<SpaceSun | undefined>();

  /**
   * The choice, shown at once while it is saved. It stays until the saved sun changes, a save
   * fails or another space is shown; a save that succeeds alone does not reset it.
   */
  protected readonly shown = linkedSignal<
    { space: string; sun: SpaceSun | undefined; failures: number },
    SpaceSun | undefined
  >({
    source: () => ({ space: this.space(), sun: this.sun(), failures: this.failures() }),
    computation: (now, before) =>
      before &&
      before.source.space === now.space &&
      before.source.sun === now.sun &&
      before.source.failures >= now.failures
        ? before.value
        : now.sun,
  });
  protected readonly choices: { sun: SpaceSun; key: MessageKey; icon: string }[] = [
    { sun: 'full-sun', key: 'fullSun', icon: 'hortinis:sun' },
    { sun: 'partial-shade', key: 'partialShade', icon: 'hortinis:sun-half' },
    { sun: 'shade', key: 'shade', icon: 'hortinis:shade' },
  ];
  private readonly group = viewChild.required(MatButtonToggleGroup);
  private readonly toggles = viewChildren(MatButtonToggle);

  constructor() {
    // A save can fail before the choice was rendered: the bound value then never changes, so the
    // group is told to show the saved sun again.
    effect(() => {
      if (this.failures()) {
        untracked(() => (this.group().value = this.shown() ?? null));
      }
    });
  }

  protected choose(sun: SpaceSun): void {
    this.shown.set(sun);
    this.sunChange.emit(sun);
  }

  /** Clear goes away, so focus moves to the first choice. */
  protected clear(): void {
    this.shown.set(undefined);
    this.sunChange.emit(undefined);
    afterNextRender(() => this.toggles()[0]?.focus(), { injector: this.injector });
  }
}
