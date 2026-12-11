import { inject, Service } from '@angular/core';
import {
  type CatalogEntry,
  type CatalogRecordKind,
  CatalogImportError,
} from '../../features/catalog-preview/catalog-record';
import { generateUuidV7 } from '../../utils/uuid-v7';
import { HortinisDatabase } from '../hortinis-database';
import type { CatalogImage, CatalogSnapshot, CatalogSnapshotState } from './catalog-records';

const preview = 'preview';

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

  async activate(snapshot: CatalogSnapshot, signal: AbortSignal): Promise<void> {
    await this.writeSnapshot(signal, async () => {
      const state = await this.requireStage(snapshot.id);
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

  async withSubject<T>(
    snapshotId: string,
    subjectId: string,
    project: (
      entries: CatalogEntry[],
      get: (id: string) => Promise<CatalogEntry | undefined>,
    ) => Promise<T>,
  ): Promise<T | undefined> {
    return await this.database.transaction('r', this.state, this.records, async () => {
      if ((await this.state.get(preview))?.active?.id !== snapshotId) {
        return undefined;
      }
      const entries = await this.records
        .where('[snapshotId+subjectId]')
        .equals([snapshotId, subjectId])
        .toArray();
      return await project(entries, (id) => this.records.get([snapshotId, id]));
    });
  }

  /**
   * Reads records of the active snapshot in one transaction, by kind or by ID. `undefined`
   * when the snapshot is no longer active.
   */
  async withSnapshot<T>(
    snapshotId: string,
    project: (
      byKind: (kind: CatalogRecordKind) => Promise<CatalogEntry[]>,
      get: (id: string) => Promise<CatalogEntry | undefined>,
    ) => Promise<T>,
  ): Promise<T | undefined> {
    return await this.database.transaction('r', this.state, this.records, async () => {
      if ((await this.state.get(preview))?.active?.id !== snapshotId) {
        return undefined;
      }
      return await project(
        (kind) => this.byKind(snapshotId, kind),
        (id) => this.records.get([snapshotId, id]),
      );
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
