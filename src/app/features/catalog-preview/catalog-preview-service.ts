import { inject, Service } from '@angular/core';
import type { Language } from '../../localization/app-language';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { type CatalogArtifact, discoverySubjects } from './catalog-discovery';
import { matchesImageFormat } from './catalog-image-format.rule';
import { CatalogReferences } from './catalog-references';
import {
  type CatalogEntry,
  CatalogImportError,
  type CatalogRecord,
  object,
  strings,
} from './catalog-record';
import {
  type CatalogFile,
  catalogEntries,
  readVerifiedFile,
  verifyCatalogFiles,
  verifyImageIndex,
} from './catalog-release';
import { reviewSubjectIds } from './catalog-yield-spacing-review';

const batchBytes = 2 * 1024 * 1024;
// Each batch reads the state row, which holds the active catalog's review document of 8 MB: with 100
// records a batch, replacing a catalog took twice as long.
const batchEntries = 1000;

/**
 * The files of a folder the gardener picked, by their path inside it. The browser puts the name of
 * the folder first.
 */
export function folderFiles(files: readonly File[]): Map<string, CatalogFile> {
  const byPath = new Map<string, CatalogFile>();
  for (const file of files) {
    const relative = file.webkitRelativePath;
    const path = relative.slice(relative.indexOf('/') + 1);
    if (byPath.has(path)) {
      throw new CatalogImportError('catalogDuplicateFile');
    }
    byPath.set(path, file);
  }
  return byPath;
}

@Service()
export class CatalogPreviewService {
  private readonly persistence = inject(CatalogPersistence);

  /**
   * Checks the files of a release and puts it in use, keeping the active one as the previous one.
   * With `keepInstalled`, a release that is active or previous by then changes nothing.
   */
  async import(
    files: readonly CatalogFile[],
    signal: AbortSignal,
    keepInstalled = false,
  ): Promise<void> {
    const { manifest, selected, discovery, imageIndex, yieldSpacingReview } =
      await verifyCatalogFiles(files, signal);
    signal.throwIfAborted();
    const stage = await this.persistence.begin();

    try {
      const references = new CatalogReferences();
      let batch: CatalogEntry[] = [];
      let bytes = 0;
      let count = 0;
      let subjects = 0;
      for await (const { entry, bytes: entryBytes } of catalogEntries(selected, signal)) {
        references.add(entry);
        if (batch.length && (bytes + entryBytes > batchBytes || batch.length >= batchEntries)) {
          await this.persistence.append(stage, batch);
          batch = [];
          bytes = 0;
        }
        batch.push(entry);
        bytes += entryBytes;
        count++;
        if (entry.kind === 'plant-concept') {
          subjects++;
        }
      }
      if (!subjects) {
        throw new CatalogImportError('catalogEmpty');
      }
      if (batch.length) {
        await this.persistence.append(stage, batch);
      }
      signal.throwIfAborted();
      references.validate();
      const { schemaVersion, catalogVersion, profile, generatedAt } = manifest;
      if (discovery) {
        references.validateDiscovery(discoverySubjects(discovery));
      }
      if (yieldSpacingReview) {
        references.validateReviewSubjects(reviewSubjectIds(yieldSpacingReview));
      }
      await this.persistence.activate(
        {
          id: stage,
          schemaVersion,
          catalogVersion,
          profile,
          generatedAt,
          recordCount: count,
          discovery,
          imageIndex,
          yieldSpacingReview,
        },
        signal,
        keepInstalled,
      );
    } catch (error) {
      // If storage is unavailable, the next import replaces the inaccessible stage.
      await this.persistence.discard(stage).catch(() => undefined);
      throw error;
    }
  }

  /** The active snapshot's image index and photos, each once; `undefined` when it names none. */
  async imageFiles(): Promise<{ snapshotId: string; files: CatalogArtifact[] } | undefined> {
    const active = await this.persistence.activeSnapshot();
    if (!active?.discovery || !active.imageIndex) {
      return undefined;
    }
    const photos = new Map(active.discovery.photoPlacements.map((photo) => [photo.path, photo]));
    return { snapshotId: active.id, files: [active.imageIndex, ...photos.values()] };
  }

  /** Checks and stores the photos of a snapshot. `files` holds the image pack's files by path. */
  async installImages(
    snapshotId: string,
    files: ReadonlyMap<string, CatalogFile>,
    signal: AbortSignal,
  ): Promise<void> {
    const active = await this.persistence.activeSnapshot();
    if (active?.id !== snapshotId) {
      throw new CatalogImportError('catalogImageSnapshotChanged');
    }
    if (!active.discovery || !active.imageIndex) {
      throw new CatalogImportError('catalogInvalidImageIndex');
    }

    const requireFile = (path: string) => {
      const file = files.get(path);
      if (!file) {
        throw new CatalogImportError('catalogRequiredFileMissing', { path });
      }
      return file;
    };
    await verifyImageIndex(
      active.imageIndex,
      requireFile(active.imageIndex.path),
      active.catalogVersion,
      active.discovery,
      signal,
    );

    const images = new Map<string, Blob>();
    for (const photo of active.discovery.photoPlacements) {
      if (images.has(photo.sha256)) {
        continue;
      }
      const bytes = await readVerifiedFile(photo, requireFile(photo.path), photo.byteSize, signal);
      if (!matchesImageFormat(bytes, photo.mediaType)) {
        throw new CatalogImportError('catalogInvalidImageFormat', { path: photo.path });
      }
      images.set(photo.sha256, new Blob([bytes], { type: photo.mediaType }));
    }
    await this.persistence.installImages(snapshotId, images, signal);
  }

