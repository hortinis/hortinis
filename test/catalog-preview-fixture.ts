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
  /** Adds the sowing and planting windows of the crop project form: see `gardenPlanRecords`. */
  gardenPlan?: boolean;
  /** With `gardenChecks`, adds the facts of the growing guide: see `gardenGuideFacts`. */
  gardenGuide?: boolean;
  /** Adds the spacings and yields of the season draft: see `gardenSeasonRecords`. */
  gardenSeason?: boolean;
  /** Adds the crops of automatic planning: see `gardenPlanningRecords`. */
  gardenPlanning?: boolean;
}

/**
 * Facts for the growing guide. Care: Check crop has a "Do not" and alternatives, its growing type
 * has a pinching action, Bare crop has an observation without actions. Feeding and Site: Check
 * crop, with unresolved rates and a place to avoid. Traits: the growing type and the cultivar,
 * with a French-only rating. Spacing: one default for planting Check crop. Descriptions: Check crop and the cultivar, not the growing type.
 */
function gardenGuideFacts() {
  const plantFact = (
    id: string,
    subject: { type: string; id: string },
    predicate: string,
    value: object,
  ) => ({
    status: 'active',
    id,
    evidenceReferenceIds: ['check_evidence_url'],
    subject,
    predicate,
    contextId: 'check_context',
    reviewId: 'content_review',
    value,
  });
  const concept = (id: string) => ({ type: 'plant-concept', id });
  const cultivar = { type: 'cultivar', id: 'check_cultivar' };
  const fact = (id: string, subject: string, value: object) =>
    plantFact(id, concept(subject), 'care_guidance', {
      evaluation: 'observation-dependent',
      ...value,
    });
  return [
    plantFact('check_crop_description', concept('check_crop'), 'display_description', {
      description: {
        en: 'A leafy check crop, picked young.',
        fr: 'Une culture témoin à feuilles, cueillie jeune.',
      },
    }),
    plantFact('check_cultivar_description', cultivar, 'cultivar_description', {
      description: { en: 'A compact, early variety.', fr: 'Une variété compacte et précoce.' },
    }),
    plantFact('check_crop_default_spacing', concept('check_crop'), 'default_spacing', {
      method: 'planted',
      withinRow: { amount: 25, unit: 'cm' },
      betweenRow: { amount: 30, unit: 'cm' },
    }),
    plantFact('check_crop_feeding', concept('check_crop'), 'nutrition_guidance', {
      evaluation: 'source-guidance-only',
      relationship: 'independent',
      actions: [
        {
          action: 'apply-planting-fertilizer-benchmark',
          prerequisites: ['soil-texture', 'product-label'],
          purpose: 'increase-yield',
          formulationExamples: [
            { soilTexture: 'heavier', sourceGrade: '16-20-0' },
            { soilTexture: 'lighter', sourceGrade: '10-30-10' },
          ],
          amount: {
            basis: 'product-mass',
            approximate: true,
            original: [
              { value: 7, unit: 'g' },
              { value: 0.25, unit: 'oz' },
            ],
            per: 'seed-piece',
            period: 'per-application',
          },
          timing: { kind: 'season', cue: { en: 'At planting', fr: 'À la plantation' } },
          placement: {
            locations: ['planting-row'],
            soilBetweenProductAndSeedPiece: [{ value: 2.5, unit: 'cm' }],
          },
          unresolvedSourceRates: [{ printed: '200dg/ha', issue: 'ambiguous-area-unit' }],
        },
      ],
    }),
    plantFact('check_crop_site', concept('check_crop'), 'site_guidance', {
      options: [
        { role: 'preferred', light: 'full_sun', texture: 'loam', drainage: 'well_drained' },
        { role: 'avoid', qualification: { en: 'Windy places.', fr: 'Les endroits venteux.' } },
      ],
    }),
    plantFact('check_growing_type_traits', concept('check_growing_type'), 'variety_traits', {
      traits: [{ trait: 'habit', text: { en: 'Bushy', fr: 'Buissonnant' } }],
    }),
    plantFact('check_cultivar_traits', cultivar, 'variety_traits', {
      traits: [
        { trait: 'shape', part: 'leaf', text: { en: 'Oval', fr: 'Ovale' } },
        {
          trait: 'vigour',
          rating: { label: 'Moyenne', scheme: 'SEMAE/FN3PT reference', score: 5 },
        },
      ],
    }),
    fact('check_crop_care', 'check_crop', {
      groups: [
        {
          relationship: 'independent',
          actions: [
            {
              action: 'maintenance-prune',
              strength: 'prohibited',
              target: { en: 'old stems', fr: 'vieilles tiges' },
              method: { en: 'Do not cut into old wood.', fr: 'Ne taillez pas le vieux bois.' },
            },
          ],
        },
        {
          relationship: 'alternatives',
          actions: [
            { action: 'mulch', strength: 'optional', target: { en: 'soil', fr: 'sol' } },
            { action: 'remove-weeds', strength: 'optional', target: { en: 'weeds', fr: 'herbes' } },
          ],
        },
      ],
    }),
    fact('check_growing_type_care', 'check_growing_type', {
      groups: [
        {
          relationship: 'independent',
          actions: [
            { action: 'pinch', strength: 'recommended', target: { en: 'tips', fr: 'extrémités' } },
          ],
        },
      ],
    }),
    fact('bare_crop_care', 'bare_crop', {
      observations: [
        { kind: 'risk', text: { en: 'Pots may become leggy.', fr: 'Les pots peuvent filer.' } },
      ],
    }),
  ];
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
 * Cultivation rules for crop projects. Plan crop, a growing type of Plan family, has a window
 * to sow under cover and one to sow or plant outdoors for Bordeaux, a harvest window, a window
 * relative to the last frost, a conditional season for Saint-Étienne, a rejected window and a
 * window that a later one supersedes. Plan cultivar has its own window; Plan family has one
 * calendar window and one conditional season, which is not shown for a broader crop.
 */
function gardenPlanRecords() {
  const common = { status: 'active', evidenceReferenceIds: ['plan_evidence'] };
  const name = (subject: string, languageTag: string, value: string) => ({
    evidenceReferenceIds: ['plan_evidence'],
    id: `name_${subject}_${languageTag}`,
    subject: { type: 'plant-concept', id: subject },
    languageTag,
    value,
    kind: 'common',
    preferred: true,
  });
  const window = (start: [number, number], end: [number, number]) => ({
    type: 'calendar-date-window',
    start: { day: start[0], month: start[1] },
    end: { day: end[0], month: end[1] },
  });
  const rule = (
    id: string,
    subject: string,
    action: string,
    timing: object,
    extra: object = {},
    type = 'plant-concept',
  ) => ({
    ...common,
    id,
    subject: { type, id: subject },
    contextId: 'plan_outdoor',
    action,
    reviewId: 'content_review',
    timing,
    ...extra,
  });
  const season = {
    type: 'conditional-season',
    season: 'early-summer',
    evaluation: 'local-observation-required',
    applicability: 'exact-subject-only',
    confidence: 'moderate',
    limitations: { en: 'No latest date.', fr: 'Aucune date limite.' },
    allOf: [
      {
        type: 'frost-risk-passed',
        key: 'frost',
        guidance: { en: 'Wait until frost risk has passed.', fr: 'Attendez la fin des gelées.' },
      },
      {
        type: 'qualitative',
        key: 'hardening',
        appliesTo: 'transplant',
        guidance: { en: 'Harden off plants.', fr: 'Endurcissez les plants.' },
      },
      {
        type: 'air-temperature-threshold',
        operator: 'reliably-above',
        temperature: { unit: 'Cel', value: 12 },
      },
      {
        type: 'soil-temperature-threshold',
        operator: 'at-least',
        temperature: { unit: 'Cel', value: 10 },
      },
    ],
  };
  return {
    'plant-concept': [
      { ...common, id: 'plan_family', kind: 'generic' },
      { ...common, id: 'plan_crop', kind: 'growing-type', parentPlantConceptId: 'plan_family' },
    ],
    cultivar: [
      {
        ...common,
        id: 'plan_cultivar',
        plantConceptId: 'plan_crop',
        denomination: 'Plan cultivar',
      },
    ],
    'localized-name': [
      name('plan_family', 'en', 'Plan family'),
      name('plan_crop', 'en', 'Plan crop'),
      name('plan_crop', 'fr', 'Culture prévue'),
    ],
    'cultivation-rule': [
      rule('plan_rule_outdoors', 'plan_crop', 'establish_outdoors', window([15, 4], [16, 6])),
      rule(
        'plan_rule_under_cover',
        'plan_crop',
        'sow_indoors_or_undercover',
        window([15, 3], [16, 4]),
        {
          contextId: 'plan_under_cover',
        },
      ),
      rule('plan_rule_harvest', 'plan_crop', 'harvest', window([1, 7], [30, 9])),
      rule('plan_rule_relative', 'plan_crop', 'transplant', {
        type: 'relative-day-window',
        anchor: 'last_spring_frost',
        startOffsetDays: 7,
        endOffsetDays: 28,
      }),
      rule('plan_rule_season', 'plan_crop', 'transplant', season, { contextId: 'plan_local' }),
      rule('plan_rule_rejected', 'plan_crop', 'direct_sow', window([1, 5], [31, 5]), {
        reviewId: 'plan_rejected_review',
      }),
      rule('plan_rule_old', 'plan_crop', 'direct_sow', window([1, 4], [30, 4])),
      rule('plan_rule_new', 'plan_crop', 'direct_sow', window([10, 4], [10, 5]), {
        supersedesRuleIds: ['plan_rule_old'],
      }),
      rule(
        'plan_rule_cultivar',
        'plan_cultivar',
        'establish_outdoors',
        window([1, 5], [31, 5]),
        {},
        'cultivar',
      ),
      rule(
        'plan_rule_family',
        'plan_family',
        'sow_indoors_or_undercover',
        window([15, 10], [30, 3]),
      ),
      rule('plan_rule_family_season', 'plan_family', 'direct_sow', season, {
        contextId: 'plan_local',
      }),
    ],
    'cultivation-context': [
      {
        id: 'plan_outdoor',
        geographicScope: { type: 'specified', geographicContextIds: ['plan_bordeaux'] },
        growingSystem: 'outdoor',
        propagation: 'unknown',
        observation: {
          qualifications: [
            { en: '2017 is a carrier year.', fr: '2017 est une année de référence.' },
          ],
        },
      },
      {
        id: 'plan_under_cover',
        geographicScope: { type: 'specified', geographicContextIds: ['plan_bordeaux'] },
        growingSystem: 'indoor_or_undercover',
        propagation: 'unknown',
      },
      {
        id: 'plan_local',
        geographicScope: { type: 'specified', geographicContextIds: ['plan_saint_etienne'] },
        growingSystem: 'outdoor',
        propagation: 'transplant',
      },
    ],
    'geographic-context': [
      {
        ...common,
        id: 'plan_bordeaux',
        kind: 'catalog-scope',
        name: { en: 'France (Bordeaux)', fr: 'France (Bordeaux)' },
      },
      {
        ...common,
        id: 'plan_saint_etienne',
        kind: 'source-location',
        name: { en: 'Saint-Étienne, Loire, France', fr: 'Saint-Étienne, Loire, France' },
      },
    ],
    'evidence-reference': [
      {
        id: 'plan_evidence',
        locator: 'PlantingCalendar.xlsx!LUS!F68:G68',
        sourceRecordKey: {
          source: {
            sourceId: 'plan_source',
            sourceManifestId: 'source_manifest',
            sourceReleaseId: 'release',
          },
          recordId: 'plan_evidence',
        },
        rights: {
          licenceId: 'licence',
          decision: 'pending-review',
          reason: 'Synthetic fixture',
          reviewId: 'rights_review',
        },
      },
    ],
    source: [
      { id: 'plan_source', name: 'GROW Edible Plant Database', homepage: 'https://grow.example/' },
    ],
    review: [
      {
        id: 'plan_rejected_review',
        purpose: 'content',
        status: 'rejected',
        reviewedAt: '2026-11-17T00:00:00Z',
        reviewerId: 'fixture_reviewer',
      },
    ],
  };
}

/**
 * Records for season estimates. Season crop, a growing type of Season family, has one yield, a
 * window for Bordeaux and three spacings, one of them in metres, plus a step with only one
 * distance. Its Season cultivar has its own yield, which does not say how it was weighed. Season
 * family has a greenhouse spacing and no yield. The default spacing for sowing is on Season crop,
 * the one for planting on Season family. Twin crop has two yields, Chamber crop one from a growth chamber and Silent season
 * crop nothing.
 */
function gardenSeasonRecords() {
  const common = { status: 'active', evidenceReferenceIds: ['season_evidence'] };
  const concept = (id: string, extra: object = {}) => ({
    ...common,
    id,
    kind: 'generic',
    ...extra,
  });
  const name = (subject: string, languageTag: string, value: string) => ({
    evidenceReferenceIds: ['season_evidence'],
    id: `name_${subject}_${languageTag}`,
    subject: { type: 'plant-concept', id: subject },
    languageTag,
    value,
    kind: 'common',
    preferred: true,
  });
  const fact = (
    id: string,
    subject: string,
    predicate: string,
    contextId: string,
    value: object,
    type = 'plant-concept',
  ) => ({
    ...common,
    id,
    subject: { type, id: subject },
    predicate,
    contextId,
    reviewId: 'content_review',
    value,
  });
  const harvest = (amount: object) => ({
    ...amount,
    unit: 'kg/m2',
    areaBasis: 'planted-area',
    massBasis: 'total-fresh-before-grading',
    timeBasis: 'crop-cycle',
    harvestedPart: { en: 'root', fr: 'racine' },
  });
  const defaultSpacing = (method: string, withinRow: number, betweenRow: number) => ({
    method,
    withinRow: { amount: withinRow, unit: 'cm' },
    betweenRow: { amount: betweenRow, unit: 'cm' },
  });
  const step = (withinRow: object, betweenRows: object, extra: object = {}) => ({
    action: 'establish',
    material: 'seedling',
    layout: 'rows',
    setting: 'outdoor',
    dimensions: [
      { role: 'within-row', quantity: withinRow },
      { role: 'between-row', quantity: betweenRows },
    ],
    ...extra,
  });
  const establishment = (steps: object[], extra: object = {}) => ({
    evaluation: 'observation-dependent',
    series: steps.map((item) => ({ steps: [item] })),
    ...extra,
  });
  const context = (id: string, en: string, fr: string) => ({
    id,
    geographicScope: { type: 'specified', geographicContextIds: ['season_place'] },
    growingSystem: 'unknown',
    propagation: 'unknown',
    observation: {
      qualifications: [{ en: `Growing system: ${en}`, fr: `Système de culture : ${fr}` }],
    },
  });
  const cm = (minimum: number, maximum = minimum) =>
    minimum === maximum ? { amount: minimum, unit: 'cm' } : { minimum, maximum, unit: 'cm' };
  return {
    'plant-concept': [
      concept('season_family'),
      concept('season_crop', { kind: 'growing-type', parentPlantConceptId: 'season_family' }),
      concept('twin_crop'),
      concept('chamber_crop'),
      concept('silent_season_crop'),
    ],
    cultivar: [
      {
        ...common,
        id: 'season_cultivar',
        plantConceptId: 'season_crop',
        denomination: 'Season cultivar',
      },
    ],
    'localized-name': [
      name('season_family', 'en', 'Season family'),
      name('season_crop', 'en', 'Season crop'),
      name('season_crop', 'fr', 'Culture de saison'),
      name('twin_crop', 'en', 'Twin crop'),
      name('twin_crop', 'fr', 'Culture à deux rendements'),
      name('chamber_crop', 'en', 'Chamber crop'),
      name('chamber_crop', 'fr', 'Culture en chambre'),
      name('silent_season_crop', 'en', 'Silent season crop'),
      name('silent_season_crop', 'fr', 'Culture sans données'),
    ],
    'plant-fact': [
      fact(
        'season_crop_yield',
        'season_crop',
        'yield',
        'season_field',
        harvest({ minimum: 5, maximum: 8 }),
      ),
      fact(
        'season_cultivar_yield',
        'season_cultivar',
        'yield',
        'season_field',
        { ...harvest({ amount: 5.2 }), massBasis: 'not-stated' },
        'cultivar',
      ),
      fact(
        'season_crop_default',
        'season_crop',
        'default_spacing',
        'season_outdoor',
        defaultSpacing('sown', 5, 30),
      ),
      fact(
        'season_family_default',
        'season_family',
        'default_spacing',
        'season_outdoor',
        defaultSpacing('planted', 25, 25),
      ),
      fact('twin_flat_yield', 'twin_crop', 'yield', 'season_flat', harvest({ amount: 2.52 })),
      fact('twin_ridge_yield', 'twin_crop', 'yield', 'season_field', harvest({ amount: 3.3 })),
      fact(
        'chamber_yield',
        'chamber_crop',
        'yield',
        'season_chamber',
        harvest({ minimum: 1.91, maximum: 3.72 }),
      ),
      fact(
        'season_crop_rows',
        'season_crop',
        'establishment_guidance',
        'season_field',
        establishment([
          step(cm(5, 7.5), cm(15, 30), {
            guidance: { en: 'Final stand for sown rows.', fr: 'Peuplement final des rangs semés.' },
          }),
        ]),
      ),
      fact(
        'season_crop_types',
        'season_crop',
        'establishment_guidance',
        'season_field',
        establishment(
          [
            step(cm(15, 20), cm(15), { allOfConditions: [{ en: 'Large roots', fr: 'Gros' }] }),
            step(
              { minimum: 1, maximum: 1.5, unit: 'm' },
              { amount: 3, unit: 'm', approximate: true },
            ),
          ],
          {
            seriesRelationship: 'alternatives',
            applicabilityPath: [{ en: 'Winter type', fr: 'Type d’hiver' }],
            sourceSetting: { en: 'Home garden', fr: 'Jardin familial' },
          },
        ),
      ),
      fact(
        'season_crop_thinning',
        'season_crop',
        'establishment_guidance',
        'season_field',
        establishment([
          {
            action: 'thin',
            material: 'seedling',
            dimensions: [{ role: 'final-spacing', quantity: cm(5) }],
          },
        ]),
      ),
      fact(
        'season_family_block',
        'season_family',
        'establishment_guidance',
        'season_field',
        establishment([step(cm(25, 30), cm(25, 30), { layout: 'block', setting: 'greenhouse' })]),
      ),
      fact(
        'twin_spacing',
        'twin_crop',
        'establishment_guidance',
        'season_field',
        establishment([step(cm(15), cm(30))]),
      ),
      fact(
        'chamber_spacing',
        'chamber_crop',
        'establishment_guidance',
        'season_field',
        establishment([step(cm(25), cm(30))]),
      ),
    ],
    'cultivation-rule': [
      {
        ...common,
        id: 'season_crop_window',
        subject: { type: 'plant-concept', id: 'season_crop' },
        contextId: 'season_outdoor',
        action: 'establish_outdoors',
        reviewId: 'content_review',
        timing: {
          type: 'calendar-date-window',
          start: { day: 15, month: 3 },
          end: { day: 16, month: 5 },
        },
      },
    ],
    'cultivation-context': [
      context('season_field', 'In-ground market garden', 'maraîchage en pleine terre'),
      context('season_flat', 'Outdoor field, flat ground', 'plein champ, terrain plat'),
      context(
        'season_chamber',
        'LED growth chamber with rockwool',
        'chambre de culture à LED avec laine de roche',
      ),
      {
        id: 'season_outdoor',
        geographicScope: { type: 'specified', geographicContextIds: ['season_place'] },
        growingSystem: 'outdoor',
        propagation: 'unknown',
      },
    ],
    'geographic-context': [
      {
        ...common,
        id: 'season_place',
        kind: 'source-location',
        name: { en: 'Bordeaux, France', fr: 'Bordeaux, France' },
      },
    ],
    'evidence-reference': [
      {
        id: 'season_evidence',
        locator: 'Table 3',
        sourceRecordKey: {
          source: {
            sourceId: 'season_source',
            sourceManifestId: 'source_manifest',
            sourceReleaseId: 'release',
          },
          recordId: 'season_evidence',
        },
        rights: {
          licenceId: 'licence',
          decision: 'pending-review',
          reason: 'Synthetic fixture',
          reviewId: 'rights_review',
        },
      },
    ],
    source: [{ id: 'season_source', name: 'Review evidence: https://www.season.example/trials' }],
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

/**
 * Records for automatic planning, shaped as in release 2026.12.22-internal-r13. Every crop but
 * the asparagus and the green manures has a family, a step, a sun need, a default spacing, a
 * yield and a picking period.
 *
 * - Planning tomato: planted, a second spacing, no time from planting, indoor sowing dates. Its growing type has
 *   nothing of its own, and the cultivar of that type only a time to harvest in months.
 * - Planning carrot: sown, two calendar windows and one counted from the autumn frost.
 * - Planning onion: sown and planted by default, with a time from each.
 * - Planning lettuce: planted, no calendar.
 * - Planning courgette: planted, a frost window of a single day.
 * - Planning bean: sown, a short picking period, for repeats.
 * - Planning asparagus: a perennial.
 * - Planning rye: a green manure cut in March and April, with an older guidance without a time.
 * - Planning clover: a green manure with two sowing seasons.
 */
function gardenPlanningRecords() {
  const common = { status: 'active', evidenceReferenceIds: ['planning_evidence'] };
  type Range = [minimum: number, maximum: number];
  type Day = [day: number, month: number];
  const both = (value: string) => ({ en: value, fr: value });
  const range = ([minimum, maximum]: Range, unit: string) => ({ minimum, maximum, unit });

  let facts = 0;
  const fact = (
    subject: string,
    predicate: string,
    value: unknown,
    contextId = 'planning_outdoor',
    type = 'plant-concept',
  ) => ({
    ...common,
    id: `${subject}_${predicate}_${++facts}`,
    subject: { type, id: subject },
    predicate,
    contextId,
    reviewId: 'content_review',
    value,
  });
  const time = (role: string, start: string, duration: object) => ({
    guidance: both(`${role} from ${start}`),
    operation: 'harvest-timing',
    part: 'fruit',
    timing: [
      { role, start, end: role === 'harvest-period' ? 'end-of-harvest' : 'harvest', duration },
    ],
  });
  /** The groups come from two sources, as in the release. */
  const rotation = (kind: 'group' | 'step', label: string, sourceId: string) => ({
    scheme: { field: `Hortinis rotation ${kind}`, sourceId },
    sourceLabel: both(label),
    status: 'classified',
  });
  const spacing = (subject: string, method: string, withinRow: number, betweenRow: number) =>
    fact(subject, 'default_spacing', {
      method,
      withinRow: { amount: withinRow, unit: 'cm' },
      betweenRow: { amount: betweenRow, unit: 'cm' },
    });
  const crop = (
    id: string,
    family: string,
    step: string,
    sun: string | string[],
    [method, withinRow, betweenRow]: [string, number, number],
    times: Record<string, Range>,
    picking: Range,
  ) => [
    fact(id, 'rotation_classification', rotation('group', family, 'planning_source')),
    fact(id, 'rotation_classification', rotation('step', step, 'planning_source')),
    fact(id, 'sun_requirement', sun),
    spacing(id, method, withinRow, betweenRow),
    fact(id, 'yield', {
      minimum: 2,
      maximum: 5,
      unit: 'kg/m2',
      areaBasis: 'planted-area',
      massBasis: 'not-stated',
      timeBasis: 'crop-cycle',
      harvestedPart: both('harvested part'),
    }),
    ...Object.entries(times).map(([start, days]) =>
      fact(id, 'harvest_guidance', time('time-to-harvest', start, range(days, 'd'))),
    ),
    fact(id, 'harvest_guidance', time('harvest-period', 'harvest', range(picking, 'wk'))),
  ];
  const care = (action: object) => ({
    evaluation: 'observation-dependent',
    groups: [
      {
        relationship: 'independent',
        actions: [{ strength: 'recommended', target: both('Cover crop'), ...action }],
      },
    ],
  });
  const stay = (weeks: Range, stage: string, months: number[] = []) =>
    care({
      action: 'terminate',
      allOfTiming: [
        { kind: 'after', anchor: { en: 'sowing', fr: 'semis' }, interval: range(weeks, 'wk') },
        { kind: 'before', anchor: both(stage) },
        ...(months.length ? [{ kind: 'calendar-months', months }] : []),
      ],
    });
  const wait = (interval: object) =>
    care({
      action: 'plant',
      allOfTiming: [
        {
          kind: 'after',
          anchor: { en: 'incorporation', fr: 'enfouissement' },
          interval: { ...interval, unit: 'wk' },
        },
      ],
    });

  let rules = 0;
  const rule = (
    subject: string,
    action: string,
    timing: object,
    contextId = 'planning_outdoor',
  ) => ({
    ...common,
    id: `${subject}_${action}_${++rules}`,
    subject: { type: 'plant-concept', id: subject },
    action,
    contextId,
    reviewId: 'content_review',
    timing,
  });
  const calendar = ([startDay, startMonth]: Day, [endDay, endMonth]: Day) => ({
    type: 'calendar-date-window',
    start: { day: startDay, month: startMonth },
    end: { day: endDay, month: endMonth },
  });
  const frost = (startOffsetDays: number, endOffsetDays: number, anchor = 'last_spring_frost') => ({
    type: 'relative-day-window',
    anchor,
    startOffsetDays,
    endOffsetDays,
  });

  const names: Record<string, [en: string, fr: string]> = {
    planning_tomato: ['Planning tomato', 'Tomate planifiée'],
    planning_cherry_tomato: ['Planning cherry tomato', 'Tomate cerise planifiée'],
    planning_carrot: ['Planning carrot', 'Carotte planifiée'],
    planning_onion: ['Planning onion', 'Oignon planifié'],
    planning_lettuce: ['Planning lettuce', 'Laitue planifiée'],
    planning_courgette: ['Planning courgette', 'Courgette planifiée'],
    planning_bean: ['Planning bean', 'Haricot planifié'],
    planning_asparagus: ['Planning asparagus', 'Asperge planifiée'],
    planning_rye: ['Planning rye', 'Seigle planifié'],
    planning_clover: ['Planning clover', 'Trèfle planifié'],
  };
  const context = (id: string, plantingSeason?: string) => ({
    id,
    geographicScope: { type: 'specified', geographicContextIds: ['planning_place'] },
    growingSystem: 'outdoor',
    propagation: 'unknown',
    ...(plantingSeason ? { plantingSeason } : {}),
  });
  return {
    'plant-concept': Object.keys(names).map((id) => ({
      ...common,
      id,
      ...(id === 'planning_cherry_tomato'
        ? { kind: 'growing-type', parentPlantConceptId: 'planning_tomato' }
        : { kind: 'generic' }),
    })),
    cultivar: [
      {
        ...common,
        id: 'planning_cultivar',
        plantConceptId: 'planning_cherry_tomato',
        denomination: 'Planning cultivar',
      },
    ],
    'localized-name': Object.entries(names).flatMap(([id, [en, fr]]) =>
      Object.entries({ en, fr }).map(([languageTag, value]) => ({
        evidenceReferenceIds: ['planning_evidence'],
        id: `name_${id}_${languageTag}`,
        subject: { type: 'plant-concept', id },
        languageTag,
        value,
        kind: 'common',
        preferred: true,
      })),
    ),
    'plant-fact': [
      ...crop(
        'planning_tomato',
        'Nightshade family',
        'Fruits',
        ['full_sun'],
        ['planted', 50, 100],
        { sowing: [120, 120] },
        [7, 11],
      ),
      fact('planning_tomato', 'establishment_guidance', {
        evaluation: 'observation-dependent',
        series: [
          {
            steps: [
              {
                action: 'establish',
                material: 'seedling',
                layout: 'rows',
                setting: 'outdoor',
                dimensions: [
                  { role: 'within-row', quantity: { amount: 60, unit: 'cm' } },
                  { role: 'between-row', quantity: { amount: 90, unit: 'cm' } },
                ],
              },
            ],
          },
        ],
      }),
      fact(
        'planning_cultivar',
        'harvest_guidance',
        time('time-to-harvest', 'sowing', range([3, 4], 'mo')),
        'planning_outdoor',
        'cultivar',
      ),
      ...crop(
        'planning_carrot',
        'Carrot family',
        'Roots',
        'full_sun',
        ['sown', 5, 30],
        { sowing: [84, 112] },
        [3, 3],
      ),
      ...crop(
        'planning_onion',
        'Onion family',
        'Roots',
        'full_sun',
        ['sown', 10, 30],
        { sowing: [180, 200], transplanting: [90, 120], 'planting-sets': [120, 150] },
        [6, 6],
      ),
      spacing('planning_onion', 'planted', 10, 25),
      ...crop(
        'planning_lettuce',
        'Lettuce family',
        'Leaves',
        ['full_sun', 'partial_shade'],
        ['planted', 25, 30],
        { sowing: [42, 56] },
        [2, 6],
      ),
      ...crop(
        'planning_courgette',
        'Squash family',
        'Fruits',
        'full_sun',
        ['planted', 100, 100],
        { sowing: [50, 70], transplanting: [35, 55] },
        [6, 12],
      ),
      ...crop(
        'planning_bean',
        'Pea family',
        'Beans',
        'full_sun',
        ['sown', 10, 40],
        { sowing: [55, 75] },
        [2, 3],
      ),
      fact('planning_asparagus', 'life_cycle', 'perennial'),
      fact('planning_asparagus', 'sun_requirement', 'full_sun'),
      spacing('planning_asparagus', 'planted', 40, 120),
      fact(
        'planning_rye',
        'rotation_classification',
        rotation('group', 'Grass family', 'planning_other_source'),
      ),
      fact('planning_rye', 'care_guidance', care({ action: 'terminate' })),
      fact('planning_rye', 'care_guidance', stay([26, 30], 'heading', [3, 4])),
      fact('planning_rye', 'care_guidance', wait({ minimum: 3, maximum: 4 })),
      fact(
        'planning_clover',
        'rotation_classification',
        rotation('group', 'Pea family', 'planning_other_source'),
      ),
      fact(
        'planning_clover',
        'rotation_classification',
        rotation('step', 'Beans', 'planning_other_source'),
      ),
      fact(
        'planning_clover',
        'care_guidance',
        stay([30, 35], 'seed formation', [4, 5]),
        'planning_autumn',
      ),
      fact('planning_clover', 'care_guidance', stay([9, 13], 'seed formation'), 'planning_spring'),
      fact('planning_clover', 'care_guidance', wait({ amount: 3 })),
    ],
    'cultivation-rule': [
      rule('planning_tomato', 'transplant', frost(7, 84)),
      rule('planning_tomato', 'transplant', calendar([15, 5], [15, 6])),
      rule('planning_tomato', 'start_indoors', frost(-56, -28)),
      rule('planning_tomato', 'start_indoors', calendar([1, 3], [15, 4])),
      rule('planning_carrot', 'direct_sow', frost(-21, 21)),
      rule('planning_carrot', 'direct_sow', frost(-84, -70, 'first_autumn_frost')),
      rule('planning_carrot', 'establish_outdoors', calendar([15, 3], [16, 5])),
      rule('planning_carrot', 'establish_outdoors', calendar([15, 8], [30, 9])),
      rule('planning_onion', 'transplant', frost(-28, 7)),
      rule('planning_onion', 'establish_outdoors', calendar([1, 3], [16, 6])),
      rule('planning_lettuce', 'transplant', frost(-21, 7)),
      rule('planning_courgette', 'transplant', frost(14, 14)),
      rule('planning_courgette', 'establish_outdoors', calendar([15, 4], [30, 5])),
      rule('planning_bean', 'direct_sow', frost(7, 84)),
      rule('planning_bean', 'establish_outdoors', calendar([15, 4], [16, 6])),
      rule('planning_rye', 'direct_sow', calendar([1, 9], [15, 11])),
      rule('planning_clover', 'direct_sow', calendar([1, 8], [30, 9]), 'planning_autumn'),
      rule('planning_clover', 'direct_sow', calendar([1, 3], [30, 4]), 'planning_spring'),
    ],
    'cultivation-context': [
      context('planning_outdoor'),
      context('planning_autumn', 'autumn'),
      context('planning_spring', 'spring'),
    ],
    'geographic-context': [
      { ...common, id: 'planning_place', kind: 'source-location', name: both('Bordeaux, France') },
    ],
    'evidence-reference': [
      {
        id: 'planning_evidence',
        locator: 'Table 1',
        sourceRecordKey: {
          source: {
            sourceId: 'planning_source',
            sourceManifestId: 'source_manifest',
            sourceReleaseId: 'release',
          },
          recordId: 'planning_evidence',
        },
        rights: {
          licenceId: 'licence',
          decision: 'pending-review',
          reason: 'Synthetic fixture',
          reviewId: 'rights_review',
        },
      },
    ],
    source: [
      { id: 'planning_source', name: 'Review evidence: https://www.planning.example/crops' },
      { id: 'planning_other_source', name: 'Review evidence: https://www.planning.example/cover' },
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
    for (const [kind, records] of Object.entries(gardenCheckRecords(!!options.revisedGuidance))) {
      chunks[kind as keyof typeof chunks].push(...(records as never[]));
    }
  }
  if (options.gardenGuide) {
    chunks['plant-fact'].push(...(gardenGuideFacts() as never[]));
  }
  if (options.gardenForecast) {
    for (const [kind, records] of Object.entries(gardenForecastRecords())) {
      chunks[kind as keyof typeof chunks].push(...(records as never[]));
    }
  }
  const byKind = chunks as Record<string, unknown[]>;
  if (options.gardenPlan) {
    for (const [kind, records] of Object.entries(gardenPlanRecords())) {
      (byKind[kind] ??= []).push(...records);
    }
  }
  if (options.gardenSeason) {
    for (const [kind, records] of Object.entries(gardenSeasonRecords())) {
      (byKind[kind] ??= []).push(...records);
    }
  }
  if (options.gardenPlanning) {
    for (const [kind, records] of Object.entries(gardenPlanningRecords())) {
      (byKind[kind] ??= []).push(...records);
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
