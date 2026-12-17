import { type AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { type CropProject, type ProjectView, type ProjectWindow } from '../crop-project';
import { plantingText } from '../planting/planting-form/planting-model';

/** The status a project's chip shows, its icon and text. */
export interface ProjectChip {
  kind: 'waiting' | 'ready' | 'overdue' | 'open' | 'coming-up' | 'done';
  icon: string;
  text: string;
}

/** "Tomato · Sun Gold". */
export function projectName(project: CropProject, language: AppLanguage): string {
  return plantingText(project, language.language());
}

/** A list of names in the app language: "Spinach and Radish". */
export function listText(names: readonly string[], language: AppLanguage): string {
  return new Intl.ListFormat(language.language(), { style: 'long', type: 'conjunction' }).format(
    names,
  );
}

/** "10–31 May" or "20 April – 5 May", with the year when it is not this year. */
export function windowText(
  window: ProjectWindow | undefined,
  language: AppLanguage,
  today: LocalDate,
): string {
  if (!window) {
    return language.text('noDate');
  }
  const { start, end } = window;
  const year = today.slice(0, 4) !== start.slice(0, 4) || today.slice(0, 4) !== end.slice(0, 4);
  const locale = dateLocale(language.language());
  const endText = dayText(end, locale, today, year);
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return start === end ? endText : `${Number(start.slice(8))}–${endText}`;
  }
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${dayText(start, locale, today, year && !sameYear)} – ${endText}`;
}

/** "Wed 20 May", with the year when it is not this year. */
export function shortDay(day: LocalDate, language: AppLanguage, today: LocalDate): string {
  return new Intl.DateTimeFormat(dateLocale(language.language()), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC',
  })
    .format(new Date(`${day}T00:00:00Z`))
    .replace(/,/g, '');
}

/** "Sow · 10–31 May", "Plant · no date", or "Planted 25 April – 10 May" once done. */
export function projectLine(view: ProjectView, language: AppLanguage, today: LocalDate): string {
  const { project } = view;
  if (project.recorded) {
    return language.text('plannedWindowLine', {
      window: windowText(project.window, language, today),
    });
  }
  const sow = project.start === 'sown';
  if (!project.window) {
    return language.text(sow ? 'sowNoDate' : 'plantNoDate');
  }
  return language.text(sow ? 'sowWindow' : 'plantWindow', {
    window: windowText(project.window, language, today),
  });
}

/** The status chip: done, waiting, ready, then the window's state. No date shows none. */
export function projectChip(
  view: ProjectView,
  language: AppLanguage,
  today: LocalDate,
): ProjectChip | undefined {
  const { project, status } = view;
  const day = (date: LocalDate) => shortDay(date, language, today);
  if (project.recorded) {
    return {
      kind: 'done',
      icon: 'check',
      text: language.text(project.start === 'sown' ? 'sownOn' : 'plantedOn', {
        date: day(project.recorded.on),
      }),
    };
  }
  if (status.wait.kind === 'waiting') {
    return {
      kind: 'waiting',
      icon: 'wait',
      text: language.text('waitingFor', {
        list: listText(
          status.wait.plantings.map((p) => plantingText(p, language.language())),
          language,
        ),
      }),
    };
  }
  if (status.wait.kind === 'ready') {
    return { kind: 'ready', icon: 'check', text: language.text('projectReady') };
  }
  const window = project.window;
  if (!window) {
    return undefined;
  }
  switch (status.timing) {
    case 'overdue':
      return {
        kind: 'overdue',
        icon: 'error',
        text: language.text('windowEndedOn', { date: day(window.end) }),
      };
    case 'open':
      return {
        kind: 'open',
        icon: 'calendar',
        text: language.text('openUntil', { date: day(window.end) }),
      };
    default:
      return {
        kind: 'coming-up',
        icon: 'calendar',
        text: language.text('startsOn', { date: day(window.start) }),
      };
  }
}

/** "Record sowing" or "Record planting". */
export function recordKey(project: CropProject): MessageKey {
  return project.start === 'sown' ? 'recordSowing' : 'recordPlanting';
}

/** The icon of Sow or Plant. */
export function startIcon(project: CropProject): string {
  return project.start === 'sown' ? 'hortinis:sown' : 'hortinis:plant';
}

/** A marker's look on the plan: dashed while waiting, a red ring when overdue. */
export function markerState(view: ProjectView): 'planned' | 'waiting' | 'overdue' {
  if (view.status.wait.kind === 'waiting') {
    return 'waiting';
  }
  return view.status.timing === 'overdue' ? 'overdue' : 'planned';
}

/** "Cucumber · Marketmore, Plant · 1–20 May, Open until Wed 20 May". */
export function projectLabel(view: ProjectView, language: AppLanguage, today: LocalDate): string {
  const chip = projectChip(view, language, today);
  return [projectName(view.project, language), projectLine(view, language, today), chip?.text]
    .filter(Boolean)
    .join(', ');
}
