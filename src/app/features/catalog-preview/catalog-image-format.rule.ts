/** Image formats an offline catalog image pack may contain, by declared media type. */
export const imageFormats = {
  'image/jpeg': { extension: 'jpg', minimumBytes: 3 },
  'image/png': { extension: 'png', minimumBytes: 8 },
  'image/webp': { extension: 'webp', minimumBytes: 12 },
} as const;

export type ImageMediaType = keyof typeof imageFormats;

/** Whether the bytes start with the file signature of the declared media type. */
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
