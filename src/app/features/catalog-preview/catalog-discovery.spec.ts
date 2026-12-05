import { readDiscovery } from './catalog-discovery';

const sha256 = 'a'.repeat(64);

function placement(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const subject = { id: 'tomato', type: 'plant-concept' };
  return {
    id: 'photo-tomato',
    subject,
    picturedSubject: subject,
    picturedScope: null,
    use: 'exact-subject',
    path: `images/${sha256}.jpg`,
    sha256,
    byteSize: 1024,
    kind: 'photo',
    mediaType: 'image/jpeg',
    label: 'Tomato fruit',
    credit: 'Example photographer',
    licence: 'CC BY 4.0',
    sourceUrl: 'https://example.org/source',
    fileUrl: 'https://example.org/file',
    ...overrides,
  };
}

function discovery(...photoPlacements: Record<string, unknown>[]): unknown {
  return {
    formatVersion: 1,
    catalogVersion: '1.0.0',
    categories: [],
    memberships: [],
    photoPlacements,
  };
}

describe('readDiscovery photo placements', () => {
  it.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
  ])('accepts %s at an images/<sha256>.%s path', (mediaType, extension) => {
    const photo = placement({ mediaType, path: `images/${sha256}.${extension}` });

    expect(readDiscovery(discovery(photo), '1.0.0').photoPlacements).toEqual([photo]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['an unsupported media type', { mediaType: 'image/gif', path: `images/${sha256}.gif` }],
    ['a missing media type', { mediaType: undefined }],
    ['a path extension of another format', { mediaType: 'image/png' }],
    [
      'a WebP smaller than its header',
      { mediaType: 'image/webp', path: `images/${sha256}.webp`, byteSize: 11 },
    ],
    [
      'a PNG smaller than its header',
      { mediaType: 'image/png', path: `images/${sha256}.png`, byteSize: 7 },
    ],
    ['an image over 24 MiB', { byteSize: 24 * 1024 * 1024 + 1 }],
  ])('rejects %s', (_case, overrides) => {
    expect(() => readDiscovery(discovery(placement(overrides)), '1.0.0')).toThrow();
  });

  it('accepts two placements of the same image', () => {
    const second = placement({ id: 'photo-tomato-again' });

    expect(readDiscovery(discovery(placement(), second), '1.0.0').photoPlacements).toHaveLength(2);
  });

  it.each<[string, Record<string, unknown>]>([
    ['media types', { mediaType: 'image/png', path: `images/${sha256}.png` }],
    ['sizes', { byteSize: 2048 }],
  ])('rejects two placements of one SHA-256 with different %s', (_case, overrides) => {
    const second = placement({ id: 'photo-tomato-again', ...overrides });

    expect(() => readDiscovery(discovery(placement(), second), '1.0.0')).toThrow();
  });
});
