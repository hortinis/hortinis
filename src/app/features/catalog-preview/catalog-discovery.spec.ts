import { matchesImageFormat } from './catalog-discovery';

describe('catalog image format checks', () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff).buffer;
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a).buffer;
  const webp = new TextEncoder().encode('RIFF0000WEBP').buffer;

  it('accepts JPEG, PNG and WebP signatures for their declared types', () => {
    expect(matchesImageFormat(jpeg, 'image/jpeg')).toBe(true);
    expect(matchesImageFormat(png, 'image/png')).toBe(true);
    expect(matchesImageFormat(webp, 'image/webp')).toBe(true);
  });

  it('rejects mismatched, truncated and non-WebP RIFF headers', () => {
    expect(matchesImageFormat(png, 'image/jpeg')).toBe(false);
    expect(matchesImageFormat(png.slice(0, 7), 'image/png')).toBe(false);
    expect(matchesImageFormat(webp.slice(0, 11), 'image/webp')).toBe(false);
    expect(matchesImageFormat(new TextEncoder().encode('RIFF0000WAVE').buffer, 'image/webp')).toBe(
      false,
    );
  });
});