  subjectImages(snapshotId: string, subjectId: string) {
    return this.persistence.subjectImages(snapshotId, subjectId);
  }

  rollback(): Promise<void> {
    return this.persistence.rollback();
  }

  async browse() {
    const catalog = await this.persistence.browse();
    if (!catalog) {
      return undefined;
    }
    const names = new Map<string, Partial<Record<Language, CatalogRecord>>>();
    for (const { subjectId, record } of catalog.names) {
      const language = String(record['languageTag']).toLowerCase().split('-')[0];
      if (!subjectId || (language !== 'en' && language !== 'fr')) {
        continue;
      }
      const options = names.get(subjectId) ?? {};
      const current = options[language];
      if (!current || (record['preferred'] === true && current['preferred'] !== true)) {
        options[language] = record;
        names.set(subjectId, options);
      }
    }
    const taxa = new Map(
      catalog.taxa.map(({ record }) => [record.id, record['scientificName'] as string]),
    );
    const subjects = catalog.subjects.map(({ kind, record }) => {
      const options = names.get(record.id);
      const fallback =
        (object(record['supplierAccession'])['label'] as string | undefined) ??
        taxa.get(record['taxonId'] as string) ??
        record.id;
      const label = (language: Language) => {
        if (typeof record['denomination'] === 'string') {
          return { text: record['denomination'], languageTag: undefined };
        }
        const name = options?.[language] ?? options?.en;
        return name
          ? { text: name['value'] as string, languageTag: name['languageTag'] as string }
          : { text: fallback, languageTag: undefined };
      };
      return {
        id: record.id,
        status: record['status'] as string,
        kind:
          kind === 'plant-concept' ? ((record['kind'] as string | undefined) ?? 'generic') : kind,
        labels: { en: label('en'), fr: label('fr') },
        parentId: (record['parentPlantConceptId'] ?? record['plantConceptId']) as
          string | undefined,
      };
    });
    return { active: catalog.active, previous: catalog.previous, subjects };
  }

  subject(snapshotId: string, subjectId: string) {
    return this.persistence.withSnapshot(snapshotId, async ({ bySubject, getMany }) => {
      const entries = await bySubject(subjectId);
      const pending = new Map<string, Promise<CatalogRecord | undefined>>();
      const record = (id: unknown) => {
        if (typeof id !== 'string') {
          return Promise.resolve(undefined);
        }
        let lookup = pending.get(id);
        if (!lookup) {
          lookup = getMany([id]).then((found) => found.get(id));
          pending.set(id, lookup);
        }
        return lookup;
      };
      const evidence = async (id: string) => {
        const item = (await record(id))!;
        const rights = object(item['rights']);
        const key = object(item['sourceRecordKey']);
        const sourceKey = item['sourceRecordKey'] ? object(key['source']) : item;
        const [source, licence, review] = await Promise.all([
          record(sourceKey['sourceId']),
          record(rights['licenceId']),
          record(rights['reviewId']),
        ]);
        return {
          id,
          source: source?.['name'],
          sourceId: sourceKey['sourceId'],
          sourceRecordId: key['recordId'] ?? item['sourceRecordId'],
          sourceReleaseId: sourceKey['sourceReleaseId'],
          sourceManifestId: sourceKey['sourceManifestId'],
          locator: item['locator'],
          normalization: item['normalization'],
          decision: rights['decision'],
          reason: rights['reason'],
          licence: licence?.['name'],
          licenceExpression: licence?.['expression'],
          notice: licence?.['requiredNotice'],
          reviewStatus: review?.['status'],
          reviewId: rights['reviewId'],
        };
      };
      const claims = entries.filter(
        ({ kind }) =>
          kind === 'plant-fact' || kind === 'cultivation-rule' || kind === 'relationship',
      );
      const identity = await record(subjectId);
      if (!identity) {
        return undefined;
      }
      const identityEvidence = Promise.all(strings(identity['evidenceReferenceIds']).map(evidence));
      const details = await Promise.all(
        claims.map(async ({ kind, record: claim }) => {
          const [context, review, provenance] = await Promise.all([
            record(claim['contextId']),
            record(claim['reviewId']),
            Promise.all(strings(claim['evidenceReferenceIds']).map(evidence)),
          ]);
          const scope = object(context?.['geographicScope']);
          const geography = await Promise.all(strings(scope['geographicContextIds']).map(record));
          return {
            id: claim.id,
            kind,
            title: claim['predicate'] ?? claim['action'] ?? claim['relation'],
            raw: claim,
            value: claim['value'] ?? claim['timing'] ?? claim['mechanism'],
            context,
            geography,
            geographyType: scope['type'],
            review: {
              id: review?.id,
              status: review?.['status'],
              confidence: review?.['confidence'] as number | undefined,
              notes: review?.['notes'],
            },
            provenance,
          };
        }),
      );
      return {
        identity,
        evidence: await identityEvidence,
        names: entries.filter(({ kind }) => kind === 'localized-name').map(({ record }) => record),
        claims: details,
      };
    });
  }
}
