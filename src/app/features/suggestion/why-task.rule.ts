import { type CatalogEvidence, type EvidenceCopy } from '../suggestion';

/** The release a catalog side was read from, or `undefined` without a catalog reading. */
export function releaseOf(catalog: CatalogEvidence): string | undefined {
  return catalog.status === 'evidence' || catalog.status === 'no-guidance'
    ? catalog.release
    : undefined;
}

/**
 * Whether the installed catalog differs from the one an evidence copy was saved from. While
 * the live catalog is still read, nothing has changed yet.
 */
export function catalogChanged(copy: EvidenceCopy, live: CatalogEvidence | undefined): boolean {
  return live !== undefined && releaseOf(live) !== releaseOf(copy.catalog);
}
