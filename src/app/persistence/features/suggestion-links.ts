import { type HortinisDatabase } from '../hortinis-database';
import { type ActivityRecord } from './activity-record';
import { type PlantingRecord } from './planting-record';
import { type SuggestionRecord } from './suggestion-record';
import { type CheckKind } from '../../features/activity';
import { type SuggestionState } from '../../features/suggestion';
import {
  active,
  type Episode,
  settles,
  unanswered,
} from '../../features/suggestion/suggestions.rule';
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

/** The highest-numbered episode of a check on a planting; a new one takes the next number. */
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

/**
 * The episode a new check or watering of a planting applies to: the active one, or else the
 * highest-numbered one. An accepted episode stays active while its task is open, even when a
 * later episode exists.
 */
export async function currentEpisode(
  database: HortinisDatabase,
  plantingId: HortinisUuid,
  check: CheckKind,
): Promise<{ record: SuggestionRecord; episode: Episode } | undefined> {
  const records = await database.suggestion
    .where('plantingId')
    .equals(plantingId)
    .filter((record) => record.check === check)
    .toArray();
  records.sort((a, b) => b.episode - a.episode);
  let current: { record: SuggestionRecord; episode: Episode } | undefined;
  for (const record of records) {
    const episode = await episodeOf(database, record);
    current ??= { record, episode };
    if (active(episode)) {
      return { record, episode };
    }
  }
  return current;
}

/** The latest Moist check of a planting, other than `except`. */
export async function lastMoistOn(
  database: HortinisDatabase,
  plantingId: HortinisUuid,
  except?: HortinisUuid,
): Promise<LocalDate | undefined> {
  const dates = (
    await database.activity
      .where('plantingId')
      .equals(plantingId)
      .filter(
        (record) =>
          record.kind === 'check' && record.observation === 'moist' && record.id !== except,
      )
      .toArray()
  ).map(({ date }) => date as LocalDate);
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : undefined;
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

/** Settled by a watering entry. A reminder date is kept for when the watering is undone. */
function settled(record: SuggestionRecord, by: HortinisUuid): SuggestionRecord {
  const result: SuggestionRecord = { ...record, state: 'settled', settledBy: by };
  delete result.closedBy;
  return result;
}

/**
 * An unanswered suggestion opened again: settled by another watering on or after its latest
 * Dry check when there is one, else reminded until its date, else open. It has no evidence
 * copy, so its explanation is read live again.
 */
async function reopened(
  database: HortinisDatabase,
  record: SuggestionRecord,
  exceptWatering?: HortinisUuid,
): Promise<SuggestionRecord> {
  const base: SuggestionRecord = {
    ...record,
    state: record.remindOn ? 'reminded' : 'open',
  };
  delete base.taskId;
  delete base.settledBy;
  delete base.closedBy;
  delete base.evidence;
  const planting = await database.planting.get(record.plantingId);
  const episode = await episodeOf(database, base);
  const other =
    planting &&
    (await wateringsOf(database, planting, exceptWatering)).find((watering) =>
      settles(episode, watering.date as LocalDate),
    );
  return other ? settled(base, other.id) : base;
}

/** Whether no later episode exists for the suggestion's planting and check. */
async function isLatest(database: HortinisDatabase, record: SuggestionRecord): Promise<boolean> {
  return (await latestEpisode(database, record.plantingId, record.check))?.id === record.id;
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
      for (const later of await laterEpisodes(database, linked)) {
        if (later.closedBy === 'task-reopened') {
          await database.suggestion.put(await reopened(database, later));
        }
      }
    }
  }
  for (const planting of await plantingsWatered(database, record)) {
    const current = await currentEpisode(database, planting.id, 'watering');
    if (current && settles(current.episode, record.date as LocalDate)) {
      await database.suggestion.put(settled(current.record, record.id));
    }
  }
}

