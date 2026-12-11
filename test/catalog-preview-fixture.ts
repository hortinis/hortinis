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
  /**
   * Adds crops, a growing type and a cultivar with and without watering guidance, and the
   * germination and time-to-harvest facts of the sowing checks.
   */
  gardenChecks?: boolean;
  /**
   * With `gardenChecks`, a later release of the same records: Check crop's watering guidance
   * reads differently and the cultivar's guidance has an unreviewed content review.
   */
  revisedGuidance?: boolean;
  /**
   * Adds the `frost_sensitivity` facts of the forecast's frost alert: see
   * `gardenForecastRecords`.
   */
  gardenForecast?: boolean;
}

/**
 * Sowing check facts: Check crop germinates in 3 to 4 days at 26 °C and has harvest guidance
 * with a time from germination (4 weeks), a conditioned time from sowing, a time from planting
 * sets, a time in months and a time from flowering; the cultivar has its own time from sowing
 * (120 to 150 days); Transplant crop has a first harvest 65 to 90 days after transplanting.
 */
function sowingCheckFacts(common: { status: string; evidenceReferenceIds: string[] }) {
  const fact = (id: string, subject: { type: string; id: string }, predicate: string) => ({
    ...common,
    id,
    evidenceReferenceIds: ['check_evidence_named'],
    subject,
    predicate,
    contextId: 'context',
    reviewId: 'content_review',
  });
  const time = (start: string, duration: object, extra: object = {}) => ({
    role: 'time-to-harvest',
    start,
    end: 'harvest',
    duration,
    ...extra,
  });
  return [
    {
      ...fact(
        'check_crop_germination',
        { type: 'plant-concept', id: 'check_crop' },
        'germination_profile',
      ),
      value: {
        duration: { minimum: 3, maximum: 4, unit: 'd' },
        temperature: { optimum: 26, unit: 'Cel' },
      },
    },
    {
      ...fact(
        'check_crop_harvest',
        { type: 'plant-concept', id: 'check_crop' },
        'harvest_guidance',
      ),
      evidenceReferenceIds: ['check_evidence_url'],
      value: {
        operation: 'harvest-timing',
        part: 'root',
        guidance: {
          en: 'Harvest at least 4 weeks after germination.',
          fr: 'Récolter au moins 4 semaines après la levée.',
        },
        timing: [
          time('germination', { minimum: 4, unit: 'wk' }),
          time('sowing', { minimum: 3, unit: 'wk' }, { condition: 'Early sowings' }),
          time('planting-sets', { minimum: 10, unit: 'wk' }),
          time('sowing', { minimum: 2, maximum: 3, unit: 'mo' }),
          time('flowering', { minimum: 2, unit: 'wk' }),
        ],
      },
    },
    {
      ...fact(
        'check_cultivar_harvest',
        { type: 'cultivar', id: 'check_cultivar' },
        'harvest_guidance',
      ),
      value: {
        operation: 'harvest-timing',
        part: 'root',
        guidance: 'Harvest 120 to 150 days after sowing.',
        timing: [time('sowing', { minimum: 120, maximum: 150, unit: 'd' })],
      },
    },
    {
      ...fact(
        'transplant_crop_first_harvest',
        { type: 'plant-concept', id: 'transplant_crop' },
        'days_to_first_harvest',
      ),
      value: { anchor: 'after_transplant', minimum: 65, maximum: 90, unit: 'd' },
    },
  ];
}

/**
 * Records for the forecast's frost alert: Frost crop is sensitive and its growing type has no
 * value of its own; Hardy cultivar, a cultivar of Frost crop, is hardy; Hardy crop is hardy;
 * Tolerant crop is tolerant; Silent crop has no value; Tomato and Basil are sensitive, so a
 * test can match the forecast table of the design reference.
 */
