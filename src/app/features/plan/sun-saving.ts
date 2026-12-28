import { inject, signal } from '@angular/core';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type SpaceSun } from '../space';
import { SpaceService } from '../space/space-service';

/**
 * Saves the sun of a space and counts each space's failed saves in a row, for `SunField`. Call
 * it in an injection context.
 */
export function sunSaving() {
  const spaces = inject(SpaceService);
  const failures = signal<Readonly<Record<string, number>>>({});
  return {
    failures: failures.asReadonly(),
    async save(
      gardenId: HortinisUuid,
      spaceId: HortinisUuid,
      sun: SpaceSun | undefined,
    ): Promise<void> {
      let ok: boolean;
      try {
        ok = (await spaces.setSun(gardenId, spaceId, sun)).ok;
      } catch {
        ok = false;
      }
      failures.update((all) => ({ ...all, [spaceId]: ok ? 0 : (all[spaceId] ?? 0) + 1 }));
    },
  };
}
