import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readCatalogSchemaBundle } from '../scripts/catalog-schema-bundle.mjs';

const prefix = 'urn:hortinis:plants:schema:v1:';

export interface FixtureOptions {
  bilingual?: boolean;
  version?: string;
  schemaVersion?: string;
  minimumConsumerVersion?: string;
  profile?: string;
  invalidRecord?: boolean;
  brokenReference?: boolean;
  wrongReferenceType?: boolean;
  duplicateId?: boolean;
  schemaDrift?: boolean;
  badCount?: boolean;
  path?: string;
  yieldSpacingReview?: unknown;
  /** Adds crops, a growing type and a cultivar with and without watering guidance. */
  gardenChecks?: boolean;
}

/**
 * Records for garden checks: Check crop with bilingual watering guidance from a source named
 * by its URL, its growing type without guidance, a cultivar of that growing type with guidance
 * recorded in one language from a source with a real name, and Bare crop without guidance.
 */
function gardenCheckRecords() {
  const common = { status: 'active', evidenceReferenceIds: ['evidence'] };
  const name = (id: string, subject: string, languageTag: string, value: string) => ({
    evidenceReferenceIds: ['evidence'],
    id,
    subject: { type: 'plant-concept', id: subject },
    languageTag,
    value,
    kind: 'common',
    preferred: true,
  });
  const reference = (id: string, sourceId: string, locator: string) => ({
    id,
    locator,
    sourceRecordKey: {
      source: { sourceId, sourceManifestId: 'source_manifest', sourceReleaseId: 'release' },
      recordId: id,
    },
    rights: {
      licenceId: 'licence',
      decision: 'pending-review',
      reason: 'Synthetic fixture',
      reviewId: 'rights_review',
    },
  });
  return {
    'plant-concept': [
      { ...common, id: 'check_crop', kind: 'generic' },
      {
        ...common,
        id: 'check_growing_type',
        kind: 'growing-type',
        parentPlantConceptId: 'check_crop',
      },
      { ...common, id: 'bare_crop', kind: 'generic' },
    ],
    cultivar: [
      {
        ...common,
        id: 'check_cultivar',
        plantConceptId: 'check_growing_type',
        denomination: 'Check cultivar',
      },
    ],
    'localized-name': [
      name('name_check_crop', 'check_crop', 'en', 'Check crop'),
      name('name_check_crop_french', 'check_crop', 'fr', 'Culture de contrôle'),
      name('name_check_growing_type', 'check_growing_type', 'en', 'Check growing type'),
      name('name_bare_crop', 'bare_crop', 'en', 'Bare crop'),
    ],
    'plant-fact': [
      {
        ...common,
        id: 'check_crop_watering',
        evidenceReferenceIds: ['check_evidence_url'],
        subject: { type: 'plant-concept', id: 'check_crop' },
        predicate: 'watering_guidance',
        contextId: 'check_context',
        reviewId: 'content_review',
        value: {
          sourceSetting: { en: 'Outdoor soil culture', fr: 'Culture en pleine terre' },
          qualifications: [{ en: 'No local dose', fr: 'Aucune dose locale' }],
          steps: [
            {
              role: 'irrigation',
              guidance: { en: 'Keep moisture steady.', fr: 'Gardez une humidité régulière.' },
              stage: { en: 'Summer growth', fr: 'Croissance estivale' },
              allOfConditions: [{ en: 'Dry weather', fr: 'Temps sec' }],
            },
          ],
        },
      },
      {
        ...common,
        id: 'check_cultivar_watering',
        evidenceReferenceIds: ['check_evidence_named'],
        subject: { type: 'cultivar', id: 'check_cultivar' },
        predicate: 'watering_guidance',
        contextId: 'context',
        reviewId: 'content_review',
        value: {
          steps: [
            {
              role: 'irrigation',
              guidance: 'Keep the seedbed moist until emergence.',
              stage: 'sowing to emergence',
            },
          ],
        },
      },
    ],
    'cultivation-context': [
      {
        id: 'check_context',
        geographicScope: { type: 'unknown' },
        growingSystem: 'outdoor',
        propagation: 'unknown',
        soilOrContainer: 'in_ground',
      },
    ],
    'evidence-reference': [
      reference('check_evidence_url', 'check_source_url', 'Watering'),
      reference('check_evidence_named', 'check_source_named', 'Sowing'),
    ],
    source: [
      { id: 'check_source_url', name: 'Review evidence: https://www.seeds.example/carrot' },
      {
        id: 'check_source_named',
        name: 'Fixture plant database',
        homepage: 'https://plants.example/',
      },
    ],
  };
}

