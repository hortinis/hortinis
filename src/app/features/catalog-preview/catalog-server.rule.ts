/** A catalog on this device. */
export interface InstalledCatalog {
  readonly id: string;
  readonly version: string;
  readonly installedAt: Date;
  /** `none` when the release names no photos. */
  readonly photos: 'none' | 'missing' | 'installed';
}

export interface InstalledCatalogs {
  readonly active?: InstalledCatalog;
  readonly previous?: InstalledCatalog;
}

/** The catalog release on the server, with the bytes of its files as it declares them. */
export interface ServerRelease {
  readonly version: string;
  readonly dataBytes: number;
  readonly photoBytes: number;
}

/** What a download would bring: a first catalog, a newer one, or the photos of the one in use. */
export type CatalogOffer = 'first' | 'new' | 'photos';

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/** The sum of `byteSize`, or `undefined` when `files` is not a list of files. */
function totalBytes(files: unknown): number | undefined {
  if (!Array.isArray(files)) {
    return undefined;
  }
  const sizes = files.map((file) => object(file)['byteSize']);
  return sizes.every((size) => typeof size === 'number')
    ? sizes.reduce((total, size) => total + size, 0)
    : undefined;
}

/**
 * Recognizes a release by its manifest and its photo index, enough to offer it; `undefined` when
 * they are something else. The import checks both fully.
 */
export function serverRelease(manifest: unknown, photoIndex: unknown): ServerRelease | undefined {
  const { catalogVersion, requiredArtifacts, optionalArtifacts } = object(manifest);
  const required = totalBytes(requiredArtifacts);
  const optional = totalBytes(optionalArtifacts);
  const { assets } = object(photoIndex);
  // Several plants can share a photo.
  const photos = Array.isArray(assets)
    ? new Map(assets.map((asset) => [object(asset)['path'], asset as unknown]))
    : undefined;
  const photoBytes = photos && totalBytes([...photos.values()]);
  return typeof catalogVersion === 'string' &&
    required !== undefined &&
    optional !== undefined &&
    photoBytes !== undefined
    ? { version: catalogVersion, dataBytes: required + optional, photoBytes }
    : undefined;
}

/** What to offer: never the release in use, unless its photos are missing, nor the previous one. */
export function catalogOffer(
  release: ServerRelease | null,
  { active, previous }: InstalledCatalogs,
): CatalogOffer | null {
  if (!release) {
    return null;
  }
  if (!active) {
    return 'first';
  }
  if (active.version === release.version) {
    return active.photos === 'missing' ? 'photos' : null;
  }
  return previous?.version === release.version ? null : 'new';
}
