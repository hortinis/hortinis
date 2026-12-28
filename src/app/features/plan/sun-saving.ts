import { inject, Service, signal } from '@angular/core';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type SpaceSun } from '../space';
import { SpaceService } from '../space/space-service';

/**
 * Saves the sun of a space and counts each space's failed saves in a row, for `SunField`. The
 * Plan page and its dialogs share it, so a save from one clears the failure shown in the other.
 */
@Service()
export class SunSaving {
  private readonly spaces = inject(SpaceService);
  private readonly counts = signal<Readonly<Record<string, number>>>({});
  readonly failures = this.counts.asReadonly();

  async save(
    gardenId: HortinisUuid,
    spaceId: HortinisUuid,
    sun: SpaceSun | undefined,
  ): Promise<void> {
    let ok: boolean;
    try {
      ok = (await this.spaces.setSun(gardenId, spaceId, sun)).ok;
    } catch {
      ok = false;
    }
    this.counts.update((all) => ({ ...all, [spaceId]: ok ? 0 : (all[spaceId] ?? 0) + 1 }));
  }

  /** Forgets earlier failures. The Plan page and each dialog start without any. */
  forget(): void {
    this.counts.set({});
  }
}
