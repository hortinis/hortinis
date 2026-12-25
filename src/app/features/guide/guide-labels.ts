import { type MessageKey } from '../../localization/messages.en';

// The labels of the catalog's codes, from the approved design's wording table. They cover every
// code of the pinned schema bundle; the guide shows a code without a label as recorded.

type Labels = Readonly<Record<string, MessageKey>>;

/** The name of each section. */
export const sectionKeys: Labels = {
  care: 'guideSectionCare',
  watering: 'guideSectionWatering',
  harvest: 'guideSectionHarvest',
  feeding: 'guideSectionFeeding',
  spacing: 'guideSectionSpacing',
  site: 'guideSectionSite',
  traits: 'guideSectionTraits',
};

/** How strongly the source puts a care action. `prohibited` reads "Do not". */
export const strengthKeys: Labels = {
  recommended: 'guideStrengthRecommended',
  optional: 'guideStrengthOptional',
  required: 'guideStrengthRequired',
  prohibited: 'guideStrengthProhibited',
  unnecessary: 'guideStrengthUnnecessary',
};

/** The line above a group of actions; independent actions have none. */
export const relationshipKeys: Labels = {
  alternatives: 'guideGroupAlternatives',
  sequence: 'guideGroupSequence',
};

/** Care actions as nouns, so nothing reads as an order from Hortinis. */
export const careActionKeys: Labels = {
  'install-support': 'guideCareInstallSupport',
  'maintenance-prune': 'guideCareMaintenancePrune',
  mulch: 'guideCareMulch',
  'retain-growth': 'guideCareRetainGrowth',
  train: 'guideCareTrain',
  harvest: 'guideCareHarvest',
  'consult-for-weed-control': 'guideCareConsultForWeedControl',
  'protect-from-freeze': 'guideCareProtectFromFreeze',
  deadhead: 'guideCareDeadhead',
  'remove-spent': 'guideCareRemoveSpent',
  'remove-damaged': 'guideCareRemoveDamaged',
  'renewal-prune': 'guideCareRenewalPrune',
  thin: 'guideCareThin',
  pinch: 'guideCarePinch',
  terminate: 'guideCareTerminate',
  divide: 'guideCareDivide',
  plant: 'guideCarePlant',
  hill: 'guideCareHill',
  'formative-prune': 'guideCareFormativePrune',
  'contain-spread': 'guideCareContainSpread',
  'avoid-damage': 'guideCareAvoidDamage',
  'rotate-crop': 'guideCareRotateCrop',
  force: 'guideCareForce',
  'remove-weeds': 'guideCareRemoveWeeds',
  blanch: 'guideCareBlanch',
  incorporate: 'guideCareIncorporate',
  'wear-protection': 'guideCareWearProtection',
  'leave-in-ground': 'guideCareLeaveInGround',
  'cease-deadheading': 'guideCareCeaseDeadheading',
  'limit-harvest': 'guideCareLimitHarvest',
  'remove-cover': 'guideCareRemoveCover',
  cultivate: 'guideCareCultivate',
  intersow: 'guideCareIntersow',
  shade: 'guideCareShade',
  'split-cloves': 'guideCareSplitCloves',
  'prevent-weeds': 'guideCarePreventWeeds',
};

/** What a care observation is. */
export const observationKeys: Labels = {
  risk: 'guideObservationRisk',
  'trial-observation': 'guideObservationTrialObservation',
};

/** Support types and weeding methods. */
export const methodKeys: Labels = {
  cane: 'guideMethodCane',
  'wall-tie': 'guideMethodWallTie',
  'pergola-or-arch': 'guideMethodPergolaOrArch',
  'anchored-wires': 'guideMethodAnchoredWires',
  'post-and-wire': 'guideMethodPostAndWire',
  stake: 'guideMethodStake',
  'climbing-support': 'guideMethodClimbingSupport',
  'hand-pull': 'guideMethodHandPull',
  'shallow-cultivation': 'guideMethodShallowCultivation',
};

/** What a watering step is about. */
export const wateringRoleKeys: Labels = {
  irrigation: 'guideWateringIrrigation',
  'moisture-target': 'guideWateringMoistureTarget',
  'water-supply': 'guideWateringWaterSupply',
  'water-source': 'guideWateringWaterSource',
  'risk-observation': 'guideWateringRiskObservation',
};

