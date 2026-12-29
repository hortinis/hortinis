import { type LocalDate, toLocalDate } from '../../utils/local-date.rule';
import { groupTasks } from './task-groups.rule';

interface TestTask {
  id: string;
  due?: LocalDate;
}

const task = (id: string, due?: string): TestTask =>
  due === undefined ? { id } : { id, due: due as LocalDate };
const ids = (tasks: TestTask[]) => tasks.map(({ id }) => id);

describe('task groups', () => {
  const tasks = [
    task('07', '2026-06-17'),
    task('01'),
    task('05', '2026-06-16'),
    task('02', '2026-06-15'),
    task('03', '2026-06-01'),
    task('04', '2026-06-16'),
    task('06', '2026-07-01'),
    task('00'),
    task('08', '2026-06-15'),
  ];

  it('groups open tasks into overdue, today, coming up and no date', () => {
    const groups = groupTasks(tasks, '2026-06-16' as LocalDate);

    expect(ids(groups.overdue)).toEqual(['03', '02', '08']);
    expect(ids(groups.today)).toEqual(['04', '05']);
    expect(ids(groups.comingUp)).toEqual(['07', '06']);
    expect(ids(groups.noDate)).toEqual(['00', '01']);
  });

  it.each([
    ['at 23:59', new Date(2026, 5, 16, 23, 59), ['02', '03', '08'], ['04', '05'], ['07', '06']],
    ['at 00:00', new Date(2026, 5, 17, 0, 0), ['02', '03', '04', '05', '08'], ['07'], ['06']],
  ])('moves today to overdue across local midnight (%s)', (_, now, overdue, today, comingUp) => {
    const groups = groupTasks(tasks, toLocalDate(now));

    expect(ids(groups.overdue).sort()).toEqual(overdue);
    expect(ids(groups.today)).toEqual(today);
    expect(ids(groups.comingUp)).toEqual(comingUp);
  });

  it('keeps a task due yesterday overdue and a task due tomorrow coming up', () => {
    const groups = groupTasks(
      [task('a', '2026-06-15'), task('b', '2026-06-17')],
      '2026-06-16' as LocalDate,
    );

    expect(ids(groups.overdue)).toEqual(['a']);
    expect(groups.today).toEqual([]);
    expect(ids(groups.comingUp)).toEqual(['b']);
  });

  it('keeps a task with a last day due today until that day has passed', () => {
    const seedlings = {
      id: 'a',
      due: '2027-03-01' as LocalDate,
      until: '2027-04-15' as LocalDate,
    };
    const groupOn = (today: string) =>
      Object.entries(groupTasks([seedlings], today as LocalDate))
        .filter(([, tasks]) => tasks.length)
        .map(([group]) => group);

    expect(groupOn('2027-02-28')).toEqual(['comingUp']);
    expect(groupOn('2027-03-01')).toEqual(['today']);
    expect(groupOn('2027-04-15')).toEqual(['today']);
    expect(groupOn('2027-04-16')).toEqual(['overdue']);
  });

  it('returns empty groups for no tasks and leaves the input order alone', () => {
    expect(groupTasks([], '2026-06-16' as LocalDate)).toEqual({
      overdue: [],
      today: [],
      comingUp: [],
      noDate: [],
    });
    const input = [task('b'), task('a')];
    groupTasks(input, '2026-06-16' as LocalDate);
    expect(ids(input)).toEqual(['b', 'a']);
  });
});