export function previewFixture(options: FixtureOptions = {}): Map<string, Buffer> {
  const { $schema, $id, $defs: schemas } = readCatalogSchemaBundle();
  if (options.schemaDrift) {
    schemas[prefix + 'source']!.title = 'Different source contract';
  }

  const common = { status: 'active', evidenceReferenceIds: ['evidence'] };
  const subject = { type: 'plant-concept', id: 'plant' };
  const fact = {
    ...common,
    id: 'fact',
    subject,
    predicate: 'frost_sensitivity',
    value: 'sensitive',
    contextId: options.brokenReference
      ? 'missing'
      : options.wrongReferenceType
        ? 'source'
        : 'context',
    reviewId: 'content_review',
  };
  const chunks = {
    'plant-concept': [
      { ...common, id: 'plant', kind: 'generic' },
      { ...common, id: 'growing_type', kind: 'growing-type', parentPlantConceptId: 'plant' },
    ],
    cultivar: [
      { ...common, id: 'cultivar', plantConceptId: 'plant', denomination: 'Fixture cultivar' },
    ],
    'localized-name': [
      ...(options.bilingual
        ? [
            {
              evidenceReferenceIds: ['evidence'],
              id: 'alias',
              subject,
              languageTag: 'fr',
              value: 'French alias',
              kind: 'alias',
              preferred: false,
            },
            {
              evidenceReferenceIds: ['evidence'],
              id: 'name_french',
              subject,
              languageTag: 'fr-FR',
              value: 'French fixture plant',
              kind: 'common',
              preferred: true,
            },
            {
              evidenceReferenceIds: ['evidence'],
              id: 'name_growing_type',
              subject: { ...subject, id: 'growing_type' },
              languageTag: 'en',
              value: 'English growing type',
              kind: 'common',
              preferred: true,
            },
          ]
        : []),
      {
        id: 'name',
        subject,
        languageTag: 'en',
        value: 'Fixture plant',
        kind: 'common',
        preferred: true,
        evidenceReferenceIds: ['evidence'],
      },
    ],
    'plant-fact': [
      options.invalidRecord ? { ...fact, value: 'invalid' } : fact,
      { ...fact, id: options.duplicateId ? 'fact' : 'alternative', value: 'tolerant' },
      ...(options.bilingual
        ? [
            {
              ...fact,
              id: 'bilingual_fact',
              predicate: 'horticultural_classification',
              value: {
                basis: 'crop-use',
                groups: [
                  { en: 'English display text', fr: 'French display text' },
                  'Recorded display text',
                ],
              },
            },
          ]
        : []),
    ],
    'cultivation-rule': [
      {
        ...common,
        id: 'rule',
        subject: { type: 'cultivar', id: 'cultivar' },
        contextId: 'context',
        action: 'transplant',
        reviewId: 'content_review',
        timing: {
          type: 'relative-day-window',
          anchor: 'last_spring_frost',
          startOffsetDays: 14,
          endOffsetDays: 42,
        },
      },
    ],
    'cultivation-context': [
      {
        id: 'context',
        geographicScope: { type: 'unknown' },
        growingSystem: 'outdoor',
        propagation: 'transplant',
      },
    ],
    'evidence-reference': [
      {
        id: 'evidence',
        locator: 'fixture://source',
        sourceRecordKey: {
          source: {
            sourceId: 'source',
            sourceManifestId: 'source_manifest',
            sourceReleaseId: 'release',
          },
          recordId: 'fixture_record',
        },
        rights: {
          licenceId: 'licence',
          decision: 'pending-review',
          reason: 'Synthetic fixture',
          reviewId: 'rights_review',
        },
      },
    ],
    source: [{ id: 'source', name: 'Synthetic fixture source' }],
    licence: [
      {
        id: 'licence',
        name: 'Fixture licence',
        expression: 'UNLICENSED',
        referenceLocator: 'fixture://licence',
        commercialUse: 'unknown',
        attributionRequired: false,
      },
    ],
    review: [
      { id: 'rights_review', purpose: 'rights', status: 'unreviewed' },
      {
        id: 'content_review',
        purpose: 'content',
        status: 'accepted',
        reviewedAt: '2026-11-17T00:00:00Z',
        reviewerId: 'fixture_reviewer',
      },
    ],
  };
  if (options.gardenChecks) {
    for (const [kind, records] of Object.entries(gardenCheckRecords())) {
      chunks[kind as keyof typeof chunks].push(...(records as never[]));
    }
  }
  const files = new Map<string, Buffer>();
  const integrity = (path: string, bytes: Buffer) => {
    files.set(path, bytes);
    return {
      path,
      byteSize: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  };
  const chunkDescriptors = Object.entries(chunks).map(([kind, records]) => ({
    ...integrity(
      kind === 'plant-fact' && options.path ? options.path : kind + '.jsonl.gz',
      gzipSync(records.map((row) => JSON.stringify(row) + '\n').join('')),
    ),
    kind: 'jsonl-gzip',
    schemaId: prefix + kind,
    mediaType: 'application/x-ndjson',
    contentEncoding: 'gzip',
    entryCount: kind === 'plant-fact' && options.badCount ? records.length + 1 : records.length,
  }));
  const sourceManifests = [
    {
      id: 'source_manifest',
      provider: { id: 'fixture_provider', name: 'Fixture provider' },
      release: { identifier: 'release' },
      resources: [
        { locator: 'fixture://release', checksum: { algorithm: 'sha256', value: '0'.repeat(64) } },
      ],
      licenceReview: {
        status: 'unreviewed',
        declaredLicence: 'UNLICENSED',
        evidenceLocator: 'fixture://rights',
      },
      profileEligibility: [
        { profile: 'dev-validation', decision: 'pending-review', reason: 'Synthetic fixture' },
      ],
    },
  ];
  const metadata = [
    {
      ...integrity('schemas.json', Buffer.from(JSON.stringify({ $schema, $id, $defs: schemas }))),
      kind: 'schema',
      schemaId: prefix + 'audit-bundle',
      role: 'schemas',
      mediaType: 'application/json',
    },
    {
      ...integrity('source-manifests.json', Buffer.from(JSON.stringify(sourceManifests))),
      kind: 'json-document',
      role: 'other',
      mediaType: 'application/json',
    },
  ];
  if (options.yieldSpacingReview !== undefined) {
    metadata.push({
      ...integrity(
        'yield-and-spacing-review.json',
        Buffer.from(JSON.stringify(options.yieldSpacingReview)),
      ),
      kind: 'json-document',
      role: 'other',
      mediaType: 'application/json',
    });
  }
  files.set(
    'manifest.json',
    Buffer.from(
      JSON.stringify({
        catalogVersion: options.version ?? '1.0.0',
        schemaVersion: options.schemaVersion ?? '1.0.0',
        minimumConsumerVersion: options.minimumConsumerVersion ?? '0.0.0',
        generatedAt: '2026-11-17T00:00:00Z',
        profile: options.profile ?? 'dev-validation',
        requiredArtifacts: [...chunkDescriptors, ...metadata],
        optionalArtifacts: [],
      }),
    ),
  );
  return files;
}
