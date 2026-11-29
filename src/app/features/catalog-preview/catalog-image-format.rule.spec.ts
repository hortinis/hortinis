import { type ImageMediaType, matchesImageFormat } from './catalog-image-format.rule';

const bytes = (...values: number[]) => Uint8Array.of(...values).buffer;
const text = (value: string) => new TextEncoder().encode(value).buffer;
const jpeg = bytes(0xff, 0xd8, 0xff);
const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const webp = text('RIFF0000WEBP');

describe('matchesImageFormat', () => {
  it.each<[string, ArrayBuffer, ImageMediaType, boolean]>([
    ['a JPEG', jpeg, 'image/jpeg', true],
    ['a PNG', png, 'image/png', true],
    ['a WebP', webp, 'image/webp', true],
    ['a PNG declared as JPEG', png, 'image/jpeg', false],
    ['a JPEG declared as PNG', jpeg, 'image/png', false],
    ['a JPEG declared as WebP', jpeg, 'image/webp', false],
    ['a truncated JPEG', jpeg.slice(0, 2), 'image/jpeg', false],
    ['a truncated PNG', png.slice(0, 7), 'image/png', false],
    ['a truncated WebP', webp.slice(0, 11), 'image/webp', false],
    ['a RIFF file that is not WebP', text('RIFF0000WAVE'), 'image/webp', false],
    ['WebP marker at the wrong offset', text('RIFFWEBP0000'), 'image/webp', false],
    ['an empty file', new ArrayBuffer(0), 'image/jpeg', false],
  ])('checks %s', (_case, data, mediaType, expected) => {
    expect(matchesImageFormat(data, mediaType)).toBe(expected);
  });
});
