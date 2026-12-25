import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { type PlantName } from '../planting';
import {
  type CatalogEvidence,
  type EvidenceItem,
  type EvidenceScope,
  type HarvestTime,
  type SowingPlanting,
  type SowingSuggestion,
  type SowingTiming,
  type SowingTimings,
  type SuggestionState,
} from '../suggestion';

/** Not yet to "Has … come up?" asks again after this many days. */
export const emergenceAskAgainDays = 3;

/** Not yet to "Ready to harvest?" in Log work asks again after this many days. */
export const harvestAskAgainDays = 7;

/** Harvest starts counted from a sown planting's date. */
const fromSowing = ['sowing', 'seeding', 'after_sowing'];
/** Harvest starts counted from a planted planting's date. */
const fromPlanting = [
  'transplanting',
  'planting',
  'planting-sets',
  'planting-tubers',
  'after_transplant',
  'after_planting',
];
/** Harvest starts counted from the day the gardener saw the crop come up. */
const fromCameUp = ['germination', 'after_emergence'];

/** The items of one subject of a planting's chain, with the scope it has for the planting. */
export interface ScopedItems {
  scope: EvidenceScope;
  items: EvidenceItem[];
}

/**
 * A planting's subject chain in the timings: its catalog variety, its catalog crop, then the
 * crop's broader crop. A crop the gardener named has none.
 */
export function sowingChain(
  planting: { crop: PlantName; variety?: PlantName },
  timings: SowingTimings,
): ScopedItems[] {
  if (planting.crop.source !== 'catalog') {
    return [];
  }
  const subjects: { scope: EvidenceScope; id: string }[] = [];
  if (planting.variety?.source === 'catalog') {
    subjects.push({ scope: 'variety', id: planting.variety.subjectId });
  }
  subjects.push({ scope: 'crop', id: planting.crop.subjectId });
  const broader = timings.broader.get(planting.crop.subjectId);
  if (broader) {
    subjects.push({ scope: 'broader-crop', id: broader });
  }
  return subjects.map(({ scope, id }) => ({
    scope,
    items: (timings.items.get(id) ?? []).map((item) => ({ ...item, scope })),
  }));
}

/** A duration in days: days as given, weeks times seven. Hours and months are not counted. */
export function durationDays(amount: number, unit: HarvestTime['unit']): number | undefined {
  if (unit === 'd') {
    return amount;
  }
  return unit === 'wk' ? amount * 7 : undefined;
}

/** The days a germination fact gives: its maximum, or its minimum when it has no maximum. */
function germinationDays(item: EvidenceItem): number | undefined {
  return item.germination?.maximum ?? item.germination?.minimum;
}

interface Due {
  dueOn: LocalDate;
  timing: SowingTiming;
}

/**
 * When to ask whether a sown planting came up: on its sowing day plus the germination days of
 * the most specific subject that has them; with several facts, the latest day. A planted
 * planting is never asked.
 */
export function emergenceDue(
  planting: { start: SowingPlanting['start']; date: LocalDate },
  chain: readonly ScopedItems[],
): Due | undefined {
  if (planting.start !== 'sown') {
    return undefined;
  }
  for (const { items } of chain) {
    const dues = items.flatMap((item): Due[] => {
      const days = germinationDays(item);
      return days === undefined
        ? []
        : [
            {
              dueOn: addDays(planting.date, days),
              timing: {
                factId: item.factId,
                scope: item.scope,
                from: 'sown',
                startOn: planting.date,
                amount: days,
                unit: 'd',
              },
            },
          ];
    });
    const latest = dues.reduce<Due | undefined>(
      (found, due) => (found && found.dueOn >= due.dueOn ? found : due),
      undefined,
    );
    if (latest) {
      return latest;
    }
  }
  return undefined;
}

/** The day a harvest time counts from for the planting, if it counts for it at all. */
function startOf(
  start: string,
  planting: { start: SowingPlanting['start']; date: LocalDate; cameUpOn?: LocalDate },
): { from: SowingTiming['from']; on: LocalDate } | undefined {
  if (fromSowing.includes(start) && planting.start === 'sown') {
    return { from: 'sown', on: planting.date };
  }
  if (fromPlanting.includes(start) && planting.start === 'planted') {
    return { from: 'planted', on: planting.date };
  }
  if (fromCameUp.includes(start) && planting.cameUpOn) {
    return { from: 'came-up', on: planting.cameUpOn };
  }
  return undefined;
}

