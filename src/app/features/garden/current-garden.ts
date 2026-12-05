import { computed, inject, Service } from '@angular/core';
import { SpaceService } from '../space/space-service';
import { rememberedOrFirst } from '../walk/walk-stop.rule';
import { GardenService } from './garden-service';

/**
 * The enabled gardens and the stored current garden: the stored one while it is enabled,
 * otherwise the first enabled garden in creation order. The preference is shared by every tab,
 * so a walk page follows the garden in its URL instead; the shell does the same on walk routes.
 */
@Service()
export class CurrentGarden {
  readonly gardens = inject(GardenService).enabledGardens();
  private readonly storedId = inject(SpaceService).currentGardenId();

  /** Whether reading the gardens failed. */
  readonly failed = computed(() => !!this.gardens.error());

  /** The enabled gardens, or `undefined` while they load or after a failed read. */
  readonly list = computed(() => (this.gardens.hasValue() ? this.gardens.value() : undefined));

  readonly current = computed(() =>
    rememberedOrFirst(this.list() ?? [], this.storedId.hasValue() ? this.storedId.value() : null),
  );
}
