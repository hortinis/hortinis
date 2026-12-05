import { Component, computed, inject, input, output } from '@angular/core';
import { MatDivider } from '@angular/material/divider';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { AppLanguage } from '../../../localization/app-language';
import { type Garden } from '../../garden';

/**
 * Opens a menu to switch to another enabled garden, create a garden or manage gardens. The
 * `card` look sits at the top of the drawer and sidebar; the `inline` look is the garden name
 * above the walk heading.
 */
@Component({
  imports: [MatDivider, MatIcon, MatMenu, MatMenuItem, MatMenuTrigger],
  selector: 'hortinis-garden-switcher',
  styleUrl: './garden-switcher.scss',
  templateUrl: './garden-switcher.html',
})
export class GardenSwitcher {
  protected readonly language = inject(AppLanguage);

  readonly gardens = input.required<readonly Garden[]>();
  readonly current = input.required<Garden | null>();
  readonly look = input<'card' | 'inline'>('card');

  readonly selectGarden = output<Garden>();
  readonly createGarden = output();
  readonly manageGardens = output();

  protected readonly others = computed(() =>
    this.gardens().filter((garden) => garden.id !== this.current()?.id),
  );
}
