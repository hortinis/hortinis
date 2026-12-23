import { type MessageKey } from '../../localization/messages.en';

// The labels of the catalog's codes, from the approved design's wording table. They cover every
// code of the pinned schema bundle; the guide shows a code without a label as recorded.

type Labels = Readonly<Record<string, MessageKey>>;

/** The name of each section. */
export const sectionKeys: Labels = {
  care: 'guideSectionCare',
  watering: 'guideSectionWatering',
  harvest: 'guideSectionHarvest',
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
