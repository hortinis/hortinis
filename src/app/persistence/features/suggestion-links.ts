import { type HortinisDatabase } from '../hortinis-database';
import { type ActivityRecord } from './activity-record';
import { type PlantingRecord } from './planting-record';
import { type SuggestionRecord } from './suggestion-record';
import { type CheckKind } from '../../features/activity';
import { type SuggestionState } from '../../features/suggestion';
import { type Episode, settles } from '../../features/suggestion/suggestions.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/*
 * Suggestion writes that other persistence classes make inside their own transactions. The
 * caller's transaction must include `planting`, `task`, `activity` and `suggestion`.
 */

export function toState(record: SuggestionRecord): SuggestionState {
  switch (record.state) {
    case 'reminded':
      return { kind: 'reminded', on: record.remindOn as LocalDate };
    case 'accepted':
      return { kind: 'accepted', taskId: record.taskId as HortinisUuid };
    case 'settled':
      return { kind: 'settled', activityId: record.settledBy as HortinisUuid };
    default:
      return { kind: record.state };
  }
}

/** The Dry check entries counted in a suggestion. */
export function dryChecks(database: HortinisDatabase, suggestionId: string) {
  return database.activity
    .where('suggestionId')
    .equals(suggestionId)
    .filter(({ kind, observation }) => kind === 'check' && observation === 'dry')
    .toArray();
}

/** The rules' view of an episode: its state, latest Dry date and whether its task is open. */
export async function episodeOf(
  database: HortinisDatabase,
  record: SuggestionRecord,
): Promise<Episode> {
  const dates = (await dryChecks(database, record.id)).map(({ date }) => date as LocalDate);
  const episode: Episode = { state: toState(record) };
  if (dates.length) {
    episode.observedOn = dates.reduce((latest, date) => (date > latest ? date : latest));
  }
  if (record.state === 'accepted' && record.taskId) {
    const task = await database.task.get(record.taskId);
    episode.taskOpen = task !== undefined && !task.completedOn;
  }
  return episode;
}

/** The latest episode of a check on a planting. Only the latest one can be active. */
export async function latestEpisode(
  database: HortinisDatabase,
  plantingId: HortinisUuid,
  check: CheckKind,
): Promise<SuggestionRecord | undefined> {
  const records = await database.suggestion
    .where('plantingId')
    .equals(plantingId)
    .filter((record) => record.check === check)
    .toArray();
  return records.reduce<SuggestionRecord | undefined>(
    (latest, record) => (latest && latest.episode > record.episode ? latest : record),
    undefined,
  );
}

/** Watering entries of a planting or of its whole space, other than `except`. */
export async function wateringsOf(
  database: HortinisDatabase,
  planting: PlantingRecord,
  except?: HortinisUuid,
): Promise<ActivityRecord[]> {
  return database.activity
    .where('gardenId')
    .equals(planting.gardenId)
    .filter(
      (record) =>
        record.kind === 'watering' &&
        record.id !== except &&
        (record.plantingId === planting.id || record.spaceId === planting.spaceId),
    )
    .toArray();
}

/** The planting a watering entry covers, or every planting of the space it covers. */
async function plantingsWatered(
  database: HortinisDatabase,
  record: ActivityRecord,
): Promise<PlantingRecord[]> {
  if (record.plantingId) {
    const planting = await database.planting.get(record.plantingId);
    return planting ? [planting] : [];
  }
  return record.spaceId ? database.planting.where('spaceId').equals(record.spaceId).toArray() : [];
}

function settled(record: SuggestionRecord, by: HortinisUuid): SuggestionRecord {
  const result: SuggestionRecord = { ...record, state: 'settled', settledBy: by };
  delete result.remindOn;
  delete result.closedBy;
  return result;
}

/**
 * Settles what a new or restored watering entry answers: the suggestion whose task it
 * completes, and every unanswered watering suggestion of the plantings it covers whose latest
 * Dry check is on or before its date.
 */
