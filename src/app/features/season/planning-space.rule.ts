import { type CropProject, type EstimateBasis, type ProjectWindow } from '../crop-project';
import { type LastFrost } from '../garden';
import { nextOccurrence } from '../plan/catalog-windows.rule';
import { type Planting, type PlantingStart, type PlantName } from '../planting';
import {
  type FilledValues,
  type GreenManureStay,
  type NotPlanned,
  type PlanningFacts,
  type PlantFamily,
  type RotationStep,
  type SeasonEntry,
  type SeasonRow,
} from '../season-draft';
import { type Space, type SpaceSun } from '../space';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { projectWindows, spaceArea } from './season-draft.rule';
import { estimateBasis, estimateSeason, plantsPerSquareMetre } from './season-estimate.rule';

/*
 * How crops share the spaces of a garden (ADR-0025): how long each keeps its place, the area
 * free day by day, the equal share and what makes one space better than another. These are
 * Hortinis's own rules on the catalog's values.
 */

/** What a run plans with. The same input always gives the same result. */
export interface PlanningInput {
  rows: readonly SeasonRow[];
  spaces: readonly Space[];
  /** Every planting of the garden, cleared ones included. */
  plantings: readonly Planting[];
  /** The crop projects not done. */
  projects: readonly CropProject[];
  /** By the ID of the row, planting or project. */
  facts: ReadonlyMap<HortinisUuid, PlanningFacts>;
  lastFrost?: LastFrost;
  today: LocalDate;
}

/** A crop in a space from its first day to its last; without a last day, until it is cleared. */
export interface SpaceUse {
  /** The planting, project or draft row. */
  id: HortinisUuid;
  crop: PlantName;
  facts: PlanningFacts;
  start?: PlantingStart;
  from: LocalDate;
  until?: LocalDate;
  /** The year that counts between two crops of a family. */
  year: number;
  /** In m². */
  area: number;
  /** Without a usable amount, it counts as filling its space. */
  fills?: true;
  /** Why it has no last day; `overdue` is past its harvest but not cleared. */
  keeps?: 'overdue' | 'no-end' | NotPlanned;
}

/** A crop without a usable amount, which gets an equal share of the free area. */
export interface Sharer extends SpaceUse {
  /** Room for one plant, in m². */
  needs: number;
}

/** A space while its crops are being placed. */
export interface PlannedSpace {
  space: Space;
  /** Missing when it is not on the plan. */
  area?: number;
  uses: SpaceUse[];
  sharers: Sharer[];
}

export type SpaceProblem =
  | { kind: 'not-on-plan' }
  /** The space's sun is not one the crop grows in. */
  | { kind: 'sun'; sun: SpaceSun }
  /** No free area from a day the crop needs it; without `until`, until something is cleared. */
  | { kind: 'full'; from: LocalDate; until?: LocalDate; by: SpaceUse[] }
  | { kind: 'too-small'; free: number; needs: number }
  /** Green manure: empty only after its last sowing day. */
  | { kind: 'empty-too-late'; emptyFrom: LocalDate; lastSowing: LocalDate }
  /** Green manure: needed again on `until`'s next day, before `needsDays` have passed. */
  | { kind: 'empty-too-short'; until: LocalDate; needsDays: number };

/** The smallest area Hortinis fills in, in m². */
export const smallestArea = 0.01;

/** The years without the same family, a choice of Hortinis (ADR-0025). */
const familyYears: Readonly<Record<PlantFamily, number | undefined>> = {
  onion: 5,
  cabbage: 4,
  nightshade: 4,
  carrot: 4,
  squash: 3,
  pea: 3,
  beet: 3,
  lettuce: 3,
  grass: 3,
  other: undefined,
};

/** The step each step follows: beans, leaves, roots, fruits, then beans again. */
const stepBefore: Readonly<Record<RotationStep, RotationStep>> = {
  beans: 'fruits',
  leaves: 'beans',
  roots: 'leaves',
  fruits: 'roots',
};

export const yearOf = (day: LocalDate) => Number(day.slice(0, 4));