/** What a harvest and storage item is about. */
export const operationKeys: Labels = {
  'harvest-timing': 'guideHarvestHarvestTiming',
  'harvest-check': 'guideHarvestHarvestCheck',
  harvest: 'guideHarvestHarvest',
  ripening: 'guideHarvestRipening',
  'surface-drying': 'guideHarvestSurfaceDrying',
  curing: 'guideHarvestCuring',
  'fresh-storage': 'guideHarvestFreshStorage',
  'storage-rating': 'guideHarvestStorageRating',
  overwintering: 'guideHarvestOverwintering',
  'maturity-class': 'guideHarvestMaturityClass',
  'quality-observation': 'guideHarvestQualityObservation',
};

/** The stage of the harvested part. */
export const stageKeys: Labels = {
  postharvest: 'guideStagePostharvest',
  ripe: 'guideStageRipe',
  mature: 'guideStageMature',
  young: 'guideStageYoung',
  immature: 'guideStageImmature',
  'fully-open': 'guideStageFullyOpen',
  'mature-green': 'guideStageMatureGreen',
  dormant: 'guideStageDormant',
};

/** The harvested part. */
export const partKeys: Labels = {
  fruit: 'guidePartFruit',
  root: 'guidePartRoot',
  pod: 'guidePartPod',
  bulb: 'guidePartBulb',
  tuber: 'guidePartTuber',
  leaf: 'guidePartLeaf',
  'leaf-stalk': 'guidePartLeafStalk',
  flower: 'guidePartFlower',
  head: 'guidePartHead',
  nut: 'guidePartNut',
  cob: 'guidePartCob',
  cluster: 'guidePartCluster',
  chicon: 'guidePartChicon',
  'swollen-stem': 'guidePartSwollenStem',
  shoot: 'guidePartShoot',
  seed: 'guidePartSeed',
  plant: 'guidePartPlant',
  clove: 'guidePartClove',
  stem: 'guidePartStem',
  shank: 'guidePartShank',
  cane: 'guidePartCane',
};

/** The label of each detail. */
export const labelKeys: Labels = {
  applies: 'appliesToLabel',
  amount: 'amountLabel',
  stage: 'stageLabel',
  setting: 'settingLabel',
  qualification: 'qualificationLabel',
  context: 'sourceContextLabel',
  'when-any': 'whenAnyLabel',
  what: 'guideLabelWhat',
  why: 'guideLabelWhy',
  method: 'guideLabelMethod',
  material: 'guideLabelMaterial',
  where: 'guideLabelWhere',
  when: 'guideLabelWhen',
  after: 'guideLabelAfter',
  before: 'guideLabelBefore',
  often: 'guideLabelOften',
  conditions: 'guideLabelConditions',
  signs: 'guideLabelSigns',
  first: 'guideLabelFirst',
  trigger: 'guideLabelTrigger',
  rating: 'guideLabelRating',
  scale: 'guideLabelScale',
  temperature: 'guideLabelTemperature',
  humidity: 'guideLabelHumidity',
  diameter: 'guideLabelDiameter',
  about: 'guideLabelAbout',
  cut: 'guideLabelCut',
  tool: 'guideLabelTool',
  lasts: 'guideLabelLasts',
  sheets: 'guideLabelSheets',
  repeat: 'guideLabelRepeat',
  part: 'guideLabelPart',
  depth: 'guideLabelDepth',
  height: 'guideLabelHeight',
  length: 'guideLabelLength',
  thickness: 'guideLabelThickness',
  distance: 'guideLabelDistance',
  spacing: 'guideLabelSpacing',
  leaves: 'guideLabelLeaves',
  buds: 'guideLabelBuds',
  'postharvest-treatment': 'guideLabelPostharvestTreatment',
  'best-quality-window': 'guideLabelBestQualityWindow',
  'check-interval': 'guideLabelCheckInterval',
  'harvest-frequency': 'guideLabelHarvestFrequency',
  'harvest-period': 'guideLabelHarvestPeriod',
  'to-harvest-unknown': 'guideLabelToHarvestUnknown',
  'to-maturity-unknown': 'guideLabelToMaturityUnknown',
  product: 'guideLabelProduct',
  needs: 'guideLabelNeeds',
  tests: 'guideLabelTests',
  effects: 'guideLabelEffects',
  light: 'guideLabelLight',
  soil: 'guideLabelSoil',
  place: 'guideLabelPlace',
  interval: 'guideLabelInterval',
  nutrient: 'guideLabelNutrient',
  total: 'guideLabelTotal',
  'first-dose': 'guideLabelFirstDose',
  then: 'guideLabelThen',
  sources: 'guideLabelSources',
  allowed: 'guideLabelAllowed',
  'not-allowed': 'guideLabelNotAllowed',
  avoid: 'guideLabelAvoid',
  adjust: 'guideLabelAdjust',
  risk: 'guideLabelRisk',
  caution: 'guideLabelCaution',
  level: 'guideLabelLevel',
  limit: 'guideLabelLimit',
  'by-season': 'guideLabelBySeason',
  ph: 'guideLabelPh',
  clay: 'guideLabelClay',
  sun: 'guideLabelSun',
  choose: 'guideLabelChoose',
  'within-row': 'guideLabelWithinRow',
  'between-row': 'guideLabelBetweenRow',
};