export async function settleByWatering(
  database: HortinisDatabase,
  record: ActivityRecord,
): Promise<void> {
  if (record.kind !== 'watering') {
    return;
  }
  if (record.taskId && record.suggestionId) {
    const linked = await database.suggestion.get(record.suggestionId);
    if (linked?.state === 'accepted' && linked.taskId === record.taskId) {
      await database.suggestion.put(settled(linked, record.id));
    }
  }
  for (const planting of await plantingsWatered(database, record)) {
    const latest = await latestEpisode(database, planting.id, 'watering');
    if (latest && settles(await episodeOf(database, latest), record.date as LocalDate)) {
      await database.suggestion.put(settled(latest, record.id));
    }
  }
}

/**
 * Undoes what a deleted watering entry settled. A suggestion settled by marking its task done
 * is accepted again, since the task opens again. Another settles the latest episode again with
 * another qualifying watering, or opens it again.
 */
export async function unsettleByWatering(
  database: HortinisDatabase,
  record: ActivityRecord,
): Promise<void> {
  const settledByIt = await database.suggestion
    .where('gardenId')
    .equals(record.gardenId)
    .filter(({ state, settledBy }) => state === 'settled' && settledBy === record.id)
    .toArray();
  for (const suggestion of settledByIt) {
    const reopened: SuggestionRecord = { ...suggestion };
    delete reopened.settledBy;
    if (suggestion.taskId) {
      await database.suggestion.put({ ...reopened, state: 'accepted' });
      continue;
    }
    const [latest, planting] = await Promise.all([
      latestEpisode(database, suggestion.plantingId, suggestion.check),
      database.planting.get(suggestion.plantingId),
    ]);
    if (latest?.id !== suggestion.id || !planting) {
      continue;
    }
    const episode = await episodeOf(database, { ...reopened, state: 'open' });
    const other = (await wateringsOf(database, planting, record.id)).find((watering) =>
      settles(episode, watering.date as LocalDate),
    );
    await database.suggestion.put(
      other ? settled(reopened, other.id) : { ...reopened, state: 'open' },
    );
  }
}

/** After a Dry check entry is deleted: an unanswered suggestion left with no Dry check closes. */
export async function afterCheckDeleted(
  database: HortinisDatabase,
  record: ActivityRecord,
): Promise<void> {
  const suggestion = record.suggestionId && (await database.suggestion.get(record.suggestionId));
  if (
    !suggestion ||
    (suggestion.state !== 'open' && suggestion.state !== 'reminded') ||
    (await dryChecks(database, suggestion.id)).length > 0
  ) {
    return;
  }
  const closed: SuggestionRecord = { ...suggestion, state: 'closed', closedBy: 'entry-deleted' };
  delete closed.remindOn;
  await database.suggestion.put(closed);
}

/** After a Dry check entry is restored: the suggestion its deletion closed opens again. */
export async function afterCheckRestored(
  database: HortinisDatabase,
  record: ActivityRecord,
): Promise<void> {
  const suggestion = record.suggestionId && (await database.suggestion.get(record.suggestionId));
  if (!suggestion || suggestion.closedBy !== 'entry-deleted') {
    return;
  }
  const latest = await latestEpisode(database, suggestion.plantingId, suggestion.check);
  if (latest?.id === suggestion.id) {
    const reopened: SuggestionRecord = { ...suggestion, state: 'open' };
    delete reopened.closedBy;
    await database.suggestion.put(reopened);
  }
}

/** After a task made from a suggestion is deleted: its accepted suggestion closes. */
export async function afterTaskDeleted(
  database: HortinisDatabase,
  suggestionId: string,
  taskId: HortinisUuid,
): Promise<void> {
  const suggestion = await database.suggestion.get(suggestionId);
  if (suggestion?.state === 'accepted' && suggestion.taskId === taskId) {
    await database.suggestion.put({ ...suggestion, state: 'closed', closedBy: 'task-deleted' });
  }
}

/** Removes a planting's suggestions and dismissals with it. */
export async function removePlantingSuggestions(
  database: HortinisDatabase,
  plantingId: HortinisUuid,
): Promise<void> {
  await database.suggestion.where('plantingId').equals(plantingId).delete();
  await database.dismissal.where('plantingId').equals(plantingId).delete();
}
