import { type HortinisDatabase } from '../hortinis-database';
import { targetNames } from './activity-target';
import { suggestionKey, type SuggestionRecord } from './suggestion-record';
import { toState } from './suggestion-links';
import { type SowingPlanting } from '../../features/suggestion';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/*
 * Reads for the sowing checks: emergence and harvest. Hortinis derives when they are due from
 * each planting and the catalog; their records hold only the gardener's answers.
 */

/** A stored sowing check answer as the rules see it. */
function toAnswer(record: SuggestionRecord | undefined): SowingPlanting['emergence'] {
  if (!record) {
    return undefined;
  }
  return record.evidence
    ? { state: toState(record), evidence: record.evidence }
    : { state: toState(record) };
}

/**
 * The plantings of a garden not cleared, or one of them even when cleared, with their sowing
 * check answers, the day each came up (its latest Came up entry) and a harvest entry on it,
 * if any.
 */
export async function sowingPlantings(
  database: HortinisDatabase,
  gardenId: HortinisUuid,
  plantingId?: HortinisUuid,
  /** The garden's target names when the caller has read them already. */
  read?: Awaited<ReturnType<typeof targetNames>>,
): Promise<SowingPlanting[]> {
  const [names, records, entries] = await Promise.all([
    read ?? targetNames(database, gardenId),
    database.suggestion
      .where('gardenId')
      .equals(gardenId)
      .filter(({ check }) => check === 'emergence' || check === 'harvest')
      .toArray(),
    database.activity
      .where('gardenId')
      .equals(gardenId)
      .filter(
        ({ kind, check, observation }) =>
          kind === 'harvest' ||
          (kind === 'check' && check === 'emergence' && observation === 'came-up'),
      )
      .toArray(),
  ]);
  // The garden list leaves cleared plantings out; a lookup by ID still finds one.
  const plantings = names.plantings.filter(({ id, clearedOn }) =>
    plantingId === undefined ? !clearedOn : id === plantingId,
  );
  return plantings.map((record) => {
    const emergenceId = suggestionKey(gardenId, record.id, 'emergence', 1);
    const harvestId = suggestionKey(gardenId, record.id, 'harvest', 1);
    const own = entries.filter((entry) => entry.plantingId === record.id);
    const cameUp = own
      .filter(({ kind }) => kind === 'check')
      .map(({ date }) => date)
      .sort()
      .at(-1);
    const harvest = own.find(({ kind }) => kind === 'harvest');
    const planting: SowingPlanting = {
      target: names.plantingDetails(record),
      gardenId,
      start: record.start,
      date: record.date as LocalDate,
      emergenceId,
      harvestId,
    };
    const emergence = toAnswer(records.find(({ id }) => id === emergenceId));
    if (emergence) {
      planting.emergence = emergence;
    }
    const harvestAnswer = toAnswer(records.find(({ id }) => id === harvestId));
    if (harvestAnswer) {
      planting.harvest = harvestAnswer;
    }
    if (cameUp) {
      planting.cameUpOn = cameUp as LocalDate;
    }
    if (harvest) {
      planting.harvestedBy = harvest.id;
    }
    return planting;
  });
}
