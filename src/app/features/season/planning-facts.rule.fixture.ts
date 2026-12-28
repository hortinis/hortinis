import { type LastFrost } from '../garden';
import { type PlantingStart } from '../planting';
import {
  type PlanningFacts,
  type PlanningOrigin,
  type PlanningTime,
  type PlanningWindows,
  type PlantFamily,
  type RotationStep,
} from '../season-draft';
import { type SpaceSun } from '../space';
import { type MonthDay } from '../suggestion';
import { type LocalDate } from '../../utils/local-date.rule';

/*
 * Planning facts for the rule tests, with the values of catalog release 2026.12.22-internal-r13.
 */

export type CropFacts = Extract<PlanningFacts, { status: 'facts' }>;

type Frost = [startOffsetDays: number, endOffsetDays: number];
type Calendar = [start: string, end: string, season?: string];

const release = '2026.12.22-internal-r13';

const origin = (id: string): PlanningOrigin => ({
  id,
  scope: 'crop',
  subjectId: 'crop',
  subjectNames: {},
  release,
});

const time = (id: string, longestDays: number): PlanningTime => ({
  ...origin(id),
  maximum: longestDays,
  unit: 'd',
  longestDays,
});

/** A day and month written `dd-mm`. */
const monthDay = (text: string): MonthDay => {
  const [day = 1, month = 1] = text.split('-').map(Number);
  return { month, day };
};

export const day = (value: string) => value as LocalDate;

export const frostOn = (dayAndMonth: string): LastFrost => ({
  kind: 'date',
  ...monthDay(dayAndMonth),
  origin: 'gardener',
});

export function windows(frost: Frost[], calendar: Calendar[]): PlanningWindows {
  const common = { action: 'direct_sow' as const, regions: [] };
  return {
    frost: frost.map(([startOffsetDays, endOffsetDays], index) => ({
      ...origin(`frost-${index + 1}`),
      ...common,
      timing: { startOffsetDays, endOffsetDays },
    })),
    calendar: calendar.map(([start, end, season], index) => ({
      ...origin(`calendar-${index + 1}`),
      ...common,
      timing: { start: monthDay(start), end: monthDay(end) },
      ...(season ? { season } : {}),
    })),
  };
}

const none = windows([], []);

interface CropValues {
  family?: PlantFamily;
  step?: RotationStep;
  sun?: SpaceSun[];
  /** The usual methods, each with its spacing in cm. */
  spacing?: Partial<Record<PlantingStart, [withinRow: number, betweenRows: number]>>;
  sown?: number;
  planted?: number;
  picking?: number;
  windows?: Partial<CropFacts['windows']>;
  /** The lowest yield in kg/m². */
  yields?: number;
}

export function cropFacts(values: CropValues = {}): CropFacts {
  const { family = 'other', step, sun = ['full-sun'], spacing = {} } = values;
  const value = (factId: string) => ({
    ...origin(factId),
    factId,
    context: { qualifications: [] } as unknown as CropFacts['defaults'][number]['context'],
  });
  return {
    status: 'facts',
    release,
    kind: 'crop',
    spacings: [],
    defaults: Object.entries(spacing).map(([method, [withinRow, betweenRows]]) => ({
      ...value(`spacing-${method}`),
      method: method as PlantingStart,
      withinRow: { minimum: withinRow, maximum: withinRow },
      betweenRows: { minimum: betweenRows, maximum: betweenRows },
    })),
    yields: values.yields
      ? [
          {
            ...value('yield'),
            minimum: values.yields,
            maximum: values.yields * 2,
            massBasis: 'not-stated',
            places: [],
            notes: [],
            usable: true,
          },
        ]
      : [],
    sun: { ...origin('sun'), accepts: sun },
    family: { ...origin('family'), family },
    ...(step ? { step: { ...origin('step'), step } } : {}),
    harvest: {
      ...(values.sown ? { sown: time('sown', values.sown) } : {}),
      ...(values.planted ? { planted: time('planted', values.planted) } : {}),
      ...(values.picking ? { picking: time('picking', values.picking) } : {}),
    },
    windows: { sown: none, planted: none, indoors: none, ...values.windows },
  };
}

function greenManure(
  calendar: Calendar[],
  stays: { days: number; months?: number[]; season?: string }[],
  wait: number,
  family: PlantFamily,
): CropFacts {
  const facts = cropFacts({ family, windows: { sown: windows([], calendar) } });
  delete facts.sun;
  return {
    ...facts,
    kind: 'green-manure',
    greenManure: {
      stays: stays.map(({ days, ...stay }, index) => ({
        ...time(`stay-${index + 1}`, days),
        ...stay,
      })),
      wait: time('wait', wait),
    },
  };
}