function gardenForecastRecords() {
  const common = { status: 'active', evidenceReferenceIds: ['evidence'] };
  const concept = (id: string, extra: object = {}) => ({
    ...common,
    id,
    kind: 'generic',
    ...extra,
  });
  const name = (subject: string, languageTag: string, value: string) => ({
    evidenceReferenceIds: ['evidence'],
    id: `name_${subject}_${languageTag}`,
    subject: { type: 'plant-concept', id: subject },
    languageTag,
    value,
    kind: 'common',
    preferred: true,
  });
  const frost = (subject: string, value: string, type = 'plant-concept') => ({
    ...common,
    id: `${subject}_frost`,
    evidenceReferenceIds: ['forecast_evidence'],
    subject: { type, id: subject },
    predicate: 'frost_sensitivity',
    contextId: 'context',
    reviewId: 'content_review',
    value,
  });
  return {
    'plant-concept': [
      concept('frost_crop'),
      concept('frost_growing_type', { kind: 'growing-type', parentPlantConceptId: 'frost_crop' }),
      concept('hardy_crop'),
      concept('tolerant_crop'),
      concept('silent_crop'),
      concept('tomato_crop'),
      concept('basil_crop'),
    ],
    cultivar: [
      {
        ...common,
        id: 'hardy_cultivar',
        plantConceptId: 'frost_crop',
        denomination: 'Hardy cultivar',
      },
    ],
    'localized-name': [
      name('frost_crop', 'en', 'Frost crop'),
      name('frost_crop', 'fr', 'Culture gélive'),
      name('frost_growing_type', 'en', 'Frost growing type'),
      name('hardy_crop', 'en', 'Hardy crop'),
      name('hardy_crop', 'fr', 'Culture rustique'),
      name('tolerant_crop', 'en', 'Tolerant crop'),
      name('silent_crop', 'en', 'Silent crop'),
      name('tomato_crop', 'en', 'Tomato'),
      name('tomato_crop', 'fr', 'Tomate'),
      name('basil_crop', 'en', 'Basil'),
      name('basil_crop', 'fr', 'Basilic'),
    ],
    'plant-fact': [
      frost('frost_crop', 'sensitive'),
      frost('hardy_cultivar', 'hardy', 'cultivar'),
      frost('hardy_crop', 'hardy'),
      frost('tolerant_crop', 'tolerant'),
      frost('tomato_crop', 'sensitive'),
      frost('basil_crop', 'sensitive'),
    ],
    'evidence-reference': [
      {
        id: 'forecast_evidence',
        locator: 'Frost',
        sourceRecordKey: {
          source: {
            sourceId: 'forecast_source',
            sourceManifestId: 'source_manifest',
            sourceReleaseId: 'release',
          },
          recordId: 'forecast_evidence',
        },
        rights: {
          licenceId: 'licence',
          decision: 'pending-review',
          reason: 'Synthetic fixture',
          reviewId: 'rights_review',
        },
      },
    ],
    source: [{ id: 'forecast_source', name: 'Review evidence: https://www.frost.example/crops' }],
  };
}

/**
 * Records for garden checks: Check crop with bilingual watering guidance from a source named
 * by its URL, its growing type without guidance, a cultivar of that growing type with guidance
 * recorded in one language from a source with a real name, Bare crop without guidance, and
 * the sowing check facts. A revised release changes the crop's guidance text and leaves the
 * cultivar's guidance unreviewed.
 */
function gardenCheckRecords(revised: boolean) {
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
      { ...common, id: 'transplant_crop', kind: 'generic' },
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
      name('name_transplant_crop', 'transplant_crop', 'en', 'Transplant crop'),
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
              guidance: revised
                ? {
                    en: 'Water deeply once a week.',
                    fr: 'Arrosez en profondeur une fois par semaine.',
                  }
                : { en: 'Keep moisture steady.', fr: 'Gardez une humidité régulière.' },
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
        reviewId: revised ? 'content_review_pending' : 'content_review',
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
      ...sowingCheckFacts(common),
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
    review: revised
      ? [{ id: 'content_review_pending', purpose: 'content', status: 'unreviewed' }]
      : [],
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
    for (const [kind, records] of Object.entries(gardenCheckRecords(!!options.revisedGuidance))) {
      chunks[kind as keyof typeof chunks].push(...(records as never[]));
    }
  }
  if (options.gardenForecast) {
    for (const [kind, records] of Object.entries(gardenForecastRecords())) {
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
