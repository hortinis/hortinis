import { inject, Service } from '@angular/core';
import {
  type CatalogEntry,
  type CatalogRecord,
  type CatalogRecordKind,
  CatalogImportError,
} from '../../features/catalog-preview/catalog-record';
import type { InstalledCatalog } from '../../features/catalog-preview/catalog-server.rule';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { HortinisDatabase } from '../hortinis-database';
import type { CatalogImage, CatalogSnapshot, CatalogSnapshotState } from './catalog-records';

const preview = 'preview';

function toInstalled(snapshot: CatalogSnapshot): InstalledCatalog {
  const { id, catalogVersion, discovery, imageIndex, imagesInstalled } = snapshot;
  const photos = imagesInstalled ? 'installed' : discovery && imageIndex ? 'missing' : 'none';
  // A UUIDv7 starts with the time it was made, in milliseconds: here, when the import began.
  const installedAt = new Date(parseInt(id.replace('-', '').slice(0, 12), 16));
  return { id, version: catalogVersion, installedAt, photos };
}

/** Reads the records of one snapshot, inside one transaction. */
export interface CatalogReader {
  byKind(kind: CatalogRecordKind): Promise<CatalogEntry[]>;
  bySubject(subjectId: string): Promise<CatalogEntry[]>;
  /**
   * Records by ID, requested together and each once: some reviews are over 1 MB and shared by
   * many facts. One that is not in the snapshot is missing from the map.
   */
  getMany(ids: Iterable<string>): Promise<Map<string, CatalogRecord>>;
}

@Service()
export class CatalogPersistence {
  private readonly database = inject(HortinisDatabase);
  private readonly state = this.database.catalogState;
  private readonly records = this.database.catalogRecords;
  private readonly images = this.database.catalogImages;

  async begin(): Promise<string> {
    const id = generateUuidV7();
    await this.database.transaction('rw', this.state, this.records, async () => {
      const state = await this.state.get(preview);
      if (state?.stagingId) {
        await this.deleteSnapshot(state.stagingId);
      }
      await this.state.put({ ...state, id: preview, stagingId: id });
    });
    return id;
  }

  async append(id: string, entries: CatalogEntry[]): Promise<void> {
    await this.database.transaction('rw', this.state, this.records, async () => {
      await this.requireStage(id);
      await this.records.bulkAdd(
        entries.map((entry) => ({ ...entry, id: entry.record.id, snapshotId: id })),
      );
    });
  }

  /**
   * Puts a stage in use and keeps the active snapshot as the previous one. With `keepInstalled`, it
   * removes the stage instead when its release is active or previous: another tab was first.
   */
  async activate(
    snapshot: CatalogSnapshot,
    signal: AbortSignal,
    keepInstalled = false,
  ): Promise<void> {
    await this.writeSnapshot(signal, async () => {
      const state = await this.requireStage(snapshot.id);
      const installed = [state.active, state.previous].some(
        (other) => other?.catalogVersion === snapshot.catalogVersion,
      );
      if (keepInstalled && installed) {
        await this.deleteSnapshot(snapshot.id);
        await this.state.put({ ...state, stagingId: undefined });
        return;
      }
      if (state.previous) {
        await this.deleteSnapshot(state.previous.id);
        await this.images.where('snapshotId').equals(state.previous.id).delete();
      }
      await this.state.put({
        id: preview,
        active: snapshot,
        previous: state.active,
      });
    });
  }

  async installImages(
    snapshotId: string,
    images: Map<string, Blob>,
    signal: AbortSignal,
  ): Promise<void> {
    await this.writeSnapshot(signal, async () => {
      const state = await this.state.get(preview);
      if (state?.active?.id !== snapshotId) {
        throw new CatalogImportError('catalogImageSnapshotChanged');
      }
      const entries: CatalogImage[] = Array.from(images, ([sha256, blob]) => ({
        snapshotId,
        sha256,
        blob,
      }));
      await this.images.bulkPut(entries);
      await this.state.put({ ...state, active: { ...state.active, imagesInstalled: true } });
    });
  }

  async activeSnapshot(): Promise<CatalogSnapshot | undefined> {
    return (await this.state.get(preview))?.active;
  }