/** Without the noise of adding decimals. */
const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

/** Why Hortinis does not plan a crop, if it does not. */
export function notPlanned(facts: PlanningFacts): NotPlanned | undefined {
  if (facts.status === 'own-crop') {
    return 'own-crop';
  }
  if (facts.status === 'no-catalog' || facts.kind === 'missing') {
    return 'not-in-catalog';
  }
  return facts.kind === 'lasting' ? 'lasting' : undefined;
}

/**
 * How long a green manure sown on `dates` stays in the ground: the time of the sowing season
 * those days are in, or the longest one.
 */
export function greenManureStay(
  facts: PlanningFacts,
  dates: ProjectWindow,
): GreenManureStay | undefined {
  if (facts.status !== 'facts' || !facts.greenManure) {
    return undefined;
  }
  const { stays } = facts.greenManure;
  const window = facts.windows.sown.calendar.find(
    ({ timing }) => nextOccurrence(timing, dates.start).start <= dates.end,
  );
  const inSeason = stays.filter(({ season }) => !season || season === window?.season);
  return (inSeason.length ? inSeason : stays).reduce((a, b) =>
    b.longestDays > a.longestDays ? b : a,
  );
}

/** The days a space rests once a green manure is dug in. */
const waitDays = (facts: PlanningFacts) =>
  facts.status === 'facts' ? (facts.greenManure?.wait?.longestDays ?? 0) : 0;

/** The days a crop keeps its space after its last sowing or planting day, when they are known. */
export function stayDays(
  facts: PlanningFacts,
  start: PlantingStart | undefined,
  dates: ProjectWindow,
): number | undefined {
  if (facts.status !== 'facts' || notPlanned(facts)) {
    return undefined;
  }
  const stay = greenManureStay(facts, dates);
  if (stay) {
    return stay.longestDays + waitDays(facts);
  }
  const { sown, planted, picking } = facts.harvest;
  // With no time from planting, the time from sowing counts from the planting day, to be safe.
  const harvest = start === 'planted' ? (planted ?? sown) : sown;
  return harvest && picking && harvest.longestDays + picking.longestDays;
}

/** The largest area in m² an entry may need; `undefined` without an estimate. */
function largestArea(
  entry: SeasonEntry | undefined,
  basis: EstimateBasis,
  spaceSize?: number,
): number | undefined {
  const area = entry && estimateSeason(entry, basis, spaceSize).area;
  if (!area || area.kind === 'missing') {
    return undefined;
  }
  return tidy(area.kind === 'entered' ? area.value : area.maximum);
}

export function rowArea(
  row: SeasonRow,
  facts: PlanningFacts,
  spaceSize?: number,
): number | undefined {
  return largestArea(row.entry, estimateBasis(row, facts), spaceSize);
}

/** Room for one plant at the row's spacing, in m²; 0 without a spacing. */
export function onePlant(row: SeasonRow, facts: PlanningFacts): number {
  const { spacing } = estimateBasis(row, facts);
  return spacing ? tidy(1 / plantsPerSquareMetre(spacing).minimum) : 0;
}

/** When a crop with these dates is in its space. */
function stayOf(
  facts: PlanningFacts,
  start: PlantingStart | undefined,
  dates: ProjectWindow,
): Pick<SpaceUse, 'from' | 'until' | 'keeps'> {
  const days = stayDays(facts, start, dates);
  return days === undefined
    ? { from: dates.start, keeps: notPlanned(facts) ?? 'no-end' }
    : { from: dates.start, until: addDays(dates.end, days) };
}

/** The use of each sowing or planting of a row with dates, each taking `area`. */
export function rowUses(row: SeasonRow, facts: PlanningFacts, area: number): SpaceUse[] {
  return projectWindows(row).flatMap((dates) =>
    dates
      ? [
          {
            id: row.id,
            crop: row.crop,
            facts,
            ...(row.start ? { start: row.start } : {}),
            ...stayOf(facts, row.start, dates),
            // Repeats of a row count as one crop, in the year of the first.
            year: yearOf(projectWindows(row)[0]?.start ?? dates.start),
            area,
          },
        ]
      : [],
  );
}

