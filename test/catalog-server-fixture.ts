import { createHash } from 'node:crypto';
import { type FixtureOptions, previewFixture } from './catalog-preview-fixture';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * The synthetic catalog as `scripts/publish.sh catalog` puts it under `/catalog/`: the release's
 * files by path, with its discovery metadata, its image-pack index and two photos. Two plants
 * share the first photo.
 */
export function serverFixture(options: FixtureOptions = {}): Map<string, Buffer> {
  const files = previewFixture(options);
  const manifest = JSON.parse(files.get('manifest.json')!.toString()) as {
    catalogVersion: string;
    requiredArtifacts: object[];
    optionalArtifacts: object[];
  };
  const integrity = (bytes: Buffer) => ({
    byteSize: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  const document = (path: string, content: object) => {
    const bytes = Buffer.from(JSON.stringify(content));
    files.set(path, bytes);
    return {
      path,
      ...integrity(bytes),
      kind: 'json-document',
      role: 'other',
      mediaType: 'application/json',
    };
  };
  const photo = (subject: { id: string; type: string }, bytes: Buffer) => {
    const file = integrity(bytes);
    const path = `images/${file.sha256}.png`;
    files.set(path, bytes);
    return {
      id: `photo_${subject.id}`,
      path,
      ...file,
      subject,
      picturedSubject: subject,
      picturedScope: null,
      use: 'exact-subject',
      kind: 'photo',
      label: `Photo of ${subject.id}`,
      mediaType: 'image/png',
      credit: 'Fixture photographer',
      licence: 'Fixture licence',
      sourceUrl: 'https://example.org/source',
      fileUrl: 'https://example.org/file',
    };
  };

  const { catalogVersion } = manifest;
  const photoPlacements = [
    photo({ id: 'plant', type: 'plant-concept' }, png),
    photo({ id: 'growing_type', type: 'plant-concept' }, png),
    // Bytes after the end of a PNG are ignored: another file that still shows.
    photo({ id: 'cultivar', type: 'cultivar' }, Buffer.concat([png, Buffer.from([0])])),
  ];
  manifest.requiredArtifacts.push(
    document('discovery.json', {
      formatVersion: 1,
      catalogVersion,
      categories: [],
      memberships: [],
      photoPlacements,
    }),
  );
  manifest.optionalArtifacts.push(
    document('image-pack.json', { formatVersion: 1, catalogVersion, assets: photoPlacements }),
  );
  files.set('manifest.json', Buffer.from(JSON.stringify(manifest)));
  return files;
}
