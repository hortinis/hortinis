import { type PlantName } from '../planting';
import { type CatalogEvidence, type EvidenceCopy } from '../suggestion';
import { sameEvidencePlanting } from './catalog-evidence.rule';

/** The release a catalog side was read from, or `undefined` without a catalog reading. */
export function releaseOf(catalog: CatalogEvidence): string | undefined {
  return catalog.status === 'evidence' || catalog.status === 'no-guidance'
    ? catalog.release
    : undefined;
}

/**
 * Whether the installed catalog differs from the one an evidence copy was saved from. `live`
 * is read for the copy's own crop and variety, so a planting change alone is no catalog
 * change. While the live catalog is still read, nothing has changed yet.
 */
export function catalogChanged(copy: EvidenceCopy, live: CatalogEvidence | undefined): boolean {
  return live !== undefined && releaseOf(live) !== releaseOf(copy.catalog);
}

/**
 * Whether the planting's crop or variety differs from the ones an evidence copy was saved
 * for, as after Change planting.
 */
export function plantingChanged(
  copy: EvidenceCopy,
  current: { crop: PlantName; variety?: PlantName },
): boolean {
  return !sameEvidencePlanting(copy.planting, current);
}