/** A draft row with its facts. */
export interface PlannedRow {
  row: SeasonRow;
  facts: PlanningFacts;
}

/**
 * What a row takes of the space it has. A crop Hortinis does not plan fills it without a usable
 * amount; another one then shares the free area, and takes nothing here.
 */
function takenUses({ row, facts }: PlannedRow, spaceSize = 0): SpaceUse[] {
  const needs = rowArea(row, facts, spaceSize);
  if (needs !== undefined) {
    return row.start || notPlanned(facts) ? rowUses(row, facts, needs) : [];
  }
  return notPlanned(facts)
    ? rowUses(row, facts, spaceSize).map((use) => ({ ...use, fills: true }))
    : [];
}

/**
 * Crops in one space whatever their problems: first what is planted, then the smallest areas. A
 * known area too big beside the others takes no room from them, but still counts in the rotation.
 * Draft rows and projects are taken alike, so creating projects changes nothing for the others,
 * and a crop that fills the space does not make the others too big.
 */
function settle(
  area: number,
  planted: readonly SpaceUse[],
  planned: readonly SpaceUse[],
): SpaceUse[] {
  const order = (a: SpaceUse, b: SpaceUse) =>
    a.area - b.area ||
    a.from.localeCompare(b.from) ||
    (a.until ?? '9').localeCompare(b.until ?? '9');
  const settled: SpaceUse[] = [];
  for (const use of [...[...planted].sort(order), ...[...planned].sort(order)]) {
    const known = [...settled.filter(({ fills }) => !fills), use];
    const room = use.fills || leastFree(area, known, [use]) >= 0;
    settled.push(room ? use : { ...use, area: 0 });
  }
  return settled;
}

/** The spaces with what the garden's plantings and projects, and the `rows` in them, take. */
export function plannedSpaces(
  { spaces, plantings, projects, facts, today }: PlanningInput,
  rows: readonly PlannedRow[],
): PlannedSpace[] {
  return spaces.map((space) => {
    const area = spaceArea(space);
    const useOf = (
      { id, crop, start }: Planting | CropProject,
      dates: ProjectWindow,
      entry: SeasonEntry | undefined,
      evidence?: EstimateBasis,
    ): SpaceUse => {
      const known = facts.get(id) ?? { status: 'no-catalog' };
      const needs = largestArea(entry, evidence ?? estimateBasis({ start }, known));
      return {
        id,
        crop,
        facts: known,
        start,
        ...stayOf(known, start, dates),
        year: yearOf(dates.start),
        area: needs ?? area ?? 0,
        ...(needs === undefined ? { fills: true } : {}),
      };
    };
    const planted = plantings
      .filter(({ spaceId }) => spaceId === space.id)
      .map((planting): SpaceUse => {
        const { date, amount, cleared } = planting;
        const use = useOf(
          planting,
          { start: date, end: date },
          amount === undefined ? undefined : { kind: 'count', amount },
        );
        if (cleared) {
          delete use.keeps;
          return {
            ...use,
            until: addDays(cleared, waitDays(use.facts) - 1),
            year: yearOf(cleared),
          };
        }
        if (use.until && use.until < today) {
          delete use.until;
          return { ...use, keeps: 'overdue' };
        }
        return use;
      });
    // A project without dates takes no room, and an overdue one can still be sown today.
    const planned = projects
      .filter(({ spaceId }) => spaceId === space.id)
      .flatMap((project) => {
        const { window, amount, goal, evidence } = project;
        const end = window && (window.end < today ? today : window.end);
        return window && end
          ? [
              useOf(
                project,
                { start: window.start, end },
                amount === undefined ? goal : { kind: 'count', amount },
                evidence,
              ),
            ]
          : [];
      });
    const inDraft = rows
      .filter(({ row }) => row.spaceId === space.id)
      .flatMap((row) => takenUses(row, area));
    return {
      space,
      ...(area === undefined ? {} : { area }),
      uses: settle(area ?? 0, planted, [...planned, ...inDraft]),
      sharers: [],
    };
  });
}

