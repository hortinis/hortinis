import { type LocalDate } from '../../utils/local-date.rule';
import {
  type Dismissal,
  type GardenSuggestions,
  type Suggestion,
  type SuggestionState,
} from '../suggestion';

/** What the rules need to know about the latest episode of a check on a planting. */
export interface Episode {
  state: SuggestionState;
  /** The latest Dry check counted in the episode; undefined when none remains. */
  observedOn?: LocalDate;
  /** Accepted only: whether its task is still open. */
  taskOpen?: boolean;
}

/** Open or reminded: the gardener has not answered with a task, a watering or a dismissal. */
export function unanswered({ state, observedOn }: Episode): boolean {
  return (state.kind === 'open' || state.kind === 'reminded') && observedOn !== undefined;
}

/**
 * An episode that a new Dry check joins instead of opening another: an unanswered one, or an
 * accepted one whose task is still open, so the gardener never gets "Water …" twice.
 */
export function active(episode: Episode): boolean {
  return unanswered(episode) || (episode.state.kind === 'accepted' && episode.taskOpen === true);
}

/**
 * What a Dry check dated `date` does: it joins the active episode, or opens a new one unless
 * the check is dismissed for the planting, or a watering of the planting or its space or a
 * Moist check of the planting is already recorded on or after that day. Either way the check
 * itself is saved.
 */
export function afterDry(
  current: Episode | undefined,
  date: LocalDate,
  context: { dismissed: boolean; lastWateredOn?: LocalDate; lastMoistOn?: LocalDate },
): 'join' | 'open' | 'none' {
  if (current && active(current)) {
    return 'join';
  }
  const answeredLater = [context.lastWateredOn, context.lastMoistOn].some(
    (later) => later !== undefined && later >= date,
  );
  return context.dismissed || answeredLater ? 'none' : 'open';
}

/** A Moist check closes an unanswered episode when dated on or after its latest Dry check. */
export function closesOnMoist(latest: Episode | undefined, date: LocalDate): boolean {
  return latest !== undefined && unanswered(latest) && date >= (latest.observedOn ?? date);
}

/**
 * A watering of the planting or its space settles an unanswered episode when dated on or
 * after its latest Dry check. An accepted episode waits for its task.
 */
export function settles(episode: Episode, wateringDate: LocalDate): boolean {
  return unanswered(episode) && wateringDate >= (episode.observedOn ?? wateringDate);
}

/** A reminder is due on its date and stays due until the gardener answers. */
export function reminderDue(state: SuggestionState, today: LocalDate): boolean {
  return state.kind === 'reminded' && state.on <= today;
}

/**
 * Groups a garden's suggestions for Tasks: open ones (with reminders due today or earlier) by
 * latest observation, then future reminders by date, then dismissed checks.
 */
export function groupSuggestions(
  suggestions: readonly Suggestion[],
  dismissals: readonly Dismissal[],
  today: LocalDate,
): GardenSuggestions {
  const open = suggestions.filter(
    ({ state }) => state.kind === 'open' || reminderDue(state, today),
  );
  const reminders = suggestions.filter(
    ({ state }) => state.kind === 'reminded' && !reminderDue(state, today),
  );
  const remindOn = ({ state }: Suggestion) => (state.kind === 'reminded' ? state.on : '');
  return {
    open: [...open].sort((a, b) => b.observedOn.localeCompare(a.observedOn)),
    reminders: [...reminders].sort((a, b) => remindOn(a).localeCompare(remindOn(b))),
    dismissed: [...dismissals],
  };
}