/** The method a default spacing is for. */
export const spacingMethodKeys: Labels = {
  sown: 'sown',
  planted: 'planted',
};

/** What a time to harvest or to maturity counts from. */
export const startKeys: Labels = {
  sowing: 'guideStartSowing',
  seeding: 'guideStartSeeding',
  germination: 'guideStartGermination',
  transplanting: 'guideStartTransplanting',
  planting: 'guideStartPlanting',
  'planting-sets': 'guideStartPlantingSets',
  'planting-tubers': 'guideStartPlantingTubers',
  flowering: 'guideStartFlowering',
  'end-of-flowering': 'guideStartEndOfFlowering',
  pollination: 'guideStartPollination',
  harvest: 'guideStartHarvest',
  'top-removal': 'guideStartTopRemoval',
  'start-of-forcing': 'guideStartStartOfForcing',
};

/** How a qualified quantity reads. */
export const qualifierKeys: Labels = {
  approximate: 'guideQualifierApproximate',
  estimate: 'guideQualifierEstimate',
  'as-little-as': 'guideQualifierAsLittleAs',
  optimum: 'guideQualifierOptimum',
  'preferred-range': 'guideQualifierPreferredRange',
  'approximate-target': 'guideQualifierApproximateTarget',
  'target-or-smaller': 'guideQualifierTargetOrSmaller',
  mean: 'guideQualifierMean',
  typical: 'guideQualifierTypical',
};

/** Units with a singular and a plural. Other units, such as cm, read as recorded. */
export const unitKeys: Readonly<Record<string, readonly [one: MessageKey, other: MessageKey]>> = {
  min: ['guideUnitMinuteOne', 'guideUnitMinuteOther'],
  h: ['guideUnitHourOne', 'guideUnitHourOther'],
  d: ['guideUnitDayOne', 'guideUnitDayOther'],
  wk: ['guideUnitWeekOne', 'guideUnitWeekOther'],
  mo: ['guideUnitMonthOne', 'guideUnitMonthOther'],
  a: ['guideUnitYearOne', 'guideUnitYearOther'],
  '[in_i]': ['guideUnitInchOne', 'guideUnitInchOther'],
  in: ['guideUnitInchOne', 'guideUnitInchOther'],
  ft: ['guideUnitFootOne', 'guideUnitFootOther'],
};

/** Feeding actions as nouns, so nothing reads as an order from Hortinis. */
export const feedingActionKeys: Labels = {
  feed: 'guideFeedingFeed',
  'seek-fertilizer-advice': 'guideFeedingSeekFertilizerAdvice',
  'base-fertilization-on-soil-test': 'guideFeedingBaseFertilizationOnSoilTest',
  'supplemental-feed-unnecessary': 'guideFeedingSupplementalFeedUnnecessary',
  'add-organic-matter': 'guideFeedingAddOrganicMatter',
  'avoid-excess-nutrient': 'guideFeedingAvoidExcessNutrient',
  'assess-possible-deficiency': 'guideFeedingAssessPossibleDeficiency',
  'apply-split-nutrient-program': 'guideFeedingApplySplitNutrientProgram',
  'add-organic-amendment': 'guideFeedingAddOrganicAmendment',
  'restrict-inputs': 'guideFeedingRestrictInputs',
  'apply-planting-fertilizer-benchmark': 'guideFeedingApplyPlantingFertilizerBenchmark',
  'observe-soil-fertility-effect': 'guideFeedingObserveSoilFertilityEffect',
  'correct-soil-nutrient-levels': 'guideFeedingCorrectSoilNutrientLevels',
  'switch-seasonal-feed': 'guideFeedingSwitchSeasonalFeed',
  'limit-nutrient-input': 'guideFeedingLimitNutrientInput',
  'test-soil': 'guideFeedingTestSoil',
  mulch: 'guideFeedingMulch',
  'maintain-soil-fertility': 'guideFeedingMaintainSoilFertility',
};