const isThere = ({ from, until }: SpaceUse, day: LocalDate) =>
  from <= day && (!until || until >= day);

const freeOn = (area: number, uses: readonly SpaceUse[], day: LocalDate) =>
  tidy(uses.reduce((free, use) => (isThere(use, day) ? free - use.area : free), area));

/** The days a stretch of time can get fuller: its first, and each one a crop arrives. */
function fullerDays(
  uses: readonly SpaceUse[],
  { from, until }: Pick<SpaceUse, 'from' | 'until'>,
): LocalDate[] {
  return [
    from,
    ...uses.map((use) => use.from).filter((day) => day > from && (!until || day <= until)),
  ].sort();
}

/** The smallest area free over some stays; below 0 when the space is overfull. */
function leastFree(
  area: number,
  uses: readonly SpaceUse[],
  stays: readonly Pick<SpaceUse, 'from' | 'until'>[],
): number {
  return Math.min(
    ...stays.flatMap((stay) => fullerDays(uses, stay).map((day) => freeOn(area, uses, day))),
  );
}

/** The area free in a space over a crop's stays, in m². */
export function freeArea(
  { area = 0, uses }: PlannedSpace,
  stays: readonly Pick<SpaceUse, 'from' | 'until'>[],
): number {
  return Math.max(0, leastFree(area, uses, stays));
}

/**
 * The equal share of a row: over the days of its stays, the smallest free area divided by the
 * number of crops that share it, each sowing counting as one.
 */
export function shareOf(
  { area = 0, uses, sharers }: Pick<PlannedSpace, 'area' | 'uses' | 'sharers'>,
  rowId: HortinisUuid,
): { free: number; sharedBy: number; area: number } | undefined {
  return sharers
    .filter(({ id }) => id === rowId)
    .flatMap((sharer) => fullerDays([...uses, ...sharers], sharer))
    .map((day) => {
      const free = Math.max(0, freeOn(area, uses, day));
      const sharedBy = sharers.filter((sharer) => isThere(sharer, day)).length;
      return { free, sharedBy, area: tidy(free / sharedBy) };
    })
    .reduce<{ free: number; sharedBy: number; area: number } | undefined>(
      (least, share) => (least && least.area <= share.area ? least : share),
      undefined,
    );
}

/**
 * Whether a space has room for a crop's uses, or for one plant of a crop that shares. The crops
 * already sharing it must keep room for one plant too.
 */
export function hasRoom(
  planned: PlannedSpace,
  uses: readonly SpaceUse[],
  sharers: readonly Sharer[] = [],
): boolean {
  const { area } = planned;
  if (area === undefined) {
    return false;
  }
  const after = {
    area,
    uses: [...planned.uses, ...uses],
    sharers: [...planned.sharers, ...sharers],
  };
  if (uses.length && leastFree(area, after.uses, uses) < 0) {
    return false;
  }
  const holdsOne = (space: typeof after, { id, needs }: Sharer) =>
    (shareOf(space, id)?.area ?? 0) >= Math.max(needs, smallestArea);
  return after.sharers.every(
    (sharer) =>
      holdsOne(after, sharer) ||
      (!sharers.includes(sharer) && !holdsOne({ ...planned, area }, sharer)),
  );
}

/** Whether a space gets the sun a crop needs. Sun that is not known does not count against it. */
export function hasSun({ sun }: Space, facts: PlanningFacts): boolean {
  return !sun || facts.status !== 'facts' || !facts.sun || facts.sun.accepts.includes(sun);
}

type EarlierCrop = NonNullable<FilledValues['space']>['before'];

/**
 * The crop of a space that counts for one that starts on `from`: the closest of its family
 * within the family's years, before or after it, or else the last one gone, when it is the step
 * before in the rotation. Only crops recorded in Hortinis are known.
 */
