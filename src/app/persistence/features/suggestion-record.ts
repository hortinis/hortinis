import { type CheckKind, type EvidenceCopy } from '../../features/suggestion';
import { type HortinisUuid } from '../../utils/uuid-v7';

/**
 * Stored shape of a suggestion episode and the gardener's response. It stays inside
 * persistence; services receive `Suggestion`. The ID is `suggestionKey(...)`, so two tabs or a
 * retry that open the same episode collide instead of writing two. Its dates come from the Dry
 * check entries that name it.
 */
export interface SuggestionRecord {
  id: string;
  gardenId: HortinisUuid;
  plantingId: HortinisUuid;
  check: CheckKind;
  episode: number;
  state: 'open' | 'reminded' | 'accepted' | 'settled' | 'closed';
  /** Reminded: local day the suggestion comes back. Kept through settling and closing. */
  remindOn?: string;
  /** Accepted, or settled by marking that task done. */
  taskId?: HortinisUuid;
  /** Settled only: the watering entry that settled it. */
  settledBy?: HortinisUuid;
  /**
   * Closed only. `task-reopened`: a task of an earlier episode opened again and covers this
   * one. Moist closing keeps `remindOn` so that deleting the Moist check can restore it.
   */
  closedBy?: 'moist' | 'dismissal' | 'entry-deleted' | 'task-deleted' | 'task-reopened';
  /** Saved with a task or a watering. The copy is stored as the domain shape it explains. */
  evidence?: EvidenceCopy;
}

/** Stored "Doesn't apply here" for a check on a planting. The ID is `dismissalKey(...)`. */
export interface DismissalRecord {
  id: string;
  gardenId: HortinisUuid;
  plantingId: HortinisUuid;
  check: CheckKind;
  /** Local day, `YYYY-MM-DD`. */
  dismissedOn: string;
  evidence: EvidenceCopy;
}

export function suggestionKey(
  gardenId: HortinisUuid,
  plantingId: HortinisUuid,
  check: CheckKind,
  episode: number,
): string {
  return `${gardenId}:${plantingId}:${check}:${episode}`;
}

export function dismissalKey(plantingId: HortinisUuid, check: CheckKind): string {
  return `${plantingId}:${check}`;
}