  /** The catalogs on this device, without their content. */
  async installed(): Promise<{ active?: InstalledCatalog; previous?: InstalledCatalog }> {
    const state = await this.state.get(preview);
    return {
      active: state?.active && toInstalled(state.active),
      previous: state?.previous && toInstalled(state.previous),
    };
  }

  async subjectImages(snapshotId: string, subjectId: string): Promise<CatalogImage[]> {
    return await this.database.transaction('r', this.state, this.images, async () => {
      const active = await this.activeSnapshot();
      if (active?.id !== snapshotId || !active.imagesInstalled) {
        return [];
      }
      const hashes = new Set(
        active.discovery?.photoPlacements
          .filter(({ subject }) => subject.id === subjectId)
          .map(({ sha256 }) => sha256),
      );
      const images = await this.images.bulkGet(Array.from(hashes, (hash) => [snapshotId, hash]));
      return images.filter((image) => image !== undefined);
    });
  }

  private async writeSnapshot(signal: AbortSignal, write: () => Promise<void>): Promise<void> {
    let abortTransaction: (() => void) | undefined;
    try {
      await this.database.transaction(
        'rw',
        this.state,
        this.records,
        this.images,
        async (transaction) => {
          signal.throwIfAborted();
          abortTransaction = () => {
            if (transaction.active) {
              transaction.abort();
            }
          };
          signal.addEventListener('abort', abortTransaction, { once: true });
          await write();
        },
      );
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    } finally {
      if (abortTransaction) {
        signal.removeEventListener('abort', abortTransaction);
      }
    }
  }

  async discard(id: string): Promise<void> {
    await this.database.transaction('rw', this.state, this.records, async () => {
      const state = await this.state.get(preview);
      if (state?.stagingId === id) {
        await this.deleteSnapshot(id);
        await this.state.put({ ...state, stagingId: undefined });
      }
    });
  }

  async rollback(): Promise<void> {
    await this.database.transaction('rw', this.state, async () => {
      const state = await this.state.get(preview);
      if (state?.previous) {
        await this.state.put({ ...state, active: state.previous, previous: state.active });
      }
    });
  }

  async browse() {
    return await this.database.transaction('r', this.state, this.records, async () => {
      const state = await this.state.get(preview);
      if (!state?.active) {
        return undefined;
      }
      const id = state.active.id;
      const [plants, cultivars, groups, names, taxa] = await Promise.all([
        this.byKind(id, 'plant-concept'),
        this.byKind(id, 'cultivar'),
        this.byKind(id, 'cultivar-group'),
        this.byKind(id, 'localized-name'),
        this.byKind(id, 'taxon'),
      ]);
      return {
        active: state.active,
        previous: state.previous,
        subjects: [...plants, ...cultivars, ...groups],
        names,
        taxa,
      };
    });
  }

  /**
   * Reads records of the active snapshot in one transaction. `undefined` when the snapshot is no
   * longer active.
   */
  async withSnapshot<T>(
    snapshotId: string,
    project: (read: CatalogReader) => Promise<T>,
  ): Promise<T | undefined> {
    return await this.database.transaction('r', this.state, this.records, async () => {
      if ((await this.state.get(preview))?.active?.id !== snapshotId) {
        return undefined;
      }
      return await project({
        byKind: (kind) => this.byKind(snapshotId, kind),
        bySubject: (subjectId) =>
          this.records.where('[snapshotId+subjectId]').equals([snapshotId, subjectId]).toArray(),
        getMany: async (ids) => {
          const keys = Array.from(new Set(ids), (id): [string, string] => [snapshotId, id]);
          const found = await this.records.bulkGet(keys);
          return new Map(found.flatMap((entry) => (entry ? [[entry.id, entry.record]] : [])));
        },
      });
    });
  }

  private byKind(snapshotId: string, kind: CatalogRecordKind) {
    return this.records.where('[snapshotId+kind]').equals([snapshotId, kind]).toArray();
  }

  private async requireStage(id: string): Promise<CatalogSnapshotState> {
    const state = await this.state.get(preview);
    if (state?.stagingId !== id) {
      throw new CatalogImportError('catalogStageReplaced');
    }
    return state;
  }

  private async deleteSnapshot(id: string): Promise<void> {
    await this.records.where('snapshotId').equals(id).delete();
  }
}
