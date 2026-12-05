import { computed, inject, Service } from '@angular/core';
import { SpaceService } from '../space/space-service';
import { rememberedOrFirst } from '../walk/walk-stop.rule';
import { GardenService } from './garden-service';

/**
 * The enabled gardens and the current one: the stored current garden while it is enabled,
 * otherwise the first enabled garden in creation order. Walk URLs store the garden they show,
 * so the shell's garden switcher and the walk page agree.
 */
@Service()
export class CurrentGarden {
  readonly gardens = inject(GardenService).enabledGardens();
  private readonly storedId = inject(SpaceService).currentGardenId();

  /** The enabled gardens, or `undefined` while they load or after a failed read. */
  readonly list = computed(() => (this.gardens.hasValue() ? this.gardens.value() : undefined));

  readonly current = computed(() =>
    rememberedOrFirst(this.list() ?? [], this.storedId.hasValue() ? this.storedId.value() : null),
  );
}
