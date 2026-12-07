import { inject, resource, type ResourceRef, Service } from '@angular/core';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { liveResource } from '../../persistence/live-resource';
import { type CatalogNames } from '../planting';

/** A catalog crop or variety, named by its common names or its cultivar denomination. */
export interface CatalogSubject {
  subjectId: string;
  names: CatalogNames;
}

export interface CatalogCrop extends CatalogSubject {
  varieties: CatalogSubject[];
}

/** The crops a planting can be chosen from; with no catalog, only own names are possible. */
export type CropCatalogState =
  { status: 'none' } | { status: 'installed'; release: string; crops: CatalogCrop[] };

type Catalog = Awaited<ReturnType<CatalogPersistence['browse']>>;

/** Plant concept kinds a gardener plants. Crop-use groups and source scopes are not crops. */
const cropKinds = new Set([undefined, 'generic', 'growing-type']);

/**
 * Active generic and growing-type concepts with an English or French common name, each with
 * its active cultivars as varieties. A preferred common name wins over another common name.
 */
function toCropCatalog(catalog: Catalog): CropCatalogState {
  if (!catalog) {
    return { status: 'none' };
  }
  const preferred = new Map<string, CatalogNames>();
  const common = new Map<string, CatalogNames>();
  for (const { subjectId, record } of catalog.names) {
    const language = String(record['languageTag']).toLowerCase().split('-')[0];
    if (!subjectId || record['kind'] !== 'common' || (language !== 'en' && language !== 'fr')) {
      continue;
    }
    const names = record['preferred'] === true ? preferred : common;
    const known = names.get(subjectId) ?? {};
    known[language] ??= String(record['value']);
    names.set(subjectId, known);
  }

  const crops = new Map<string, CatalogCrop>();
  for (const { kind, record } of catalog.subjects) {
    if (
      kind !== 'plant-concept' ||
      record['status'] !== 'active' ||
      !cropKinds.has(record['kind'] as string | undefined)
    ) {
      continue;
    }
    const names = { ...common.get(record.id), ...preferred.get(record.id) };
    if (names.en || names.fr) {
      crops.set(record.id, { subjectId: record.id, names, varieties: [] });
    }
  }
  for (const { kind, record } of catalog.subjects) {
    const crop = crops.get(record['plantConceptId'] as string);
    const denomination = record['denomination'];
    if (
      kind === 'cultivar' &&
      record['status'] === 'active' &&
      crop &&
      typeof denomination === 'string'
    ) {
      // A cultivar denomination is the same in every language.
      crop.varieties.push({ subjectId: record.id, names: { en: denomination, fr: denomination } });
    }
  }
  return {
    status: 'installed',
    release: catalog.active.catalogVersion,
    crops: [...crops.values()],
  };
}

/** Crops of the installed plant catalog, for choosing a planting's crop and variety. */
@Service()
export class CropCatalog {
  private readonly persistence = inject(CatalogPersistence);

  /**
   * The crops of the active catalog snapshot. The snapshot pointer is live; the crops load
   * once per snapshot ID (ADR-0024). A failed read puts the resource in its error status.
   * Call in an injection context.
   */
  crops(): ResourceRef<CropCatalogState | undefined> {
    const snapshotId = liveResource({
      query: async () => (await this.persistence.activeSnapshot())?.id ?? null,
    });
    return resource({
      // Chaining passes the pointer's loading and error status on to the crops.
      params: ({ chain }) => chain(snapshotId),
      loader: async () => toCropCatalog(await this.persistence.browse()),
    });
  }
}