/** What feeding guidance names by a code: when, what first, nutrients, products and cautions. */
export const nutritionKeys: Labels = {
  'fertilizer-advice-needed': 'guideNutritionFertilizerAdviceNeeded',
  'growing-in-border': 'guideNutritionGrowingInBorder',
  'using-animal-manure': 'guideNutritionUsingAnimalManure',
  'poorly-prepared-nutrient-poor-soil': 'guideNutritionPoorlyPreparedNutrientPoorSoil',
  'soil-test-indicates-need': 'guideNutritionSoilTestIndicatesNeed',
  'local-agronomist-recommendation': 'guideNutritionLocalAgronomistRecommendation',
  'soil-test': 'guideNutritionSoilTest',
  'product-label': 'guideNutritionProductLabel',
  'soil-texture': 'guideNutritionSoilTexture',
  'symptom-assessment': 'guideNutritionSymptomAssessment',
  'tissue-analysis': 'guideNutritionTissueAnalysis',
  'product-nutrient-concentration': 'guideNutritionProductNutrientConcentration',
  'increase-yield': 'guideNutritionIncreaseYield',
  'allow-decomposition': 'guideNutritionAllowDecomposition',
  'planting-row': 'guideNutritionPlantingRow',
  'planting-hole': 'guideNutritionPlantingHole',
  heavier: 'guideNutritionHeavier',
  lighter: 'guideNutritionLighter',
  'slow-growth': 'guideNutritionSlowGrowth',
  'reduced-flavour': 'guideNutritionReducedFlavour',
  'dose:product-label': 'guideNutritionDoseProductLabel',
  'animal-manure': 'guideNutritionAnimalManure',
  uncommon: 'guideNutritionUncommon',
  'hot-dry-weather': 'guideNutritionHotDryWeather',
  low: 'guideNutritionLow',
  moderate: 'guideNutritionModerate',
  high: 'guideNutritionHigh',
  'narrow-adequacy-to-toxicity-margin': 'guideNutritionNarrowAdequacyToToxicityMargin',
  'consider-rotation-crop-sensitivity': 'guideNutritionConsiderRotationCropSensitivity',
  'soil-test-unreliable-for-boron': 'guideNutritionSoilTestUnreliableForBoron',
  'calcium-nitrate': 'guideNutritionCalciumNitrate',
  'ammonium-nitrate': 'guideNutritionAmmoniumNitrate',
  'high-nitrogen-summer-citrus-feed': 'guideNutritionHighNitrogenSummerCitrusFeed',
  'balanced-winter-citrus-feed': 'guideNutritionBalancedWinterCitrusFeed',
  N: 'guideNutritionN',
  P: 'guideNutritionP',
  K: 'guideNutritionK',
  B: 'guideNutritionB',
  P2O5: 'guideNutritionP2O5',
  K2O: 'guideNutritionK2O',
};

/** What a site option is to the source. `avoid` is shown as prominently as "Do not". */
export const roleKeys: Labels = {
  preferred: 'guideRolePreferred',
  suitable: 'guideRoleSuitable',
  listed: 'guideRoleListed',
  needed: 'guideRoleNeeded',
  avoid: 'guideRoleAvoid',
  reported: 'guideRoleReported',
};

