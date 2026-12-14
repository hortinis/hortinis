import { inject, Service } from '@angular/core';
import { HortinisDatabase } from '../hortinis-database';
import { toActivityRecord } from './activity-persistence';
import { type ActivityRecord } from './activity-record';
import { requireEnabledGarden, requireTarget, targetNames } from './activity-target';
import { PlantingUnavailable } from './planting-persistence';
import { type PlantingRecord } from './planting-record';
import {
  afterCheckDeleted,
  currentEpisode,
  dryChecks,
  episodeOf,
  lastMoistOn,
  latestEpisode,
  settleByWatering,
  toState,
  wateringsOf,
} from './suggestion-links';
import {
  dismissalKey,
  type DismissalRecord,
  sowingKeyParts,
  suggestionKey,
  type SuggestionRecord,
} from './suggestion-record';
import { sowingPlantings } from './suggestion-sowing';
import { type Activity, type CheckKind } from '../../features/activity';
import {
  type CheckInput,
  type Dismissal,
  type EmergenceObservation,
  type EvidenceCopy,
  type SowingPlanting,
  type WateringSuggestion,
} from '../../features/suggestion';
import {
  emergenceAskAgainDays,
  harvestAskAgainDays,
} from '../../features/suggestion/sowing-checks.rule';
import { afterDry, closesOnMoist, unanswered } from '../../features/suggestion/suggestions.rule';
import { addDays, type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

/** The suggestion is missing or belongs to another garden. */
export class SuggestionUnavailable extends Error {}

/** The suggestion already has another response, or no longer takes this one. */
export class SuggestionAnswered extends Error {}

/** A watering for a suggestion is dated before its latest Dry check. */
export class WateringBeforeObservation extends Error {}

/**
 * A garden's watering suggestions and dismissals, and its plantings with their sowing check
 * answers, as Tasks needs them before the catalog dates the sowing checks.
 */
export interface GardenSuggestionRecords {
  suggestions: WateringSuggestion[];
  dismissals: Dismissal[];
  sowing: SowingPlanting[];
}

/**
 * The sowing check answers given in Log work: the day they are given, from which Not yet
 * counts, and the evidence copies saved with them.
 */
export interface SowingEvidence {
  today: LocalDate;
  emergence?: EvidenceCopy;
  harvest?: EvidenceCopy;
}

function withoutResponse(record: SuggestionRecord): SuggestionRecord {
  const result = { ...record };
  delete result.remindOn;
  delete result.taskId;
  delete result.settledBy;
  delete result.closedBy;
  delete result.evidence;
  return result;
}

/**
 * Suggestion episodes and dismissals (ADR-0025). Each write is one transaction that checks the
 * garden and the planting; writes linked to tasks and history share their transaction.
 */
@Service()
export class SuggestionPersistence {
  private readonly database = inject(HortinisDatabase);

  /**
   * Records the check answers on a planting, with work from the same save when given, all on
   * the check's date, in one transaction. A Dry check joins the active suggestion or opens a
   * new episode; a Moist one closes an unanswered suggestion. Sowing check answers are
   * written as `answerEmergence` and `askAgain` do; Not yet asks again a fixed number of days
   * after `evidence.today`, the day it is given. A retry writes nothing twice. Returns the suggestion the soil check
   * is counted in: the one a Dry check joined or opened, or the one a Moist check closed.
   */
  async recordCheck(
    gardenId: HortinisUuid,
    checkId: HortinisUuid,
    input: CheckInput,
    work?: Activity,
    evidence?: SowingEvidence,
  ): Promise<string | undefined> {
    if (!evidence && (input.emergence || input.harvest)) {
      throw new Error('Sowing check answers need the day they are given.');
    }
    // Without sowing answers, nothing counts from today.
    const sowing = evidence ?? { today: input.date };
    const { garden, space, planting, task, activity, suggestion, dismissal } = this.database;
    const tables = [garden, space, planting, task, activity, suggestion, dismissal];
    return this.database.transaction('rw', tables, async () => {
      const retried = await activity.get(checkId);
      if (retried && retried.gardenId !== gardenId) {
        throw new PlantingUnavailable('Planting unavailable.');
      }
      await requireEnabledGarden(this.database, gardenId);
      await this.gardenPlanting(gardenId, input.plantingId, !retried);
      if (work && !(await activity.get(work.id))) {
        await requireTarget(this.database, gardenId, work.target, true);
        const workRecord = toActivityRecord(work);
        await activity.add(workRecord);
        await settleByWatering(this.database, workRecord);
      }
      // A note goes on the work entry, else on the soil check, else on the emergence entry.
      const note = work ? undefined : input.note;
      if (input.emergence) {
        const key = suggestionKey(gardenId, input.plantingId, 'emergence', 1);
        const { answer, entryId } = input.emergence;
        if (answer === 'not-yet') {
          // Counted from the day the answer is given, so it never asks again on a past day.
          const on = addDays(sowing.today, emergenceAskAgainDays);
          await this.writeAskAgain(key, on, sowing.emergence);
        } else {
          const entryNote = input.observation ? undefined : note;
          await this.writeEmergence(key, entryId, answer, input.date, sowing.emergence, entryNote);
        }
      }
      if (input.harvest === 'not-yet') {
        const key = suggestionKey(gardenId, input.plantingId, 'harvest', 1);
        const on = addDays(sowing.today, harvestAskAgainDays);
        await this.writeAskAgain(key, on, sowing.harvest);
      }
      if (!input.observation) {
        return undefined;
      }
      if (retried) {
        return retried.suggestionId;
      }
      const plantingRecord = await this.gardenPlanting(gardenId, input.plantingId);
      const check: ActivityRecord = {
        id: checkId,
        gardenId,
        kind: 'check',
        check: 'watering',
        observation: input.observation,
        plantingId: input.plantingId,
        date: input.date,
      };
      if (note !== undefined) {
        check.note = note;
      }
      const current = await currentEpisode(this.database, input.plantingId, 'watering');
      if (input.observation === 'moist') {
        if (current && closesOnMoist(current.episode, input.date)) {
          check.suggestionId = current.record.id;
          await suggestion.put({ ...current.record, state: 'closed', closedBy: 'moist' });
        }
        await activity.add(check);
        // The suggestion this Moist check closed, if any.
        return check.suggestionId;
      }
      const outcome = afterDry(current?.episode, input.date, {
        dismissed: (await dismissal.get(dismissalKey(input.plantingId, 'watering'))) !== undefined,
        lastWateredOn: await this.lastWateredOn(plantingRecord),
        lastMoistOn: await lastMoistOn(this.database, input.plantingId),
      });
      if (outcome === 'join' && current) {
        check.suggestionId = current.record.id;
      }
      if (outcome === 'open') {
        const latest = await latestEpisode(this.database, input.plantingId, 'watering');
        const number = (latest?.episode ?? 0) + 1;
        const id = suggestionKey(gardenId, input.plantingId, 'watering', number);
        await suggestion.add({
          id,
          gardenId,
          plantingId: input.plantingId,
          check: 'watering',
          episode: number,
          state: 'open',
        });
        check.suggestionId = id;
      }
      await activity.add(check);
      return check.suggestionId;
    });
  }

  /**
   * Came up or Nothing came up to a planting's emergence check: a history entry linked to the
   * check, which it settles or closes with the evidence copy. Nothing came up also ends the
   * harvest check. A retry with the same entry ID writes nothing.
   */
  async answerEmergence(
    gardenId: HortinisUuid,
    suggestionId: string,
    entryId: HortinisUuid,
    answer: EmergenceObservation,
    date: LocalDate,
    evidence: EvidenceCopy,
  ): Promise<void> {
    const { garden, planting, activity, suggestion } = this.database;
    await this.database.transaction('rw', [garden, planting, activity, suggestion], async () => {
      await this.sowingCheck(gardenId, suggestionId, 'emergence', true);
      await this.writeEmergence(suggestionId, entryId, answer, date, evidence);
    });
  }

  /**
   * Not yet to a sowing check: asks again on `on`, with the evidence copy. A sowing check that
   * was answered otherwise takes no Not yet.
   */
  async askAgain(
    gardenId: HortinisUuid,
    suggestionId: string,
    on: LocalDate,
    evidence: EvidenceCopy,
  ): Promise<void> {
    const { garden, planting, activity, suggestion } = this.database;
    await this.database.transaction('rw', [garden, planting, activity, suggestion], async () => {
      await this.sowingCheck(gardenId, suggestionId, undefined, true);
      await this.writeAskAgain(suggestionId, on, evidence);
    });
  }

  /** Undoes Not yet: the sowing check is asked again at once. */
  async undoAskAgain(gardenId: HortinisUuid, suggestionId: string): Promise<void> {
    const { garden, planting, suggestion } = this.database;
    await this.database.transaction('rw', [garden, planting, suggestion], async () => {
      await this.sowingCheck(gardenId, suggestionId);
      const record = await suggestion.get(suggestionId);
      if (record?.state === 'reminded') {
        await suggestion.put({ ...withoutResponse(record), state: 'open' });
      } else if (record && record.state !== 'open') {
        throw new SuggestionAnswered('Suggestion answered.');
      }
    });
  }

  /** Undoes Came up or Nothing came up: deletes the entry and asks the check again. */
  async undoEmergence(
    gardenId: HortinisUuid,
    suggestionId: string,
    entryId: HortinisUuid,
  ): Promise<void> {
    const { garden, planting, task, activity, suggestion } = this.database;
    const tables = [garden, planting, task, activity, suggestion];
    await this.database.transaction('rw', tables, async () => {
      await this.sowingCheck(gardenId, suggestionId, 'emergence');
      const entry = await activity.get(entryId);
      if (!entry) {
        return;
      }
      if (entry.gardenId !== gardenId || entry.suggestionId !== suggestionId) {
        throw new SuggestionAnswered('Suggestion answered.');
      }
      await activity.delete(entryId);
      await afterCheckDeleted(this.database, entry);
    });
  }

  /** A planting's sowing checks as the rules need them, from one of their IDs. */
  async sowingPlanting(
    gardenId: HortinisUuid,
    suggestionId: string,
  ): Promise<SowingPlanting | undefined> {
    const parts = sowingKeyParts(suggestionId);
    if (parts?.gardenId !== gardenId) {
      return undefined;
    }
    return (await sowingPlantings(this.database, gardenId, parts.plantingId))[0];
  }

  /** A planting of the garden with what its sowing checks need. */
  async sowingPlantingOf(
    gardenId: HortinisUuid,
    plantingId: HortinisUuid,
  ): Promise<SowingPlanting | undefined> {
    return (await sowingPlantings(this.database, gardenId, plantingId))[0];
  }

  /** Checks that a sowing check's ID names a planting of the garden; returns its record. */
  private async sowingCheck(
    gardenId: HortinisUuid,
    suggestionId: string,
    check?: 'emergence' | 'harvest',
    refuseCleared = false,
  ): Promise<SuggestionRecord | undefined> {
    await requireEnabledGarden(this.database, gardenId);
    const parts = sowingKeyParts(suggestionId);
    if (!parts || parts.gardenId !== gardenId || (check && parts.check !== check)) {
      throw new SuggestionUnavailable('Suggestion unavailable.');
    }
    await this.gardenPlanting(gardenId, parts.plantingId, refuseCleared);
    return this.database.suggestion.get(suggestionId);
  }

  /** Writes Came up or Nothing came up; the caller's transaction checked the planting. */
  private async writeEmergence(
    suggestionId: string,
    entryId: HortinisUuid,
    answer: EmergenceObservation,
    date: LocalDate,
    evidence: EvidenceCopy | undefined,
    note?: string,
  ): Promise<void> {
    const { activity, suggestion } = this.database;
    if (await activity.get(entryId)) {
      return;
    }
    const parts = sowingKeyParts(suggestionId);
    const record = await suggestion.get(suggestionId);
    if (!parts || (record && record.state !== 'open' && record.state !== 'reminded')) {
      throw new SuggestionAnswered('Suggestion answered.');
    }
    const entry: ActivityRecord = {
      id: entryId,
      gardenId: parts.gardenId,
      kind: 'check',
      check: 'emergence',
      observation: answer,
      plantingId: parts.plantingId,
      date,
      suggestionId,
    };
    if (note !== undefined) {
      entry.note = note;
    }
    await activity.add(entry);
    const base: SuggestionRecord = {
      id: suggestionId,
      gardenId: parts.gardenId,
      plantingId: parts.plantingId,
      check: 'emergence',
      episode: 1,
      state: 'open',
      ...(evidence ? { evidence } : {}),
    };
    await suggestion.put(
      answer === 'came-up'
        ? { ...base, state: 'settled', settledBy: entryId }
        : { ...base, state: 'closed', closedBy: 'nothing-came-up', answeredBy: entryId },
    );
  }

  /** Writes Not yet to a sowing check; the caller's transaction checked the planting. */
  private async writeAskAgain(
    suggestionId: string,
    on: LocalDate,
    evidence: EvidenceCopy | undefined,
  ): Promise<void> {
    const parts = sowingKeyParts(suggestionId);
    const record = await this.database.suggestion.get(suggestionId);
    if (!parts || (record && record.state !== 'open' && record.state !== 'reminded')) {
      throw new SuggestionAnswered('Suggestion answered.');
    }
    if (parts.check === 'harvest') {
      // A harvest entry or Nothing came up already ended the harvest check.
      const emergence = await this.database.suggestion.get(
        suggestionKey(parts.gardenId, parts.plantingId, 'emergence', 1),
      );
      const harvested = await this.database.activity
        .where('plantingId')
        .equals(parts.plantingId)
        .filter(({ kind }) => kind === 'harvest')
        .count();
      if (harvested || emergence?.state === 'closed') {
        throw new SuggestionAnswered('Suggestion answered.');
      }
    }
    await this.database.suggestion.put({
      id: suggestionId,
      gardenId: parts.gardenId,
      plantingId: parts.plantingId,
      check: parts.check,
      episode: 1,
      state: 'reminded',
      remindOn: on,
      ...(evidence ? { evidence } : {}),
    });
  }

  /**
   * Records watering for an unanswered suggestion, linked to it, and settles it with the
   * evidence copy. The entry must be dated on or after the latest Dry check. A retry with the
   * same entry ID writes nothing.
   */
  async recordWatering(
    gardenId: HortinisUuid,
    suggestionId: string,
    watering: Activity,
    evidence: EvidenceCopy,
  ): Promise<void> {
    const { garden, space, planting, task, activity, suggestion } = this.database;
    await this.database.transaction(
      'rw',
      [garden, space, planting, task, activity, suggestion],
      async () => {
        if (await activity.get(watering.id)) {
          return;
        }
        await requireEnabledGarden(this.database, gardenId);
        const record = await this.gardenSuggestion(gardenId, suggestionId);
        await this.gardenPlanting(gardenId, record.plantingId, true);
        const episode = await episodeOf(this.database, record);
        if (!unanswered(episode)) {
          throw new SuggestionAnswered('Suggestion answered.');
        }
        if (watering.date < (episode.observedOn ?? watering.date)) {
          throw new WateringBeforeObservation('Watering before observation.');
        }
        const entry = toActivityRecord({
          ...watering,
          gardenId,
          target: { kind: 'planting', plantingId: record.plantingId },
          suggestionId,
        });
        await activity.add(entry);
        const settled: SuggestionRecord = {
          ...withoutResponse(record),
          state: 'settled',
          settledBy: entry.id,
          evidence,
        };
        if (record.remindOn) {
          // Kept so that deleting the watering brings the reminder back.
          settled.remindOn = record.remindOn;
        }
        await suggestion.put(settled);
      },
    );
  }

  /**
   * Accepts an unanswered suggestion as a task on its planting, due today, with the evidence
   * copy. A retry with the same task ID writes nothing; another task fails.
   */
  async accept(
    gardenId: HortinisUuid,
    suggestionId: string,
    taskId: HortinisUuid,
    title: string,
    today: LocalDate,
    evidence: EvidenceCopy,
  ): Promise<void> {
    const { garden, planting, task, activity, suggestion } = this.database;
    await this.database.transaction(
      'rw',
      [garden, planting, task, activity, suggestion],
      async () => {
        await requireEnabledGarden(this.database, gardenId);
        const record = await this.gardenSuggestion(gardenId, suggestionId);
        if (record.state === 'accepted' && record.taskId === taskId) {
          return;
        }
        await this.gardenPlanting(gardenId, record.plantingId, true);
        if (!unanswered(await episodeOf(this.database, record))) {
          throw new SuggestionAnswered('Suggestion answered.');
        }
        await task.add({
          id: taskId,
          gardenId,
          title,
          due: today,
          plantingId: record.plantingId,
          suggestionId,
        });
        await suggestion.put({ ...withoutResponse(record), state: 'accepted', taskId, evidence });
      },
    );
  }

  /** Undoes `accept`: deletes the open task and opens the suggestion again. */
  async undoAccept(gardenId: HortinisUuid, suggestionId: string, taskId: HortinisUuid) {
    const { garden, task, suggestion } = this.database;
    await this.database.transaction('rw', garden, task, suggestion, async () => {
      await requireEnabledGarden(this.database, gardenId);
      const record = await this.gardenSuggestion(gardenId, suggestionId);
      if (record.state === 'open') {
        return;
      }
      const accepted = await task.get(taskId);
      if (record.state !== 'accepted' || record.taskId !== taskId || accepted?.completedOn) {
        throw new SuggestionAnswered('Suggestion answered.');
      }
      await task.delete(taskId);
      await suggestion.put({ ...withoutResponse(record), state: 'open' });
    });
  }

  /** Hides an unanswered suggestion until `on`; also changes the date of a reminder. */
  async remind(gardenId: HortinisUuid, suggestionId: string, on: LocalDate): Promise<void> {
    await this.answer(gardenId, suggestionId, (record) => ({
      ...withoutResponse(record),
      state: 'reminded',
      remindOn: on,
    }));
  }

  /** Brings a reminder back at once. An open suggestion stays as it is. */
  async showNow(gardenId: HortinisUuid, suggestionId: string): Promise<void> {
    await this.answer(gardenId, suggestionId, (record) => ({
      ...withoutResponse(record),
      state: 'open',
    }));
  }

  /**
   * Stops this check's suggestions for the planting until restored, saving the evidence
   * copy, and closes the suggestion. A retry writes nothing.
   */
  async dismiss(
    gardenId: HortinisUuid,
    suggestionId: string,
    today: LocalDate,
    evidence: EvidenceCopy,
  ): Promise<void> {
    const { garden, planting, task, activity, suggestion, dismissal } = this.database;
    const tables = [garden, planting, task, activity, suggestion, dismissal];
    await this.database.transaction('rw', tables, async () => {
      await requireEnabledGarden(this.database, gardenId);
      const record = await this.gardenSuggestion(gardenId, suggestionId);
      if (record.closedBy === 'dismissal') {
        return;
      }
      await this.gardenPlanting(gardenId, record.plantingId);
      if (!unanswered(await episodeOf(this.database, record))) {
        throw new SuggestionAnswered('Suggestion answered.');
      }
      await dismissal.put({
        id: dismissalKey(record.plantingId, record.check),
        gardenId,
        plantingId: record.plantingId,
        check: record.check,
        dismissedOn: today,
        evidence,
      });
      await suggestion.put({ ...withoutResponse(record), state: 'closed', closedBy: 'dismissal' });
    });
  }

  /** Undoes `dismiss`: lifts the dismissal and opens that suggestion again. */
  async undoDismiss(gardenId: HortinisUuid, suggestionId: string): Promise<void> {
    const { garden, suggestion, dismissal } = this.database;
    await this.database.transaction('rw', garden, suggestion, dismissal, async () => {
      await requireEnabledGarden(this.database, gardenId);
      const record = await this.gardenSuggestion(gardenId, suggestionId);
      if (record.state === 'open') {
        return;
      }
      if (record.closedBy !== 'dismissal') {
        throw new SuggestionAnswered('Suggestion answered.');
      }
      await dismissal.delete(dismissalKey(record.plantingId, record.check));
      await suggestion.put({ ...withoutResponse(record), state: 'open' });
    });
  }

  /** Allows the check's suggestions again; an earlier Dry check reopens nothing. */
  async restore(gardenId: HortinisUuid, plantingId: HortinisUuid, check: CheckKind) {
    const { garden, dismissal } = this.database;
    await this.database.transaction('rw', garden, dismissal, async () => {
      await requireEnabledGarden(this.database, gardenId);
      const record = await dismissal.get(dismissalKey(plantingId, check));
      if (record && record.gardenId !== gardenId) {
        throw new PlantingUnavailable('Planting unavailable.');
      }
      if (record) {
        await dismissal.delete(record.id);
      }
    });
  }

  /**
   * A garden's open and reminded watering suggestions and its dismissals, targets named, and
   * its plantings with their sowing check answers.
   */
  async listGarden(gardenId: HortinisUuid): Promise<GardenSuggestionRecords> {
    const names = await targetNames(this.database, gardenId);
    const [records, dismissals, checks, sowing] = await Promise.all([
      this.database.suggestion
        .where('gardenId')
        .equals(gardenId)
        .filter(
          ({ check, state }) => check === 'watering' && (state === 'open' || state === 'reminded'),
        )
        .toArray(),
      this.database.dismissal.where('gardenId').equals(gardenId).toArray(),
      this.database.activity
        .where('gardenId')
        .equals(gardenId)
        .filter(({ kind, observation }) => kind === 'check' && observation === 'dry')
        .toArray(),
      sowingPlantings(this.database, gardenId, undefined, names),
    ]);
    // A cleared planting's suggestions and dismissals leave Tasks and the walk.
    const plantings = new Map(
      names.plantings.filter(({ clearedOn }) => !clearedOn).map((record) => [record.id, record]),
    );
    const suggestions = records.flatMap((record) => {
      const planting = plantings.get(record.plantingId);
      const dates = checks
        .filter(({ suggestionId }) => suggestionId === record.id)
        .map(({ date }) => date);
      const result = planting && toSuggestion(record, dates, names.plantingDetails(planting));
      return result ? [result] : [];
    });
    return {
      suggestions,
      dismissals: dismissals.flatMap((record) => {
        const planting = plantings.get(record.plantingId);
        return planting ? [toDismissal(record, names.plantingDetails(planting))] : [];
      }),
      sowing,
    };
  }

  /**
   * One watering suggestion of the garden in any state, or `undefined` once it is gone. A
   * sowing check is read with `sowingPlanting`.
   */
  async get(gardenId: HortinisUuid, suggestionId: string): Promise<WateringSuggestion | undefined> {
    const record = await this.database.suggestion.get(suggestionId);
    if (record?.gardenId !== gardenId || record.check !== 'watering') {
      return undefined;
    }
    const [checks, names] = await Promise.all([
      dryChecks(this.database, record.id),
      targetNames(this.database, gardenId),
    ]);
    const planting = names.plantings.find(({ id }) => id === record.plantingId);
    return (
      planting &&
      toSuggestion(
        record,
        checks.map(({ date }) => date),
        names.plantingDetails(planting),
      )
    );
  }

  /** The suggestion a task of the garden was made from, with its evidence copy. */
  async forTask(
    gardenId: HortinisUuid,
    taskId: HortinisUuid,
  ): Promise<WateringSuggestion | undefined> {
    const record = await this.database.task.get(taskId);
    return record?.gardenId === gardenId && record.suggestionId
      ? this.get(gardenId, record.suggestionId)
      : undefined;
  }

  /** Writes a reminder change to an unanswered suggestion in one transaction. */
  private async answer(
    gardenId: HortinisUuid,
    suggestionId: string,
    change: (record: SuggestionRecord) => SuggestionRecord,
  ): Promise<void> {
    const { garden, planting, task, activity, suggestion } = this.database;
    await this.database.transaction(
      'rw',
      [garden, planting, task, activity, suggestion],
      async () => {
        await requireEnabledGarden(this.database, gardenId);
        const record = await this.gardenSuggestion(gardenId, suggestionId);
        await this.gardenPlanting(gardenId, record.plantingId);
        const waiting =
          record.check === 'watering'
            ? unanswered(await episodeOf(this.database, record))
            : record.state === 'open' || record.state === 'reminded';
        if (!waiting) {
          throw new SuggestionAnswered('Suggestion answered.');
        }
        await suggestion.put(change(record));
      },
    );
  }

  private async lastWateredOn(planting: PlantingRecord): Promise<LocalDate | undefined> {
    const dates = (await wateringsOf(this.database, planting)).map(({ date }) => date as LocalDate);
    return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : undefined;
  }

  private async gardenSuggestion(
    gardenId: HortinisUuid,
    suggestionId: string,
  ): Promise<SuggestionRecord> {
    const record = await this.database.suggestion.get(suggestionId);
    if (record?.gardenId !== gardenId) {
      throw new SuggestionUnavailable('Suggestion unavailable.');
    }
    return record;
  }

  /** A planting of the garden. New work refuses a cleared one; Undo still reaches it. */
  private async gardenPlanting(
    gardenId: HortinisUuid,
    plantingId: HortinisUuid,
    refuseCleared = false,
  ): Promise<PlantingRecord> {
    const record = await this.database.planting.get(plantingId);
    if (record?.gardenId !== gardenId || (refuseCleared && record.clearedOn)) {
      throw new PlantingUnavailable('Planting unavailable.');
    }
    return record;
  }
}

/**
 * Maps a stored episode. Its dates come from its Dry checks, or from the evidence copy once
 * they are deleted; an episode with neither has nothing to show.
 */
function toSuggestion(
  record: SuggestionRecord,
  dates: string[],
  target: WateringSuggestion['target'],
): WateringSuggestion | undefined {
  const sorted = [...dates].sort();
  const first = sorted[0] ?? record.evidence?.observation.date;
  const latest = sorted.at(-1) ?? record.evidence?.observation.date;
  if (!first || !latest) {
    return undefined;
  }
  const suggestion: WateringSuggestion = {
    id: record.id,
    gardenId: record.gardenId,
    plantingId: record.plantingId,
    check: 'watering',
    episode: record.episode,
    observedOn: latest as LocalDate,
    firstObservedOn: first as LocalDate,
    dryChecks: sorted.length,
    state: toState(record),
    target,
  };
  if (record.evidence) {
    suggestion.evidence = record.evidence;
  }
  return suggestion;
}

function toDismissal(record: DismissalRecord, target: Dismissal['target']): Dismissal {
  return {
    gardenId: record.gardenId,
    plantingId: record.plantingId,
    check: record.check,
    dismissedOn: record.dismissedOn as LocalDate,
    target,
    evidence: record.evidence,
  };
}
