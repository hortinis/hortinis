import {
  checkClearedDay,
  checkWindow,
  groupProjects,
  isAmount,
  plannedHere,
  projectStatus,
  projectTiming,
  projectWait,
  remainingAmount,
  withWindow,
} from './crop-project.rule';
import { type CropProject, type ProjectView } from '../crop-project';
import { type Planting } from '../planting';
import { type LocalDate } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';

const day = (value: string) => value as LocalDate;
const id = (value: string) => value as HortinisUuid;

const project = (fields: Partial<CropProject> = {}): CropProject => ({
  id: id('project'),
  gardenId: id('garden'),
  spaceId: id('bed'),
  crop: { source: 'own', name: 'French bean' },
  start: 'sown',
  earlierWindows: [],
  ...fields,
});

const planting = (name: string, cleared?: string): Planting => ({
  id: id(name),
  gardenId: id('garden'),
  spaceId: id('bed'),
  crop: { source: 'own', name },
  start: 'sown',
  date: day('2026-03-02'),
  ...(cleared ? { cleared: day(cleared) } : {}),
});

const window = { start: day('2026-05-10'), end: day('2026-05-31') };

describe('checkWindow', () => {
  it.each([
    ['undated', undefined, undefined, undefined],
    ['a single day', '2026-05-10', '2026-05-10', undefined],
    ['a window', '2026-05-10', '2026-05-31', undefined],
    ['a reversed window', '2026-05-31', '2026-05-10', 'window-reversed'],
    ['a start only', '2026-05-10', undefined, 'end-missing'],
    ['an end only', undefined, '2026-05-10', 'start-missing'],
  ])('checks %s', (_, start, end, problem) => {
    expect(checkWindow(start as LocalDate, end as LocalDate)).toBe(problem);
  });
});

describe('withWindow', () => {
  const today = day('2026-05-12');

  it('keeps every earlier window in order with the day it moved', () => {
    const first = withWindow(project({ window }), { ...window, start: day('2026-05-20') }, today);
    const second = withWindow(
      { ...first, earlierWindows: first.earlierWindows },
      undefined,
      day('2026-05-13'),
    );

    expect(first).toEqual({
      window: { start: '2026-05-20', end: '2026-05-31' },
      earlierWindows: [{ ...window, movedOn: today }],
    });
    expect(second).toEqual({
      earlierWindows: [
        { ...window, movedOn: today },
        { start: '2026-05-20', end: '2026-05-31', movedOn: '2026-05-13' },
      ],
    });
  });

  it('adds nothing for an unchanged window or a first window', () => {
    expect(withWindow(project({ window }), { ...window }, today)).toEqual({
      window,
      earlierWindows: [],
    });
    expect(withWindow(project(), window, today)).toEqual({ window, earlierWindows: [] });
  });
});

describe('projectTiming', () => {
  it.each([
    ['the day before the window', '2026-05-09', 'coming-up'],
    ['the window start', '2026-05-10', 'open'],
    ['the window end', '2026-05-31', 'open'],
    ['the day after the window', '2026-06-01', 'overdue'],
  ])('is right on %s', (_, today, timing) => {
    expect(projectTiming(project({ window }), day(today))).toBe(timing);
  });

  it('is undated without a window and done once recorded, even when overdue', () => {
    expect(projectTiming(project(), day('2026-05-12'))).toBe('no-date');
    const recorded = { on: day('2026-05-12'), plantingId: id('bean') };
    expect(projectTiming(project({ window, recorded }), day('2026-07-01'))).toBe('done');
  });
});

describe('projectWait', () => {
  const waiting = project({ waitFor: [id('spinach'), id('radish')] });

  it('waits for the plantings not cleared, in the order frozen', () => {
    const plantings = [planting('radish'), planting('spinach')];
    expect(projectWait(waiting, plantings)).toEqual({
      kind: 'waiting',
      plantings: [planting('spinach'), planting('radish')],
    });
    expect(projectWait(waiting, [planting('spinach', '2026-05-11'), planting('radish')])).toEqual({
      kind: 'waiting',
      plantings: [planting('radish')],
    });
  });

  it('is ready once every planting is cleared or removed', () => {
    expect(projectWait(waiting, [planting('spinach', '2026-05-11')])).toEqual({ kind: 'ready' });
  });

  it('ignores a planting added after the wait was turned on', () => {
    expect(projectWait(waiting, [planting('spinach', '2026-05-11'), planting('later')])).toEqual({
      kind: 'ready',
    });
  });

  it('has no wait without a list or once recorded', () => {
    expect(projectWait(project(), [planting('spinach')])).toEqual({ kind: 'none' });
    const recorded = { on: day('2026-05-12'), plantingId: id('bean') };
    expect(projectWait({ ...waiting, recorded }, [planting('spinach')])).toEqual({
      kind: 'none',
    });
  });
});