export const tomato = cropFacts({
  family: 'nightshade',
  step: 'fruits',
  spacing: { planted: [50, 100] },
  sown: 120,
  picking: 77,
  yields: 5,
  windows: {
    planted: windows([[7, 84]], [['15-05', '15-06']]),
    indoors: windows([[-56, -28]], [['01-03', '15-04']]),
  },
});
export const carrot = cropFacts({
  family: 'carrot',
  step: 'roots',
  spacing: { sown: [5, 30] },
  sown: 112,
  picking: 21,
  yields: 3,
  windows: {
    sown: windows(
      [[-21, 21]],
      [
        ['15-08', '30-09'],
        ['15-03', '16-05'],
      ],
    ),
  },
});
export const leek = cropFacts({
  family: 'onion',
  step: 'roots',
  sun: ['full-sun', 'partial-shade'],
  spacing: { planted: [15, 30] },
  sown: 270,
  planted: 120,
  picking: 105,
  windows: {
    planted: windows(
      [[-28, 14]],
      [
        ['15-08', '30-08'],
        ['15-03', '16-05'],
      ],
    ),
  },
});
export const bean = cropFacts({
  family: 'pea',
  step: 'beans',
  spacing: { sown: [8, 50] },
  sown: 75,
  picking: 21,
  windows: { sown: windows([[7, 84]], [['15-04', '16-06']]) },
});
export const courgette = cropFacts({
  family: 'squash',
  step: 'fruits',
  spacing: { planted: [100, 100] },
  sown: 70,
  planted: 55,
  picking: 84,
  windows: { planted: windows([[14, 14]], [['15-04', '30-05']]) },
});
export const squash = cropFacts({
  family: 'squash',
  step: 'fruits',
  spacing: { planted: [120, 200] },
  sown: 120,
  planted: 106,
  picking: 28,
  windows: { planted: windows([[14, 14]], [['15-04', '30-06']]) },
});
export const cauliflower = cropFacts({
  family: 'cabbage',
  step: 'leaves',
  spacing: { planted: [60, 60] },
  planted: 90,
  picking: 14,
  windows: {
    planted: windows(
      [[-21, 0]],
      [
        ['15-08', '16-09'],
        ['15-03', '16-04'],
      ],
    ),
  },
});
export const garlic = cropFacts({
  family: 'onion',
  step: 'roots',
  spacing: { planted: [15, 30] },
  planted: 240,
  picking: 28,
  windows: { planted: windows([], [['15-10', '28-02']]) },
});
export const onion = cropFacts({
  family: 'onion',
  step: 'roots',
  spacing: { sown: [15, 30], planted: [10, 30] },
  sown: 200,
  planted: 150,
  picking: 42,
  windows: { planted: windows([[-28, 7]], [['01-03', '16-06']]) },
});
export const lettuce = cropFacts({
  family: 'lettuce',
  step: 'leaves',
  sun: ['full-sun', 'partial-shade'],
  spacing: { planted: [30, 30] },
  sown: 56,
  picking: 42,
  windows: { planted: windows([[-21, 7]], []) },
});
export const cornSalad = cropFacts({
  step: 'leaves',
  sun: ['full-sun', 'partial-shade'],
  spacing: { sown: [9, 20] },
  sown: 90,
  picking: 91,
  windows: { sown: windows([], [['01-08', '30-09']]) },
});
export const pepper = cropFacts({
  family: 'nightshade',
  step: 'fruits',
  spacing: { planted: [50, 60] },
  planted: 85,
  picking: 77,
  windows: { planted: windows([[14, 84]], [['15-05', '15-06']]) },
});
export const rye = greenManure([['01-09', '15-11']], [{ days: 210, months: [3, 4] }], 28, 'grass');
export const phacelia = greenManure([['01-03', '01-09']], [{ days: 70 }], 42, 'other');
export const clover = greenManure(
  [
    ['01-08', '30-09', 'autumn'],
    ['01-03', '30-04', 'spring'],
  ],
  [
    { days: 245, months: [4, 5], season: 'autumn' },
    { days: 91, season: 'spring' },
  ],
  21,
  'pea',
);
export const asparagus: CropFacts = (() => {
  const facts = cropFacts({ spacing: { planted: [40, 120] } });
  delete facts.family;
  return { ...facts, kind: 'lasting' };
})();