/** The episodes of the same planting and check numbered after `record`. */
async function laterEpisodes(database: HortinisDatabase, record: SuggestionRecord) {
  return database.suggestion
    .where('plantingId')
    .equals(record.plantingId)
    .filter(({ check, episode }) => check === record.check && episode > record.episode)
    .toArray();
}

/**
 * Undoes what a deleted watering entry settled. A suggestion settled by marking its task done
 * is accepted again, since the task opens again; a later unanswered episode closes, so the
 * planting never has two active suggestions, and restoring the entry opens it again. Another
 * suggestion opens again if no later episode exists.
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
    if (suggestion.taskId) {
      const accepted: SuggestionRecord = { ...suggestion, state: 'accepted' };
      delete accepted.settledBy;
      await database.suggestion.put(accepted);
      for (const later of await laterEpisodes(database, suggestion)) {
        if (unanswered(await episodeOf(database, later))) {
          await database.suggestion.put({ ...later, state: 'closed', closedBy: 'task-reopened' });
        }
      }
    } else if (await isLatest(database, suggestion)) {
      await database.suggestion.put(await reopened(database, suggestion, record.id));
    }
  }
}

/**
 * After a check entry is deleted. An unanswered suggestion left with no Dry check closes. A
 * suggestion its Moist check closed opens again while it is the latest episode, still has a
 * Dry check and no other Moist check is dated on or after its latest Dry one.
 */
export async function afterCheckDeleted(
  database: HortinisDatabase,
  record: ActivityRecord,
): Promise<void> {
  const suggestion = record.suggestionId && (await database.suggestion.get(record.suggestionId));
  if (!suggestion) {
    return;
  }
  if (record.check === 'emergence') {
    // The emergence check is asked again; its due date comes from the planting.
    if (suggestion.settledBy === record.id || suggestion.answeredBy === record.id) {
      const asked: SuggestionRecord = { ...suggestion, state: 'open' };
      delete asked.settledBy;
      delete asked.closedBy;
      delete asked.answeredBy;
      await database.suggestion.put(asked);
    }
    return;
  }
  const episode = await episodeOf(database, suggestion);
  if (record.observation === 'moist') {
    const moist = await lastMoistOn(database, suggestion.plantingId, record.id);
    if (
      suggestion.closedBy === 'moist' &&
      episode.observedOn !== undefined &&
      (moist === undefined || moist < episode.observedOn) &&
      (await isLatest(database, suggestion))
    ) {
      await database.suggestion.put(await reopened(database, suggestion));
    }
    return;
  }
  if (suggestion.state === 'open' || suggestion.state === 'reminded') {
    if (episode.observedOn === undefined) {
      await database.suggestion.put({ ...suggestion, state: 'closed', closedBy: 'entry-deleted' });
    }
  }
}

/**
 * After a check entry is restored. A Dry check opens again the suggestion its deletion closed;
 * a Moist check closes again the unanswered suggestion it had closed.
 */
export async function afterCheckRestored(
  database: HortinisDatabase,
  record: ActivityRecord,
): Promise<void> {
  const suggestion = record.suggestionId && (await database.suggestion.get(record.suggestionId));
  if (!suggestion) {
    return;
  }
  if (record.check === 'emergence') {
    // The restored answer applies again unless the check was answered meanwhile.
    if (suggestion.state === 'open' || suggestion.state === 'reminded') {
      const answered: SuggestionRecord = { ...suggestion };
      delete answered.remindOn;
      await database.suggestion.put(
        record.observation === 'came-up'
          ? { ...answered, state: 'settled', settledBy: record.id }
          : { ...answered, state: 'closed', closedBy: 'nothing-came-up', answeredBy: record.id },
      );
    }
    return;
  }
  if (record.observation === 'moist') {
    if (unanswered(await episodeOf(database, suggestion))) {
      await database.suggestion.put({ ...suggestion, state: 'closed', closedBy: 'moist' });
    }
    return;
  }
  if (suggestion.closedBy === 'entry-deleted' && (await isLatest(database, suggestion))) {
    await database.suggestion.put(await reopened(database, suggestion));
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