describe('groupProjects and plannedHere', () => {
  const today = day('2026-05-12');
  const view = (fields: Partial<CropProject>): ProjectView => {
    const shown = project(fields);
    return { project: shown, spaceName: 'Bed', status: projectStatus(shown, [], today) };
  };
  const overdueLate = view({
    id: id('1'),
    window: { start: day('2026-04-01'), end: day('2026-05-05') },
  });
  const overdueEarly = view({
    id: id('2'),
    window: { start: day('2026-04-20'), end: day('2026-05-01') },
  });
  const open = view({ id: id('3'), window, spaceId: id('north') });
  const comingUp = view({
    id: id('4'),
    window: { start: day('2026-09-01'), end: day('2026-09-30') },
  });
  const undated = view({ id: id('5') });
  const doneOld = view({ id: id('6'), recorded: { on: day('2026-04-28'), plantingId: id('a') } });
  const doneNew = view({ id: id('7'), recorded: { on: day('2026-05-01'), plantingId: id('b') } });

  it('maps the statuses to the Tasks groups', () => {
    expect(
      groupProjects([doneOld, undated, comingUp, open, overdueLate, overdueEarly, doneNew], today),
    ).toEqual({
      groups: {
        overdue: [overdueEarly, overdueLate],
        today: [open],
        comingUp: [comingUp],
        noDate: [undated],
      },
      done: [doneNew, doneOld],
    });
  });

  it('lists a space’s projects not done whose window has started', () => {
    const all = [overdueLate, open, comingUp, undated, doneOld];
    expect(plannedHere(all, 'bed')).toEqual([overdueLate]);
    expect(plannedHere(all, 'north')).toEqual([open]);
  });
});

describe('checkClearedDay', () => {
  it.each([
    ['the planting day', '2026-03-02', undefined],
    ['today', '2026-05-12', undefined],
    ['the day before the planting', '2026-03-01', 'before-start'],
    ['tomorrow', '2026-05-13', 'in-future'],
  ])('checks %s', (_, cleared, problem) => {
    expect(checkClearedDay(day('2026-03-02'), day(cleared), day('2026-05-12'))).toBe(problem);
  });
});

describe('isAmount', () => {
  it.each([
    [1, true],
    [100_000, true],
    [0, false],
    [100_001, false],
    [2.5, false],
    [Number.NaN, false],
  ])('checks %s', (value, valid) => {
    expect(isAmount(value)).toBe(valid);
  });
});

describe('remainingAmount', () => {
  const planned = project({ amount: 60 });
  const recorded = (fields: Partial<Planting> = {}) => ({
    ...planting('Lettuce'),
    amount: 40,
    ...fields,
  });

  it.each<[string, CropProject, Planting | undefined, number | undefined]>([
    ['fewer', planned, recorded(), 20],
    ['as many', planned, recorded({ amount: 60 }), undefined],
    ['more', planned, recorded({ amount: 70 }), undefined],
    ['no recorded amount', planned, planting('Lettuce'), undefined],
    ['no planned amount', project(), recorded(), undefined],
    ['a goal', project({ goal: { kind: 'harvest', kilograms: 5 } }), recorded(), undefined],
    ['plants against seeds', planned, recorded({ start: 'planted' }), undefined],
    ['nothing recorded', planned, undefined, undefined],
  ])('offers the rest after %s', (_, of, planting, remaining) => {
    expect(remainingAmount(of, planting, [of])).toBe(remaining);
  });

  it('offers nothing once another project plans the rest', () => {
    const rest = project({ id: id('rest'), remainderOf: planned.id });
    expect(remainingAmount(planned, recorded(), [planned, rest])).toBeUndefined();
  });
});
