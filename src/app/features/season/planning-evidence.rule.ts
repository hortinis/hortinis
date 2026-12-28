import { geographicContextIds, isShownRule } from '../plan/catalog-windows.rule';
import { type PlantingStart } from '../planting';
import {
  type CalendarTiming,
  type FrostTiming,
  type GreenManureStay,
  type PlanningFacts,
  type PlanningOrigin,
  type PlanningTime,
  type PlanningWindow,
  type PlanningWindows,
  type PlantFamily,
  type RotationStep,
} from '../season-draft';
import { type SpaceSun } from '../space';
import { type MonthDay, type WindowAction } from '../suggestion';
import {
  array,
  type CatalogRecord,
  factSource,
  isShownFact,
  object,
  strings,
  type SubjectRecords,
  subjectNames,
  text,
} from '../suggestion/catalog-evidence.rule';
import { catalogSpacings, catalogYields, defaultSpacings } from './season-evidence.rule';

/*
 * What automatic planning reads in the catalog (ADR-0025). Each value comes from the nearest
 * level that has one: variety, then crop, then broader crop. This file only reads the values;
 * the planning rules decide with them.
 */

type Fields = Readonly<Record<string, unknown>>;

/** The facts read for planning, besides those of the season estimates. */
export const planningPredicates: readonly string[] = [
  'rotation_classification',
  'sun_requirement',
  'harvest_guidance',
  'care_guidance',
];

const families: Readonly<Record<string, PlantFamily>> = {
  'Onion family': 'onion',
  'Cabbage family': 'cabbage',
  'Nightshade family': 'nightshade',
  'Carrot family': 'carrot',
  'Squash family': 'squash',
  'Pea family': 'pea',
  'Beet family': 'beet',
  'Lettuce family': 'lettuce',
  'Grass family': 'grass',
  Other: 'other',
};

const steps: Readonly<Record<string, RotationStep>> = {
  Beans: 'beans',
  Leaves: 'leaves',
  Roots: 'roots',
  Fruits: 'fruits',
};

const suns: Readonly<Record<string, SpaceSun>> = {
  full_sun: 'full-sun',
  partial_shade: 'partial-shade',
  shade: 'shade',
};

/** The starts of a time to harvest that count from sowing and from planting. */
const harvestStarts: Readonly<Record<PlantingStart, readonly string[]>> = {
  sown: ['sowing', 'seeding'],
  planted: ['transplanting', 'planting', 'planting-sets', 'planting-tubers'],
};

/** Days in each unit; a month counts its longest, since the longest time is what matters. */
const daysPer: Readonly<Record<PlanningTime['unit'], number>> = { d: 1, wk: 7, mo: 31 };

export function planningFacts(
  subjects: readonly SubjectRecords[],
  release: string,
): Extract<PlanningFacts, { status: 'facts' }> {
  const defaults = defaultSpacings(subjects, release);
  // `establish_outdoors` says neither Sow nor Plant: it counts for each usual method.
  const usual = defaults
    .filter(({ scope }) => scope === defaults[0]?.scope)
    .map(({ method }) => method);
  const outdoors = (method: PlantingStart): WindowAction[] =>
    usual.includes(method) ? ['establish_outdoors'] : [];

  const sun = nearest(subjects, (subject) => sunOf(subject, release))[0];
  const family = nearest(subjects, (subject) =>
    rotation(subject, release, 'Hortinis rotation group', families).map(({ value, ...origin }) => ({
      ...origin,
      family: value,
    })),
  )[0];
  const step = nearest(subjects, (subject) =>
    rotation(subject, release, 'Hortinis rotation step', steps).map(({ value, ...origin }) => ({
      ...origin,
      step: value,
    })),
  )[0];
  const stays = nearest(subjects, (subject) => staysOf(subject, release));
  const wait = longest(nearest(subjects, (subject) => waitsOf(subject, release)));
  const time = (role: string, starts: readonly string[]) =>
    longest(nearest(subjects, (subject) => harvestTimes(subject, release, role, starts)));
  const sown = time('time-to-harvest', harvestStarts.sown);
  const planted = time('time-to-harvest', harvestStarts.planted);
  const picking = time('harvest-period', ['harvest']);

  return {
    status: 'facts',
    release,
    spacings: catalogSpacings(subjects, release),
    defaults,
    yields: catalogYields(subjects, release),
    kind: !subjects.length
      ? 'missing'
      : stays.length
        ? 'green-manure'
        : family
          ? 'crop'
          : 'lasting',
    ...(sun ? { sun } : {}),
    ...(family ? { family } : {}),
    ...(step ? { step } : {}),
    harvest: {
      ...(sown ? { sown } : {}),
      ...(planted ? { planted } : {}),
      ...(picking ? { picking } : {}),
    },
    windows: {
      sown: windowsOf(subjects, release, ['direct_sow', ...outdoors('sown')]),
      planted: windowsOf(subjects, release, ['transplant', 'plant', ...outdoors('planted')]),
      indoors: windowsOf(subjects, release, ['start_indoors', 'sow_indoors_or_undercover']),
    },
    ...(stays.length ? { greenManure: { stays, ...(wait ? { wait } : {}) } } : {}),
  };
}

