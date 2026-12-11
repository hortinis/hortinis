import { type Forecast, type PrecautionCopy } from '../forecast';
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

/**
 * Whether the garden's forecast is no longer the one a precaution task was added from: the
 * gardener has entered another since. While the forecast is still read, nothing has changed.
 */
export function forecastReplaced(copy: PrecautionCopy, current: Forecast | undefined): boolean {
  const { date, low, high, enteredOn } = copy.forecast;
  return (
    current !== undefined &&
    (current.date !== date ||
      current.low !== low ||
      current.high !== high ||
      current.enteredOn !== enteredOn)
  );
}

/**
 * Whether the installed catalog differs from the one a frost task's evidence was read from:
 * `active` is its release, `null` with no catalog, `undefined` while it is read. A heat task
 * reads no catalog.
 */
export function precautionCatalogChanged(
  copy: PrecautionCopy,
  active: string | null | undefined,
): boolean {
  return copy.warning === 'frost' && active !== undefined && (copy.release ?? null) !== active;
}
