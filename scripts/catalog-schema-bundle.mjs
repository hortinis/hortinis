import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

const variable = 'HORTINIS_CATALOG_SCHEMA_BUNDLE';
const pinnedDigest = '54501e29de454ba1a5ad17e7bac42695cc42b334df3e54d2bec5b8fa4af8db4a';

export function readCatalogSchemaBundle() {
  const bundlePath = process.env[variable] ?? readLocalBundlePath();
  if (!bundlePath?.trim()) {
    throw new Error(
      `Set ${variable} in .env.local or the environment to the path of the bilingual catalog's schemas.json.`,
    );
  }
  const path = resolve(bundlePath);
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (cause) {
    throw new Error(
      `Cannot read the catalog schema bundle at ${path}. Check the path in ${variable}.`,
      { cause },
    );
  }

  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== pinnedDigest) {
    throw new Error(
      `Catalog schema bundle SHA-256 mismatch at ${path}. Expected ${pinnedDigest}, received ${digest}.`,
    );
  }

  const bundle = JSON.parse(bytes.toString('utf8'));
  if (
    bundle.$schema !== 'https://json-schema.org/draft/2020-12/schema' ||
    bundle.$id !== 'urn:hortinis:plants:schema:v1:audit-bundle' ||
    !bundle.$defs ||
    typeof bundle.$defs !== 'object' ||
    Array.isArray(bundle.$defs)
  ) {
    throw new Error('The catalog schema bundle has an unexpected format.');
  }
  return bundle;
}

function readLocalBundlePath() {
  let contents;
  try {
    contents = readFileSync('.env.local', 'utf8');
  } catch (cause) {
    if (cause.code === 'ENOENT') {
      return undefined;
    }
    throw new Error('Cannot read the repository .env.local file.', { cause });
  }
  return parseEnv(contents)[variable];
}