/** What the first subject that has any gives. */
function nearest<T>(
  subjects: readonly SubjectRecords[],
  read: (subject: SubjectRecords) => T[],
): T[] {
  for (const subject of subjects) {
    const found = read(subject);
    if (found.length) {
      return found;
    }
  }
  return [];
}

function longest<T extends PlanningTime>(times: readonly T[]): T | undefined {
  return times.reduce<T | undefined>(
    (found, time) => (found && found.longestDays >= time.longestDays ? found : time),
    undefined,
  );
}

/** A subject's active facts of a predicate, in ID order, without the superseded ones. */
function shownFacts({ entries, related }: SubjectRecords, predicate: string): CatalogRecord[] {
  const shown = entries
    .filter(({ kind, record }) =>
      isShownFact(kind, record, [predicate], related.get(String(record['reviewId']))),
    )
    .map(({ record }) => record);
  const superseded = new Set(shown.flatMap((fact) => strings(fact['supersedesFactIds'])));
  return shown.filter(({ id }) => !superseded.has(id)).sort((a, b) => a.id.localeCompare(b.id));
}

function originOf(
  { scope, subject, entries, related }: SubjectRecords,
  record: CatalogRecord,
  release: string,
): PlanningOrigin {
  return {
    id: record.id,
    scope,
    subjectId: subject.id,
    subjectNames: subjectNames(subject, entries),
    ...factSource(record, related),
    release,
  };
}

/** English text of a catalog code that is written as text, such as "sowing". */
function english(value: unknown): string | undefined {
  const written = text(value);
  return typeof written === 'object' ? written.en : written;
}

function sunOf(subject: SubjectRecords, release: string) {
  return shownFacts(subject, 'sun_requirement').flatMap((fact) => {
    const value = fact['value'];
    const accepts = (typeof value === 'string' ? [value] : strings(value)).flatMap(
      (code) => suns[code] ?? [],
    );
    return accepts.length ? [{ ...originOf(subject, fact, release), accepts }] : [];
  });
}

/** The known labels of one of Hortinis's own rotation schemes; its source may vary. */
function rotation<T>(
  subject: SubjectRecords,
  release: string,
  field: string,
  labels: Readonly<Record<string, T>>,
) {
  return shownFacts(subject, 'rotation_classification').flatMap((fact) => {
    const { scheme, sourceLabel } = object(fact['value']);
    const value = labels[english(sourceLabel) ?? ''];
    return object(scheme)['field'] === field && value !== undefined
      ? [{ ...originOf(subject, fact, release), value }]
      : [];
  });
}

/** A duration in days, weeks or months, as a range or one amount. */
function duration(value: Fields): Omit<PlanningTime, keyof PlanningOrigin> | undefined {
  const minimum = value['amount'] ?? value['minimum'];
  const maximum = value['amount'] ?? value['maximum'];
  const unit = value['unit'];
  const last = maximum ?? minimum;
  if (typeof last !== 'number' || (unit !== 'd' && unit !== 'wk' && unit !== 'mo')) {
    return undefined;
  }
  return {
    ...(typeof minimum === 'number' ? { minimum } : {}),
    ...(typeof maximum === 'number' ? { maximum } : {}),
    unit,
    longestDays: last * daysPer[unit],
  };
}

/** The harvest times of a role counted from one of `starts` that hold without a condition. */
function harvestTimes(
  subject: SubjectRecords,
  release: string,
  role: string,
  starts: readonly string[],
): PlanningTime[] {
  return shownFacts(subject, 'harvest_guidance').flatMap((fact) => {
    const value = object(fact['value']);
    if (array(value['allOfConditions']).length || array(value['anyOfConditions']).length) {
      return [];
    }
    return array(value['timing']).flatMap((item) => {
      const timing = object(item);
      const time = duration(object(timing['duration']));
      return time &&
        timing['role'] === role &&
        starts.includes(String(timing['start'])) &&
        timing['condition'] === undefined
        ? [{ ...originOf(subject, fact, release), ...time }]
        : [];
    });
  });
}

