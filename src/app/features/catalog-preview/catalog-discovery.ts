import { CatalogImportError, object } from './catalog-record';

export interface CatalogArtifact {
  path: string;
  byteSize: number;
  sha256: string;
}

interface DiscoverySubject {
  id: string;
  type: 'plant-concept' | 'cultivar-group' | 'cultivar';
}

interface BrowseCategory {
  id: string;
  label: { en: string; fr: string };
}

interface BrowseMembership {
  id: string;
  categoryId: string;
  subject: DiscoverySubject;
}

const imageFormats = {
  'image/jpeg': { extension: 'jpg', minimumBytes: 3 },
  'image/png': { extension: 'png', minimumBytes: 8 },
  'image/webp': { extension: 'webp', minimumBytes: 12 },
} as const;

type ImageMediaType = keyof typeof imageFormats;

export function matchesImageFormat(bytes: ArrayBuffer, mediaType: ImageMediaType): boolean {
  const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 12));
  const startsWith = (signature: readonly number[], offset = 0) =>
    signature.every((byte, index) => header[offset + index] === byte);
  switch (mediaType) {
    case 'image/jpeg':
      return startsWith([0xff, 0xd8, 0xff]);
    case 'image/png':
      return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp':
      return startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8);
  }
}

interface PhotoPlacement extends CatalogArtifact {
  id: string;
  subject: DiscoverySubject;
  picturedSubject: DiscoverySubject | null;
  picturedScope: { label: string } | null;
  sourceSubjectLabel?: string | null;
  use: 'exact-subject' | 'crop-fallback';
  label: string;
  mediaType: ImageMediaType;
  credit: string;
  licence: string;
  rightsUrl?: string | null;
  sourceUrl: string;
  fileUrl: string;
}

export interface CatalogDiscovery {
  categories: BrowseCategory[];
  memberships: BrowseMembership[];
  photoPlacements: PhotoPlacement[];
}

const maxImageBytes = 24 * 1024 * 1024;
const maxPackBytes = 512 * 1024 * 1024;

export function readDiscovery(value: unknown, catalogVersion: string): CatalogDiscovery {
  const data = object(value);
  const { categories, memberships, photoPlacements } = data;
  const invalid = () => new CatalogImportError('catalogInvalidDiscovery');
  if (
    data['formatVersion'] !== 1 ||
    data['catalogVersion'] !== catalogVersion ||
    !validRows(categories, validCategory) ||
    !validRows(memberships, validMembership) ||
    !validRows(photoPlacements, validPlacement)
  ) {
    throw invalid();
  }

  const categoryIds = new Set(categories.map(({ id }) => id));
  if (memberships.some(({ categoryId }) => !categoryIds.has(categoryId))) {
    throw invalid();
  }
  const assets = new Map<string, PhotoPlacement>();
  for (const photo of photoPlacements) {
    const existing = assets.get(photo.sha256);
    if (
      existing &&
      (existing.byteSize !== photo.byteSize || existing.mediaType !== photo.mediaType)
    ) {
      throw invalid();
    }
    assets.set(photo.sha256, photo);
  }
  const bytes = [...assets.values()].reduce((total, asset) => total + asset.byteSize, 0);
  if (bytes > maxPackBytes) {
    throw invalid();
  }
  return { categories, memberships, photoPlacements };
}

export function discoverySubjects(discovery: CatalogDiscovery): DiscoverySubject[] {
  return [
    ...discovery.memberships.map(({ subject }) => subject),
    ...discovery.photoPlacements.flatMap(({ subject, picturedSubject }) =>
      picturedSubject ? [subject, picturedSubject] : [subject],
    ),
  ];
}

export function validateImageIndex(
  value: unknown,
  catalogVersion: string,
  discovery: CatalogDiscovery,
): void {
  const index = object(value);
  if (
    index['formatVersion'] !== 1 ||
    index['catalogVersion'] !== catalogVersion ||
    canonicalJson(index['assets']) !== canonicalJson(discovery.photoPlacements)
  ) {
    throw new CatalogImportError('catalogInvalidImageIndex');
  }
}

export function canonicalJson(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return item;
    }
    const fields = object(item);
    return Object.fromEntries(
      Object.keys(fields)
        .sort()
        .map((key) => [key, fields[key]]),
    );
  });
}

function validRows<T extends { id: string }>(
  rows: unknown,
  isRow: (value: unknown) => value is T,
): rows is T[] {
  return (
    Array.isArray(rows) &&
    rows.every(isRow) &&
    new Set((rows as T[]).map(({ id }) => id)).size === rows.length
  );
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function webUrl(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  const url = URL.parse(value);
  return url?.protocol === 'https:' || url?.protocol === 'http:';
}

function validSubject(value: unknown): value is DiscoverySubject {
  const { id, type } = object(value);
  return (
    nonempty(id) && (type === 'plant-concept' || type === 'cultivar-group' || type === 'cultivar')
  );
}

function validCategory(value: unknown): value is BrowseCategory {
  const { id, label } = object(value);
  const { en, fr } = object(label);
  return nonempty(id) && nonempty(en) && nonempty(fr);
}

function validMembership(value: unknown): value is BrowseMembership {
  const { id, categoryId, subject } = object(value);
  return nonempty(id) && nonempty(categoryId) && validSubject(subject);
}

function validPlacement(value: unknown): value is PhotoPlacement {
  const photo = object(value);
  const { id, subject, picturedSubject, picturedScope, sourceSubjectLabel, use } = photo;
  const {
    path,
    sha256,
    byteSize,
    kind,
    mediaType,
    label,
    credit,
    licence,
    rightsUrl,
    sourceUrl,
    fileUrl,
  } = photo;
  const format =
    typeof mediaType === 'string' && Object.hasOwn(imageFormats, mediaType)
      ? imageFormats[mediaType as ImageMediaType]
      : undefined;
  if (
    !format ||
    !nonempty(id) ||
    !validSubject(subject) ||
    (picturedSubject !== null && !validSubject(picturedSubject)) ||
    (picturedScope !== null && !nonempty(object(picturedScope)['label'])) ||
    (sourceSubjectLabel != null && !nonempty(sourceSubjectLabel)) ||
    typeof sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(sha256) ||
    path !== `images/${sha256}.${format.extension}` ||
    typeof byteSize !== 'number' ||
    !Number.isSafeInteger(byteSize) ||
    byteSize < format.minimumBytes ||
    byteSize > maxImageBytes ||
    kind !== 'photo' ||
    !nonempty(label) ||
    !nonempty(credit) ||
    !nonempty(licence) ||
    !webUrl(sourceUrl) ||
    !webUrl(fileUrl) ||
    (rightsUrl != null && !webUrl(rightsUrl))
  ) {
    return false;
  }
  return use === 'exact-subject'
    ? picturedSubject?.id === subject.id &&
        picturedSubject.type === subject.type &&
        picturedScope === null
    : use === 'crop-fallback' && Boolean(picturedSubject || picturedScope || sourceSubjectLabel);
}
