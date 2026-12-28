import { inject, Service } from '@angular/core';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { type PlanningFacts } from '../season-draft';
import {
  broaderCropId,
  type CatalogRecord,
  type SubjectRecords,
} from '../suggestion/catalog-evidence.rule';
import { planningFacts } from './planning-evidence.rule';

/** How automatic planning treats a crop: a green manure, or a `lasting` one it does not plan. */
export type CropKind = Extract<PlanningFacts, { status: 'facts' }>['kind'];

/** The facts that say what kind a crop is. */
const kindPredicates: readonly unknown[] = ['rotation_classification', 'care_guidance'];

/**
 * The kind of every crop of the active catalog, for the crop picker. Reading the planning facts
 * crop by crop takes seconds for a whole catalog, so this reads the few that matter in one go.
 */
@Service()
export class CropKinds {
  private readonly persistence = inject(CatalogPersistence);

  /** By crop ID; empty without a catalog, or when it was just replaced. */
  async read(): Promise<ReadonlyMap<string, CropKind>> {
    const active = await this.persistence.activeSnapshot();
    const kinds =
      active &&
      (await this.persistence.withSnapshot(active.id, async (byKind, get) => {
        const [facts, concepts] = await Promise.all([
          byKind('plant-fact'),
          byKind('plant-concept'),
        ]);
        const entries = new Map<string, SubjectRecords['entries'][number][]>();
        const reviews = new Map<string, CatalogRecord>();
        for (const { kind, subjectId, record } of facts) {
          if (!subjectId || !kindPredicates.includes(record['predicate'])) {
            continue;
          }
          entries.set(subjectId, [...(entries.get(subjectId) ?? []), { kind, record }]);
          const reviewId = String(record['reviewId']);
          const review = reviews.has(reviewId) ? undefined : await get(reviewId);
          if (review) {
            reviews.set(reviewId, review.record);
          }
        }
        const crops = new Map(concepts.map(({ record }) => [record.id, record]));
        const records = (
          subject: CatalogRecord | undefined,
          scope: SubjectRecords['scope'],
        ): SubjectRecords[] =>
          subject
            ? [{ scope, subject, entries: entries.get(subject.id) ?? [], related: reviews }]
            : [];
        return new Map(
          [...crops.values()].map((crop) => [
            crop.id,
            planningFacts(
              [
                ...records(crop, 'crop'),
                ...records(crops.get(broaderCropId(crop) ?? ''), 'broader-crop'),
              ],
              active.catalogVersion,
            ).kind,
          ]),
        );
      }));
    return kinds ?? new Map();
  }
}
