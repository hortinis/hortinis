import {
  inject,
  resource,
  type ResourceRef,
  type ResourceStreamItem,
  Service,
  signal,
} from '@angular/core';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { liveResource } from '../../persistence/live-resource';
import { type CatalogNames } from '../planting';
import { type CatalogRecord } from '../suggestion/catalog-evidence.rule';
import { cropDescription, type CropDescription, isDescriptionFact } from './crop-description.rule';

/** A catalog crop or variety, named by its common names or its cultivar denomination. */
export interface CatalogSubject {
  subjectId: string;
  names: CatalogNames;
  /** Its own short catalog description; a growing type does not borrow its broader crop's. */
  description?: CropDescription['text'];
}

export interface CatalogCrop extends CatalogSubject {
  varieties: CatalogSubject[];
}

/** The crops a planting can be chosen from; with no catalog, only own names are possible. */
export type CropCatalogState =
  { status: 'none' } | { status: 'installed'; release: string; crops: CatalogCrop[] };

type Catalog = Awaited<ReturnType<CatalogPersistence['browse']>>;
type Descriptions = ReadonlyMap<string, CropDescription['text']>;

/** Plant concept kinds a gardener plants. Crop-use groups and source scopes are not crops. */
const cropKinds = new Set([undefined, 'generic', 'growing-type']);

/**
 * Active generic and growing-type concepts with an English or French common name, each with
 * its active cultivars as varieties. A preferred common name wins over another common name.
 */
function toCropCatalog(catalog: Catalog, descriptions: Descriptions): CropCatalogState {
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

  const subject = (subjectId: string, names: CatalogNames): CatalogSubject => {
    const description = descriptions.get(subjectId);
    return { subjectId, names, ...(description && { description }) };
  };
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
      crops.set(record.id, { ...subject(record.id, names), varieties: [] });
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
      crop.varieties.push(subject(record.id, { en: denomination, fr: denomination }));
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
      // The crops are offered at once; their descriptions follow when they are read.
      stream: async () => {
        const catalog = await this.persistence.browse();
        const state = signal<ResourceStreamItem<CropCatalogState>>({
          value: toCropCatalog(catalog, new Map()),
        });
        if (catalog) {
          this.descriptions(catalog.active.id).then(
            (descriptions) => state.set({ value: toCropCatalog(catalog, descriptions) }),
            // Without descriptions every crop can still be chosen.
            () => undefined,
          );
        }
        return state;
      },
    });
  }

  /**
   * The description of each subject that has one. Reviews are the largest kind of the catalog,
   * so only those of description facts are read, each once. Empty when the snapshot was just replaced;
   * the live pointer then loads the crops again.
   */
  private async descriptions(snapshotId: string): Promise<Descriptions> {
    const descriptions = await this.persistence.withSnapshot(snapshotId, async (byKind, get) => {
      const facts = new Map<string, CatalogRecord[]>();
      const reviews = new Map<string, CatalogRecord>();
      for (const { subjectId, record } of await byKind('plant-fact')) {
        if (subjectId && isDescriptionFact(record)) {
          facts.set(subjectId, [...(facts.get(subjectId) ?? []), record]);
        }
      }
      const reviewIds = [...facts.values()].flat().map((fact) => String(fact['reviewId']));
      for (const id of new Set(reviewIds)) {
        const review = await get(id);
        if (review) {
          reviews.set(id, review.record);
        }
      }
      const texts = new Map<string, CropDescription['text']>();
      for (const [subjectId, subjectFacts] of facts) {
        const description = cropDescription(subjectFacts, reviews);
        if (description) {
          texts.set(subjectId, description.text);
        }
      }
      return texts;
    });
    return descriptions ?? new Map();
  }
}
