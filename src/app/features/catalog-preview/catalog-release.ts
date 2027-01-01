import {
  type CatalogArtifact,
  type CatalogDiscovery,
  canonicalJson,
  readDiscovery,
  validateImageIndex,
} from './catalog-discovery';
import { recordKinds } from './catalog-record-kinds.mjs';
import catalogContract from './catalog-validators.mjs';
import {
  type CatalogEntry,
  CatalogImportError,
  type CatalogRecord,
  type CatalogVersion,
  object,
} from './catalog-record';

import { readYieldSpacingReview } from './catalog-yield-spacing-review';

const reviewPath = 'yield-and-spacing-review.json';

export interface CatalogFile {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface Chunk extends CatalogArtifact {
  kind: 'jsonl-gzip';
  schemaId: string;
  entryCount: number;
}

interface Metadata extends CatalogArtifact {
  kind: 'schema' | 'json-document';
  role: string;
  schemaId?: string;
  mediaType: string;
}

interface Manifest extends CatalogVersion {
  minimumConsumerVersion: string;
  requiredArtifacts: (Chunk | Metadata)[];
  optionalArtifacts: (Chunk | Metadata)[];
}

interface SelectedArtifact {
  artifact: Chunk | Metadata;
  file: CatalogFile;
}

const schemaPrefix = 'urn:hortinis:plants:schema:v1:';
// Prior previews carry the original bilingual bundle. Its records remain
// compatible with the locked validators used for all imported records.
const legacyBundleSha256 = '54501e29de454ba1a5ad17e7bac42695cc42b334df3e54d2bec5b8fa4af8db4a';
const chunkSchemas = new Map<string, CatalogEntry['kind']>(
  recordKinds.map((kind) => [schemaPrefix + kind, kind]),
);
const maxManifestBytes = 256 * 1024;
const maxChunkBytes = 2 * 1024 * 1024;
const maxMetadataBytes = 8 * 1024 * 1024;
const maxLineBytes = 16 * 1024 * 1024;
const maxInflatedChunkBytes = 64 * 1024 * 1024;
const maxInflatedReleaseBytes = 128 * 1024 * 1024;
const maxArtifacts = 256;

/**
 * Reads and checks a release's manifest: its size, JSON, schema, versions, artifact paths and
 * record kinds. The
 * download checks it before it fetches what it names.
 */
export async function readManifest(file: CatalogFile): Promise<Manifest> {
  if (file.size > maxManifestBytes) {
    throw new CatalogImportError('catalogManifestTooLarge');
  }
  const manifestData = parseJson(await file.arrayBuffer(), 'manifest.json');
  validate(schemaPrefix + 'release-manifest', manifestData, 'manifest.json');
  const manifest = manifestData as Manifest;
  if (manifest.schemaVersion !== '1.0.0' || manifest.profile !== 'dev-validation') {
    throw new CatalogImportError('catalogVersionUnsupported');
  }
  if (!supportsMinimum(manifest.minimumConsumerVersion)) {
    throw new CatalogImportError('catalogConsumerUnsupported');
  }

  const descriptors = [...manifest.requiredArtifacts, ...manifest.optionalArtifacts];
  if (descriptors.length > maxArtifacts) {
    throw new CatalogImportError('catalogTooManyArtifacts');
  }
  const paths = new Set(['manifest.json']);
  for (const artifact of descriptors) {
    const { path } = artifact;
    if (!/^[A-Za-z0-9]/.test(path) || /[^A-Za-z0-9._-]/.test(path) || paths.has(path)) {
      throw new CatalogImportError('catalogPathUnsupported');
    }
    paths.add(path);
    if (artifact.kind === 'jsonl-gzip' && !chunkSchemas.has(artifact.schemaId)) {
      throw new CatalogImportError('catalogRecordSchemaUnsupported', { path });
    }
  }
  return manifest;
}

/** Checks that this version of the app can read the release's records. */
export async function verifySchemaBundle(
  manifest: Manifest,
  file: CatalogFile | undefined,
  signal: AbortSignal,
): Promise<void> {
  const schema = manifest.requiredArtifacts.find((artifact) => artifact.path === 'schemas.json');
  if (
    schema?.kind !== 'schema' ||
    schema.role !== 'schemas' ||
    schema.mediaType !== 'application/json' ||
    schema.schemaId !== schemaPrefix + 'audit-bundle'
  ) {
    throw new CatalogImportError('catalogSchemaMismatch');
  }
  if (!file) {
    throw new CatalogImportError('catalogRequiredFileMissing', { path: schema.path });
  }
  const bytes = await readVerifiedArtifact({ artifact: schema, file }, signal);
  const bundle = parseJson(bytes, schema.path);
  if (schema.sha256 !== legacyBundleSha256) {
    await verifySchemas(bundle, signal);
  }
}

export async function verifyCatalogFiles(files: readonly CatalogFile[], signal: AbortSignal) {
  const byName = new Map<string, CatalogFile>();
  for (const file of files) {
    if (byName.has(file.name)) {
      throw new CatalogImportError('catalogDuplicateFile');
    }
    byName.set(file.name, file);
  }

  const manifestFile = byName.get('manifest.json');
  if (!manifestFile) {
    throw new CatalogImportError('catalogMissingManifest');
  }
  const manifest = await readManifest(manifestFile);

  const selected: SelectedArtifact[] = [];
  for (const artifact of [...manifest.requiredArtifacts, ...manifest.optionalArtifacts]) {
    signal.throwIfAborted();
    const file = byName.get(artifact.path);
    if (!file && manifest.optionalArtifacts.includes(artifact)) {
      continue;
    }
    if (!file) {
      throw new CatalogImportError('catalogRequiredFileMissing', { path: artifact.path });
    }
    const selection = { artifact, file };
    await readVerifiedArtifact(selection, signal);
    selected.push(selection);
  }
  signal.throwIfAborted();

  await verifySchemaBundle(manifest, byName.get('schemas.json'), signal);
  const provenance = manifest.requiredArtifacts.find(
    (artifact) => artifact.path === 'source-manifests.json',
  );
  if (provenance?.kind !== 'json-document' || provenance.mediaType !== 'application/json') {
    throw new CatalogImportError('catalogMissingProvenance');
  }

  const discoveryFile = selected.find(({ artifact }) => artifact.path === 'discovery.json');
  const reviewFile = selected.find(({ artifact }) => artifact.path === reviewPath);
  const index = manifest.optionalArtifacts.find(({ path }) => path === 'image-pack.json');
  if (manifest.requiredArtifacts.some(({ path }) => path === 'image-pack.json')) {
    throw new CatalogImportError('catalogMetadataUnsupported', { path: 'image-pack.json' });
  }
  for (const artifact of [discoveryFile?.artifact, reviewFile?.artifact, index]) {
    if (artifact && !isAuditDocument(artifact)) {
      throw new CatalogImportError('catalogMetadataUnsupported', { path: artifact.path });
    }
  }
  const discovery = discoveryFile
    ? readDiscovery(
        parseJson(await readVerifiedArtifact(discoveryFile, signal), 'discovery.json'),
        manifest.catalogVersion,
      )
    : undefined;
  const indexFile = index && byName.get(index.path);
  if (indexFile) {
    if (!discovery) {
      throw new CatalogImportError('catalogInvalidImageIndex');
    }
    await verifyImageIndex(index, indexFile, manifest.catalogVersion, discovery, signal);
  }
  const imageIndex = index && discovery ? index : undefined;
  const yieldSpacingReview = reviewFile
    ? readYieldSpacingReview(
        parseJson(await readVerifiedArtifact(reviewFile, signal), reviewPath),
        manifest.catalogVersion,
      )
    : undefined;
  return { manifest, selected, discovery, imageIndex, yieldSpacingReview };
}

export async function* catalogEntries(
  files: readonly SelectedArtifact[],
  signal: AbortSignal,
): AsyncGenerator<{ entry: CatalogEntry; bytes: number }> {
  let releaseBytes = 0;
  for (const selection of files) {
    signal.throwIfAborted();
    const { artifact } = selection;
    if (['schemas.json', 'discovery.json', 'image-pack.json', reviewPath].includes(artifact.path)) {
      continue;
    }
    const artifactBytes = await readVerifiedArtifact(selection, signal);
    if (artifact.kind !== 'jsonl-gzip') {
      const data = parseJson(artifactBytes, artifact.path);
      if (artifact.path === 'source-manifests.json') {
        if (!Array.isArray(data)) {
          throw new CatalogImportError('catalogInvalidProvenance');
        }
        const averageBytes = Math.ceil(artifactBytes.byteLength / Math.max(1, data.length));
        for (const value of data as unknown[]) {
          signal.throwIfAborted();
          validate(schemaPrefix + 'source-manifest', value, artifact.path);
          yield {
            entry: { kind: 'source-manifest', record: value as CatalogRecord },
            bytes: averageBytes,
          };
        }
      } else if (!isAuditDocument(artifact)) {
        throw new CatalogImportError('catalogMetadataUnsupported', { path: artifact.path });
      }
      continue;
    }

    const kind = chunkSchemas.get(artifact.schemaId)!;
    let count = 0;
    for await (const bytes of jsonLines(artifactBytes, artifact.path, signal)) {
      releaseBytes += bytes.byteLength + 1;
      count++;
      if (count > artifact.entryCount || releaseBytes > maxInflatedReleaseBytes) {
        throw new CatalogImportError('catalogInflatedSizeOrCount', { path: artifact.path });
      }
      const location = `${artifact.path}, line ${count}`;
      const value = parseJson(bytes, location);
      validate(artifact.schemaId, value, location);
      const record = value as CatalogRecord;
      const subject = object(record['subject']);
      const subjectId = typeof subject['id'] === 'string' ? subject['id'] : undefined;
      yield { entry: { kind, record, subjectId }, bytes: bytes.byteLength };
    }
    if (count !== artifact.entryCount) {
      throw new CatalogImportError('catalogCountMismatch', { path: artifact.path });
    }
  }
}

function isAuditDocument(artifact: Chunk | Metadata): boolean {
  return (
    artifact.kind === 'json-document' &&
    artifact.role === 'other' &&
    artifact.mediaType === 'application/json' &&
    artifact.schemaId === undefined
  );
}

export async function verifyImageIndex(
  artifact: CatalogArtifact,
  file: CatalogFile,
  catalogVersion: string,
  discovery: CatalogDiscovery,
  signal: AbortSignal,
): Promise<void> {
  const bytes = await readVerifiedFile(artifact, file, maxMetadataBytes, signal);
  validateImageIndex(parseJson(bytes, artifact.path), catalogVersion, discovery);
}

// Preflight verifies the whole set. On reread, verify the in-memory bytes that
// will actually be parsed, since the selected file can change on disk.
async function readVerifiedArtifact(
  { artifact, file }: SelectedArtifact,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const maxBytes = artifact.kind === 'jsonl-gzip' ? maxChunkBytes : maxMetadataBytes;
  return readVerifiedFile(artifact, file, maxBytes, signal);
}

export async function readVerifiedFile(
  artifact: CatalogArtifact,
  file: CatalogFile,
  maxBytes: number,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  if (file.size !== artifact.byteSize || file.size > maxBytes) {
    throw new CatalogImportError('catalogSizeMismatch', { path: artifact.path });
  }
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  if (bytes.byteLength !== artifact.byteSize) {
    throw new CatalogImportError('catalogSizeMismatch', { path: artifact.path });
  }
  const digest = await sha256(bytes);
  signal.throwIfAborted();
  if (digest !== artifact.sha256) {
    throw new CatalogImportError('catalogChecksumMismatch', { path: artifact.path });
  }
  return bytes;
}

async function* jsonLines(bytes: ArrayBuffer, path: string, signal: AbortSignal) {
  const compressed = new Uint8Array(bytes);
  const blockBytes = 64 * 1024;
  let position = 0;
  // Feed the checked bytes in bounded blocks so decompression retains backpressure.
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const block = compressed.subarray(position, position + blockBytes);
      controller.enqueue(block);
      position += block.byteLength;
      if (position >= compressed.byteLength) {
        controller.close();
      }
    },
  });
  const reader = stream.pipeThrough(new DecompressionStream('gzip'), { signal }).getReader();
  let parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  let total = 0;

  function append(part: Uint8Array<ArrayBuffer>) {
    if (part.length) {
      length += part.length;
      if (length > maxLineBytes) {
        throw new CatalogImportError('catalogRecordTooLarge', { path });
      }
      parts.push(part);
    }
  }

  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.length;
      if (total > maxInflatedChunkBytes) {
        throw new CatalogImportError('catalogChunkTooLarge', { path });
      }
      let start = 0;
      for (let end = value.indexOf(10); end >= 0; end = value.indexOf(10, start)) {
        append(value.subarray(start, end));
        if (!length) {
          throw new CatalogImportError('catalogBlankRecord', { path });
        }
        const line = new Uint8Array(length);
        let offset = 0;
        for (const part of parts) {
          line.set(part, offset);
          offset += part.length;
        }
        if (line.includes(13)) {
          throw new CatalogImportError('catalogInvalidLineEnding', { path });
        }
        parts = [];
        length = 0;
        start = end + 1;
        yield line;
      }
      append(value.subarray(start));
    }
    if (length) {
      throw new CatalogImportError('catalogMissingNewline', { path });
    }
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof CatalogImportError) {
      throw error;
    }
    throw new CatalogImportError('catalogCannotDecompress', { path });
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function parseJson(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>, location: string): unknown {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const parsed = JSON.parse(text, (_key, value: unknown) => {
      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new Error('Non-finite JSON number.');
      }
      return value;
    }) as unknown;
    rejectDuplicateKeys(text);
    return parsed;
  } catch {
    throw new CatalogImportError('catalogInvalidJson', { path: location });
  }
}