export function earlierCrop(
  { uses, sharers }: PlannedSpace,
  row: Pick<SeasonRow, 'id'>,
  facts: PlanningFacts,
  from: LocalDate,
): EarlierCrop {
  if (facts.status !== 'facts') {
    return undefined;
  }
  const others = [...uses, ...sharers].filter(({ id }) => id !== row.id);
  const family = facts.family?.family;
  const years = family && familyYears[family];
  if (years !== undefined) {
    const apart = ({ year }: SpaceUse) => Math.abs(yearOf(from) - year);
    const [same] = others
      .filter(
        (use) =>
          use.facts.status === 'facts' &&
          use.facts.family?.family === family &&
          apart(use) <= years,
      )
      .sort((a, b) => apart(a) - apart(b));
    if (same) {
      return { kind: 'same-family', crop: same.crop, year: same.year };
    }
  }
  const stepOf = (use: Pick<SpaceUse, 'facts'>) =>
    use.facts.status === 'facts' ? use.facts.step?.step : undefined;
  const last = others
    .filter((use) => use.until && use.until < from && stepOf(use))
    .sort((a, b) => ((a.until ?? '') < (b.until ?? '') ? 1 : -1))[0];
  const step = stepOf({ facts });
  return last && step && stepOf(last) === stepBefore[step]
    ? { kind: 'follows', crop: last.crop, year: last.year }
    : undefined;
}

/** A sowing window of a green manure, the days it then needs, and the rule it comes from. */
export interface GreenWindow {
  dates: ProjectWindow;
  days: number;
  ruleId: string;
}

/** The sowing windows of a green manure for the next time each comes round. */
export function greenWindows(facts: PlanningFacts, today: LocalDate): GreenWindow[] {
  if (facts.status !== 'facts') {
    return [];
  }
  return facts.windows.sown.calendar
    .map(({ id, timing }) => {
      const { start, end } = nextOccurrence(timing, today);
      const dates = { start: start < today ? today : start, end };
      return { dates, days: stayDays(facts, 'sown', dates) ?? 0, ruleId: id };
    })
    .sort((a, b) => (a.dates.start < b.dates.start ? -1 : 1));
}

/** The first day from `from` on with at least `needs` m² free, if one comes. */
function firstFree(
  { area = 0, uses }: PlannedSpace,
  from: LocalDate,
  needs: number,
): LocalDate | undefined {
  return [from, ...uses.flatMap(({ until }) => (until ? [addDays(until, 1)] : []))]
    .filter((day) => day >= from)
    .sort()
    .find((day) => freeOn(area, uses, day) >= needs);
}

/** The first crop to arrive after `from` that leaves less than `needs` m² free. */
function nextCrop(
  { area = 0, uses }: PlannedSpace,
  from: LocalDate,
  needs: number,
): SpaceUse | undefined {
  return uses
    .filter((use) => use.from > from && use.area > 0 && freeOn(area, uses, use.from) < needs)
    .sort((a, b) => (a.from < b.from ? -1 : 1))[0];
}

/** Where a green manure fits between two crops. */
export interface EmptySpell {
  /** Its sowing dates. */
  dates: ProjectWindow;
  /** The area free over its whole stay, in m². */
  free: number;
  /** The crop that needs the space after it. */
  next?: { crop: PlantName; from: LocalDate };
}

/**
 * The first days a green manure can be sown in a space from `from` to `lastDay`, and stay for
 * `days` with `needs` m² free. Without a `lastDay`, only the first of those days.
 */
export function emptySpell(
  planned: PlannedSpace,
  from: LocalDate,
  lastDay: LocalDate | undefined,
  days: number,
  needs = smallestArea,
): EmptySpell | undefined {
  if (planned.area === undefined) {
    return undefined;
  }
  const start = firstFree(planned, from, needs);
  if (!start || (lastDay && start > lastDay)) {
    return undefined;
  }
  const next = nextCrop(planned, start, needs);
  if (next && addDays(start, days) >= next.from) {
    // Too short: look again from the day that crop arrives.
    return emptySpell(planned, next.from, lastDay, days, needs);
  }
  const last = lastDay ?? start;
  const latest = next ? addDays(next.from, -1 - days) : last;
  const end = latest < last ? latest : last;
  return {
    dates: { start, end },
    free: freeArea(planned, [{ from: start, until: addDays(end, days) }]),
    ...(next ? { next: { crop: next.crop, from: next.from } } : {}),
  };
}

