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

  readonly current = computed(() =>
    rememberedOrFirst(this.gardens.value() ?? [], this.storedId.value() ?? null),
  );
}
