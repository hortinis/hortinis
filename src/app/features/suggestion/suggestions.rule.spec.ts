import {
  active,
  afterDry,
  closesOnMoist,
  type Episode,
  groupSuggestions,
  reminderDue,
  settles,
} from './suggestions.rule';
import { type Dismissal, type Suggestion, type SuggestionState } from '../suggestion';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

const day = (date: string) => date as LocalDate;
const taskId = 'task' as HortinisUuid;
const open: Episode = { state: { kind: 'open' }, observedOn: day('2026-06-16') };
const reminded: Episode = {
  state: { kind: 'reminded', on: day('2026-06-20') },
  observedOn: day('2026-06-16'),
};
const accepted: Episode = {
  state: { kind: 'accepted', taskId },
  observedOn: day('2026-06-16'),
  taskOpen: true,
};
const settled: Episode = {
  state: { kind: 'settled', activityId: 'watering' as HortinisUuid },
  observedOn: day('2026-06-16'),
};
const closed: Episode = { state: { kind: 'closed' }, observedOn: day('2026-06-16') };
const noDryLeft: Episode = { state: { kind: 'open' } };

describe('suggestion rules', () => {
  describe('afterDry', () => {
    const allowed = { dismissed: false };
    it.each<[string, Episode | undefined, Parameters<typeof afterDry>[2], string]>([
      ['opens the first episode', undefined, allowed, 'open'],
      ['joins an open episode', open, allowed, 'join'],
      ['joins a reminded episode', reminded, allowed, 'join'],
      ['joins an accepted episode whose task is open', accepted, allowed, 'join'],
      [
        'opens a new episode once the accepted task is done',
        { ...accepted, taskOpen: false },
        allowed,
        'open',
      ],
      ['opens a new episode after settlement', settled, allowed, 'open'],
      ['opens a new episode after closing', closed, allowed, 'open'],
      ['opens a new episode when no Dry check is left', noDryLeft, allowed, 'open'],
      ['opens none while dismissed', settled, { dismissed: true }, 'none'],
      ['opens none for a first check while dismissed', undefined, { dismissed: true }, 'none'],
      [
        'opens none after watering on the same day',
        undefined,
        { dismissed: false, lastWateredOn: day('2026-06-16') },
        'none',
      ],
      [
        'opens none before a later Moist check',
        undefined,
        { dismissed: false, lastMoistOn: day('2026-06-18') },
        'none',
      ],
      [
        'opens none after a Moist check the same day',
        settled,
        { dismissed: false, lastMoistOn: day('2026-06-16') },
        'none',
      ],
      [
        'opens one after a Moist check the day before',
        settled,
        { dismissed: false, lastMoistOn: day('2026-06-15') },
        'open',
      ],
      [
        'joins an open episode despite a later Moist check',
        open,
        { dismissed: false, lastMoistOn: day('2026-06-18') },
        'join',
      ],
      [
        'opens one after watering the day before',
        undefined,
        { dismissed: false, lastWateredOn: day('2026-06-15') },
        'open',
      ],
    ])('%s', (_, latest, context, outcome) => {
      expect(afterDry(latest, day('2026-06-16'), context)).toBe(outcome);
    });
  });

  describe('closesOnMoist', () => {
    it.each<[string, Episode | undefined, string, boolean]>([
      ['closes an open episode', open, '2026-06-16', true],
      ['closes a reminded episode', reminded, '2026-06-17', true],
      ['leaves an accepted task', accepted, '2026-06-17', false],
      ['leaves a settled episode', settled, '2026-06-17', false],
      ['ignores a Moist check before the latest Dry', open, '2026-06-15', false],
      ['has nothing to close without an episode', undefined, '2026-06-16', false],
    ])('%s', (_, latest, date, closes) => {
      expect(closesOnMoist(latest, day(date))).toBe(closes);
    });
  });

  describe('settles', () => {
    it.each<[string, Episode, string, boolean]>([
      ['watering on the day of the Dry check', open, '2026-06-16', true],
      ['watering after it', reminded, '2026-06-18', true],
      ['not watering before it', open, '2026-06-15', false],
      ['not an accepted episode, which waits for its task', accepted, '2026-06-16', false],
      ['not a closed episode', closed, '2026-06-16', false],
    ])('%s', (_, episode, date, result) => {
      expect(settles(episode, day(date))).toBe(result);
    });
  });

  it('treats an accepted episode as active only while its task is open', () => {
    expect(active(accepted)).toBe(true);
    expect(active({ ...accepted, taskOpen: false })).toBe(false);
    expect(active(noDryLeft)).toBe(false);
  });

  it.each<[string, SuggestionState, boolean]>([
    ['a reminder due today', { kind: 'reminded', on: day('2026-06-16') }, true],
    ['a reminder due yesterday', { kind: 'reminded', on: day('2026-06-15') }, true],
    ['not a reminder due tomorrow', { kind: 'reminded', on: day('2026-06-17') }, false],
    ['not an open suggestion', { kind: 'open' }, false],
  ])('reminderDue: %s', (_, state, due) => {
    expect(reminderDue(state, day('2026-06-16'))).toBe(due);
  });

  it('groups open suggestions with due reminders, future reminders and dismissals', () => {
    const suggestion = (id: string, observedOn: string, state: SuggestionState) =>
      ({ id, check: 'watering', observedOn: day(observedOn), state }) as Suggestion;
    const older = suggestion('older', '2026-06-14', { kind: 'open' });
    const newer = suggestion('newer', '2026-06-16', { kind: 'open' });
    const dueToday = suggestion('due', '2026-06-12', { kind: 'reminded', on: day('2026-06-16') });
    const later = suggestion('later', '2026-06-15', { kind: 'reminded', on: day('2026-06-20') });
    const sooner = suggestion('sooner', '2026-06-15', { kind: 'reminded', on: day('2026-06-17') });
    const dismissal = { plantingId: 'basil' } as unknown as Dismissal;

    expect(
      groupSuggestions([older, later, dueToday, newer, sooner], [dismissal], day('2026-06-16')),
    ).toEqual({
      open: [newer, older, dueToday],
      reminders: [sooner, later],
      dismissed: [dismissal],
    });
  });
});
