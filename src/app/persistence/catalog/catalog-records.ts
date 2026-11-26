import type {
  CatalogArtifact,
  CatalogDiscovery,
} from '../../features/catalog-preview/catalog-discovery';
import type { CatalogEntry, CatalogVersion } from '../../features/catalog-preview/catalog-record';

export interface StoredCatalogEntry extends CatalogEntry {
  snapshotId: string;
  id: string;
}

export interface CatalogSnapshot extends CatalogVersion {
  id: string;
  recordCount: number;
  discovery?: CatalogDiscovery;
  imageIndex?: CatalogArtifact;
  imagesInstalled?: boolean;
}

export interface CatalogSnapshotState {
  id: 'preview';
  active?: CatalogSnapshot;
  previous?: CatalogSnapshot;
  stagingId?: string;
}

export interface CatalogImage {
  snapshotId: string;
  sha256: string;
  blob: Blob;
}