/** The light, place and soil of a site option, and the setting of feeding guidance. */
export const siteKeys: Labels = {
  full_sun: 'guideSiteFullSun',
  sunny: 'guideSiteSunny',
  direct_sun: 'guideSiteDirectSun',
  bright: 'guideSiteBright',
  partial_shade: 'guideSitePartialShade',
  light_shade: 'guideSiteLightShade',
  slight_shade: 'guideSiteSlightShade',
  dappled_shade: 'guideSiteDappledShade',
  full_shade: 'guideSiteFullShade',
  well_drained: 'guideSiteWellDrained',
  freely_drained: 'guideSiteFreelyDrained',
  fast_draining: 'guideSiteFastDraining',
  container: 'guideSiteContainer',
  in_ground: 'guideSiteInGround',
  aquatic: 'guideSiteAquatic',
  greenhouse: 'guideSiteGreenhouse',
  polytunnel: 'guideSitePolytunnel',
  sheltered: 'guideSiteSheltered',
  open: 'guideSiteOpen',
  warm: 'guideSiteWarm',
  cool: 'guideSiteCool',
  'humidity:high': 'guideSiteHumidityHigh',
  loam: 'guideSiteLoam',
  loamy: 'guideSiteLoamy',
  sandy_loam: 'guideSiteSandyLoam',
  silt_loam: 'guideSiteSiltLoam',
  sandy_to_silty_loam: 'guideSiteSandyToSiltyLoam',
  clay_loam: 'guideSiteClayLoam',
  clay: 'guideSiteClay',
  silty: 'guideSiteSilty',
  silty_sand: 'guideSiteSiltySand',
  sandy: 'guideSiteSandy',
  sand: 'guideSiteSand',
  light: 'guideSiteLight',
  heavy: 'guideSiteHeavy',
  fertile: 'guideSiteFertile',
  moderately_fertile: 'guideSiteModeratelyFertile',
  poor_to_moderately_fertile: 'guideSitePoorToModeratelyFertile',
  moist: 'guideSiteMoist',
  moisture_retaining: 'guideSiteMoistureRetaining',
  summer_moisture: 'guideSiteSummerMoisture',
  'organic:high': 'guideSiteOrganicHigh',
  'organic:ample': 'guideSiteOrganicAmple',
  'organic:preferred': 'guideSiteOrganicPreferred',
  'organic:well_rotted_added': 'guideSiteOrganicWellRottedAdded',
  deep: 'guideSiteDeep',
  shallow: 'guideSiteShallow',
  loose: 'guideSiteLoose',
  friable: 'guideSiteFriable',
  well_dug: 'guideSiteWellDug',
  stone_free: 'guideSiteStoneFree',
  stony: 'guideSiteStony',
  peat: 'guideSitePeat',
  peat_rich: 'guideSitePeatRich',
  muck: 'guideSiteMuck',
  mineral: 'guideSiteMineral',
  calcareous: 'guideSiteCalcareous',
  chalk: 'guideSiteChalk',
  potting_mix: 'guideSitePottingMix',
  ericaceous_potting_mix: 'guideSiteEricaceousPottingMix',
  acidic: 'guideSiteAcidic',
  slightly_alkaline: 'guideSiteSlightlyAlkaline',
  neutral_to_alkaline: 'guideSiteNeutralToAlkaline',
  'pond-size': 'guideSitePondSize',
  'water-depth': 'guideSiteWaterDepth',
};

/** Variety traits. `other` has its own label in the catalog. */
export const traitKeys: Labels = {
  length: 'guideTraitLength',
  shape: 'guideTraitShape',
  'size-class': 'guideTraitSizeClass',
  colour: 'guideTraitColour',
  habit: 'guideTraitHabit',
  'skin-colour': 'guideTraitSkinColour',
  'plant-height': 'guideTraitPlantHeight',
  use: 'guideTraitUse',
  'flesh-colour': 'guideTraitFleshColour',
  texture: 'guideTraitTexture',
  'fruit-colour': 'guideTraitFruitColour',
  'seed-count': 'guideTraitSeedCount',
  season: 'guideTraitSeason',
  vigour: 'guideTraitVigour',
  mass: 'guideTraitMass',
  'keeping-class': 'guideTraitKeepingClass',
  'seed-type': 'guideTraitSeedType',
  foliage: 'guideTraitFoliage',
  spread: 'guideTraitSpread',
  diameter: 'guideTraitDiameter',
  bearing: 'guideTraitBearing',
  count: 'guideTraitCount',
  'vine-length': 'guideTraitVineLength',
  'day-length-group': 'guideTraitDayLengthGroup',
  budbreak: 'guideTraitBudbreak',
  productivity: 'guideTraitProductivity',
  earliness: 'guideTraitEarliness',
  stature: 'guideTraitStature',
  'horticultural-group': 'guideTraitHorticulturalGroup',
  height: 'guideTraitHeight',
  pungency: 'guideTraitPungency',
  'fruiting-type': 'guideTraitFruitingType',
  width: 'guideTraitWidth',
  'flowering-type': 'guideTraitFloweringType',
  bolting: 'guideTraitBolting',
  'flower-form': 'guideTraitFlowerForm',
};

/** The stature of a variety. */
export const statureKeys: Labels = {
  compact: 'guideStatureCompact',
  dwarf: 'guideStatureDwarf',
  miniature: 'guideStatureMiniature',
  standard: 'guideStatureStandard',
  tall: 'guideStatureTall',
};

/** What one or several amounts are for. */
export const amountPhraseKeys: Labels = {
  'seed-piece': 'guidePhraseSeedPiece',
  acre: 'guidePhraseAcre',
  year: 'guidePhraseYear',
  application: 'guidePhraseApplication',
  day: 'guidePhraseDay',
  share: 'guidePhraseShare',
  'side-dress': 'guidePhraseSideDressOther',
  'soil-between': 'guidePhraseSoilBetween',
};

/** The part of a month a feeding phase starts or ends in; a whole month has none. */
export const monthPartKeys: Labels = {
  early: 'guideMonthEarly',
  mid: 'guideMonthMid',
  late: 'guideMonthLate',
};