/**
 * Every problem of each space for a row, for the gardener to choose one anyway and for the note
 * that stays afterwards. Areas Hortinis filled in take no room here, since a run would shrink
 * them. A space without a problem has an empty list; unknown sun is not a problem.
 */
export function spaceProblems(
  row: SeasonRow,
  input: PlanningInput,
): { spaceId: HortinisUuid; problems: SpaceProblem[] }[] {
  const factsOf = ({ id }: SeasonRow): PlanningFacts =>
    input.facts.get(id) ?? { status: 'no-catalog' };
  const facts = factsOf(row);
  const others = input.rows
    .filter(({ id }) => id !== row.id)
    .map((other) => ({
      row: other.filled?.entry ? { ...other, entry: undefined } : other,
      facts: factsOf(other),
    }));
  return plannedSpaces(input, others).map((space) => ({
    spaceId: space.space.id,
    problems: [
      ...(space.space.sun && !hasSun(space.space, facts)
        ? [{ kind: 'sun' as const, sun: space.space.sun }]
        : []),
      ...(space.area === undefined
        ? [{ kind: 'not-on-plan' as const }]
        : notPlanned(facts)
          ? []
          : roomProblem(space, row, facts, input.today)),
    ],
  }));
}

function roomProblem(
  planned: PlannedSpace,
  row: SeasonRow,
  facts: PlanningFacts,
  today: LocalDate,
): SpaceProblem[] {
  const needs = row.filled?.entry ? undefined : rowArea(row, facts, planned.area);
  if (facts.status === 'facts' && facts.greenManure && (!row.dates || row.filled?.dates)) {
    return greenProblem(planned, greenWindows(facts, today), needs);
  }
  if (!row.start) {
    return [];
  }
  const uses = rowUses(row, facts, needs ?? Math.max(onePlant(row, facts), smallestArea));
  if (!uses.length || hasRoom({ ...planned, sharers: [] }, uses)) {
    return [];
  }
  const { area = 0 } = planned;
  const full = uses
    .flatMap((use) => fullerDays(planned.uses, use))
    .sort()
    .find((day) => freeOn(area, planned.uses, day) < smallestArea);
  return full
    ? [fullFrom(planned, full)]
    : [
        {
          kind: 'too-small',
          free: freeArea(planned, uses),
          // Sowings that overlap need their areas together.
          needs: tidy(-leastFree(0, uses, uses)),
        },
      ];
}

function fullFrom(planned: PlannedSpace, from: LocalDate): SpaceProblem {
  const free = firstFree(planned, from, smallestArea);
  return {
    kind: 'full',
    from,
    ...(free ? { until: addDays(free, -1) } : {}),
    by: planned.uses.filter((use) => use.area > 0 && isThere(use, from)),
  };
}

function greenProblem(
  planned: PlannedSpace,
  windows: readonly GreenWindow[],
  needs: number | undefined,
): SpaceProblem[] {
  const spell = (area?: number) =>
    windows
      .map(({ dates, days }) => emptySpell(planned, dates.start, dates.end, days, area))
      .find((found) => found);
  const [window] = windows;
  if (!window || spell(needs)) {
    return [];
  }
  const empty = spell();
  if (empty) {
    return [{ kind: 'too-small', free: empty.free, needs: needs ?? smallestArea }];
  }
  const { dates, days } = window;
  const emptyFrom = firstFree(planned, dates.start, smallestArea);
  if (!emptyFrom) {
    return [fullFrom(planned, dates.start)];
  }
  if (emptyFrom > dates.end) {
    return [{ kind: 'empty-too-late', emptyFrom, lastSowing: dates.end }];
  }
  const next = nextCrop(planned, emptyFrom, smallestArea);
  return next ? [{ kind: 'empty-too-short', until: addDays(next.from, -1), needsDays: days }] : [];
}