/** The care actions of a kind with a time after `anchor`, and their other timings. */
function careTimes(subject: SubjectRecords, release: string, action: string, anchor: string) {
  return shownFacts(subject, 'care_guidance').flatMap((fact) =>
    array(object(fact['value'])['groups'])
      .flatMap((group) => array(object(group)['actions']).map(object))
      .filter((item) => item['action'] === action)
      .flatMap((item) => {
        const timings = array(item['allOfTiming']).map(object);
        const after = timings.find(
          (timing) => timing['kind'] === 'after' && english(timing['anchor']) === anchor,
        );
        const time = after && duration(object(after['interval']));
        return time
          ? [{ fact, timings, time: { ...originOf(subject, fact, release), ...time } }]
          : [];
      }),
  );
}

/**
 * How long a green manure stays in the ground. The catalog has no field for a green manure: it
 * is a crop to end so long after sowing. Other `terminate` actions have no such time.
 */
function staysOf(subject: SubjectRecords, release: string): GreenManureStay[] {
  return careTimes(subject, release, 'terminate', 'sowing').map(({ fact, timings, time }) => {
    const before = text(timings.find(({ kind }) => kind === 'before')?.['anchor']);
    const months = array(timings.find(({ kind }) => kind === 'calendar-months')?.['months']).filter(
      (month) => typeof month === 'number',
    );
    return {
      ...time,
      ...(before === undefined ? {} : { before }),
      ...(months.length ? { months } : {}),
      ...seasonOf(subject, fact),
    };
  });
}

function waitsOf(subject: SubjectRecords, release: string): PlanningTime[] {
  return careTimes(subject, release, 'plant', 'incorporation').map(({ time }) => time);
}

/** The sowing season of a record's cultivation context, when it names one. */
function seasonOf({ related }: SubjectRecords, record: CatalogRecord): { season?: string } {
  const season = related.get(String(record['contextId']))?.['plantingSeason'];
  return typeof season === 'string' ? { season } : {};
}

function windowsOf(
  subjects: readonly SubjectRecords[],
  release: string,
  actions: readonly WindowAction[],
): PlanningWindows {
  const isShown = ({ related }: SubjectRecords, kind: string, record: CatalogRecord) =>
    isShownRule(kind, record, related.get(String(record['reviewId'])));
  const superseded = new Set(
    subjects.flatMap((subject) =>
      subject.entries
        .filter(({ kind, record }) => isShown(subject, kind, record))
        .flatMap(({ record }) => strings(record['supersedesRuleIds'])),
    ),
  );
  const read = <T>(timingOf: (timing: Fields) => T | undefined) =>
    nearest(subjects, (subject) =>
      subject.entries
        .filter(
          ({ kind, record }) =>
            isShown(subject, kind, record) &&
            actions.includes(record['action'] as WindowAction) &&
            !superseded.has(record.id),
        )
        .map(({ record }) => record)
        .sort((a, b) => a.id.localeCompare(b.id))
        .flatMap((rule): PlanningWindow<T>[] => {
          const timing = timingOf(object(rule['timing']));
          return timing ? [toWindow(subject, rule, timing, release)] : [];
        }),
    );
  return { frost: read(frostTiming), calendar: read(calendarTiming) };
}

function toWindow<T>(
  subject: SubjectRecords,
  rule: CatalogRecord,
  timing: T,
  release: string,
): PlanningWindow<T> {
  const { related } = subject;
  return {
    ...originOf(subject, rule, release),
    action: rule['action'] as WindowAction,
    timing,
    ...seasonOf(subject, rule),
    regions: geographicContextIds(related.get(String(rule['contextId'])))
      .map((id) => text(related.get(id)?.['name']))
      .filter((name) => name !== undefined),
  };
}

/** A window counted from the last spring frost. The first autumn frost is not used. */
function frostTiming(timing: Fields): FrostTiming | undefined {
  const { type, anchor, startOffsetDays, endOffsetDays } = timing;
  return type === 'relative-day-window' &&
    anchor === 'last_spring_frost' &&
    typeof startOffsetDays === 'number' &&
    typeof endOffsetDays === 'number'
    ? { startOffsetDays, endOffsetDays }
    : undefined;
}

function calendarTiming(timing: Fields): CalendarTiming | undefined {
  const start = monthDay(timing['start']);
  const end = monthDay(timing['end']);
  return timing['type'] === 'calendar-date-window' && start && end ? { start, end } : undefined;
}

function monthDay(value: unknown): MonthDay | undefined {
  const { month, day } = object(value);
  return typeof month === 'number' && typeof day === 'number' ? { month, day } : undefined;
}