/**
 * When to ask whether a planting is ready to harvest: the earliest day, start plus the
 * minimum (or else the maximum) time, among the counted times of the most specific subject
 * that has any. A time with a condition, on a fact with conditions, in hours or months, or
 * from a start that does not match the planting is only shown.
 */
export function harvestDue(
  planting: { start: SowingPlanting['start']; date: LocalDate; cameUpOn?: LocalDate },
  chain: readonly ScopedItems[],
): Due | undefined {
  for (const { items } of chain) {
    const dues = items.flatMap((item) =>
      item.conditions?.length
        ? []
        : (item.harvestTimes ?? []).flatMap((time): Due[] => {
            const amount = time.minimum ?? time.maximum;
            const days = amount === undefined ? undefined : durationDays(amount, time.unit);
            const start = startOf(time.start, planting);
            if (time.condition !== undefined || days === undefined || !start || !amount) {
              return [];
            }
            return [
              {
                dueOn: addDays(start.on, days),
                timing: {
                  factId: item.factId,
                  scope: item.scope,
                  from: start.from,
                  startOn: start.on,
                  amount,
                  unit: time.unit as 'd' | 'wk',
                },
              },
            ];
          }),
    );
    const earliest = dues.reduce<Due | undefined>(
      (found, due) => (found && found.dueOn <= due.dueOn ? found : due),
      undefined,
    );
    if (earliest) {
      return earliest;
    }
  }
  return undefined;
}

/**
 * The catalog side of a sowing check's explanation: the facts of the subject whose time the
 * due date comes from, germination for emergence and times to harvest for harvest.
 */
export function sowingEvidence(
  check: 'emergence' | 'harvest',
  chain: readonly ScopedItems[],
  timing: SowingTiming,
  release: string,
): CatalogEvidence {
  const items = (chain.find(({ scope }) => scope === timing.scope)?.items ?? []).filter((item) =>
    check === 'emergence'
      ? item.predicate === 'germination_profile'
      : item.predicate !== 'germination_profile',
  );
  return items.length ? { status: 'evidence', release, items } : { status: 'no-guidance', release };
}

/**
 * A planting's sowing checks that have a due date, in any state: emergence while it was sown
 * and its crop has a germination time, harvest while it has a counted time to harvest.
 * Nothing came up closes both; a harvest entry settles the harvest check.
 */
export function sowingSuggestions(
  planting: SowingPlanting,
  timings: SowingTimings | null,
): SowingSuggestion[] {
  if (!timings) {
    return [];
  }
  const chain = sowingChain(planting.target, timings);
  const record = {
    start: planting.start,
    date: planting.date,
    ...(planting.cameUpOn ? { cameUpOn: planting.cameUpOn } : {}),
  };
  const nothingCameUp = planting.emergence?.state.kind === 'closed';
  const suggestions: SowingSuggestion[] = [];
  const add = (
    check: 'emergence' | 'harvest',
    id: string,
    due: Due | undefined,
    state: SuggestionState,
    evidence: SowingPlanting['emergence'],
  ) => {
    if (!due) {
      return;
    }
    const suggestion: SowingSuggestion = {
      id,
      gardenId: planting.gardenId,
      plantingId: planting.target.plantingId,
      check,
      episode: 1,
      state,
      target: planting.target,
      dueOn: due.dueOn,
      record,
      timing: due.timing,
    };
    if (evidence?.evidence) {
      suggestion.evidence = evidence.evidence;
    }
    suggestions.push(suggestion);
  };
  add(
    'emergence',
    planting.emergenceId,
    emergenceDue(planting, chain),
    planting.emergence?.state ?? { kind: 'open' },
    planting.emergence,
  );
  const harvestState: SuggestionState = planting.harvestedBy
    ? { kind: 'settled', activityId: planting.harvestedBy }
    : nothingCameUp
      ? { kind: 'closed' }
      : (planting.harvest?.state ?? { kind: 'open' });
  add('harvest', planting.harvestId, harvestDue(record, chain), harvestState, planting.harvest);
  return suggestions;
}

/** Whether a sowing check is asked today: open or with its reminder due, and due by today. */
export function sowingCheckDue(suggestion: SowingSuggestion, today: LocalDate): boolean {
  const { state } = suggestion;
  const waiting = state.kind === 'open' || (state.kind === 'reminded' && state.on <= today);
  return waiting && suggestion.dueOn <= today;
}