// Native JSON parsing checks the syntax first. Only quoted tokens followed by
// a colon are object keys, so the scan can skip all scalar values.
function rejectDuplicateKeys(text: string): void {
  const objects: Set<string>[] = [];
  for (const [token, quoted, colon] of text.matchAll(/("(?:[^"\\]|\\.)*")\s*(:)?|[{}]/g)) {
    if (token === '{') {
      objects.push(new Set());
    } else if (token === '}') {
      objects.pop();
    } else if (colon && quoted !== undefined) {
      const key = JSON.parse(quoted) as string;
      const keys = objects.at(-1)!;
      if (keys.has(key)) {
        throw new Error('Duplicate JSON object key.');
      }
      keys.add(key);
    }
  }
}

function validate(schemaId: string, value: unknown, location: string): void {
  if (!catalogContract.validators[schemaId]?.(value)) {
    throw new CatalogImportError('catalogInvalidRecord', { path: location });
  }
}

function supportsMinimum(minimum: string): boolean {
  // The preview supports stable consumer versions only. Build metadata does not affect precedence.
  const stableVersion = /^(\d+)\.(\d+)\.(\d+)(?:\+[0-9A-Za-z.-]+)?$/;
  const required = stableVersion.exec(minimum);
  const current = stableVersion.exec(catalogContract.consumerVersion);
  if (
    !required ||
    !current ||
    required[0] !== minimum ||
    current[0] !== catalogContract.consumerVersion
  ) {
    return false;
  }
  for (const part of [1, 2, 3]) {
    // The pattern guarantees every numeric group when it matches.
    const left = BigInt(required[part] ?? 0);
    const right = BigInt(current[part] ?? 0);
    if (left !== right) {
      return left < right;
    }
  }
  return true;
}

async function verifySchemas(bundleData: unknown, signal: AbortSignal): Promise<void> {
  const bundle = object(bundleData);
  if (
    bundle['$id'] !== schemaPrefix + 'audit-bundle' ||
    bundle['$schema'] !== 'https://json-schema.org/draft/2020-12/schema'
  ) {
    throw new CatalogImportError('catalogSchemaMismatch');
  }
  const definitions = object(bundle['$defs']);
  const encoder = new TextEncoder();
  for (const [id, expected] of Object.entries(catalogContract.fingerprints)) {
    signal.throwIfAborted();
    const serialized = canonicalJson(definitions[id]);
    if (serialized === undefined || (await sha256(encoder.encode(serialized))) !== expected) {
      throw new CatalogImportError('catalogSchemaDrift');
    }
  }
  signal.throwIfAborted();
}

async function sha256(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
