import { type AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import {
  type CropProject,
  type ProjectGoal,
  type ProjectView,
  type ProjectWindow,
} from '../crop-project';
import { type PlantingStart } from '../planting';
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

/** "60 seeds" when sown, "60 plants" when planted. */
export function countText(start: PlantingStart, amount: number, language: AppLanguage): string {
  const key =
    start === 'sown'
      ? language.plural(amount, 'seedCountOne', 'seedCountOther')
      : language.plural(amount, 'plantCountOne', 'plantCountOther');
  return language.text(key, { count: language.number(amount) });
}

/** "10 kg" or "2 m²". */
export function goalText(goal: ProjectGoal, language: AppLanguage): string {
  return goal.kind === 'harvest'
    ? `${language.number(goal.kilograms)}\u00a0kg`
    : `${language.number(goal.squareMetres)}\u00a0m²`;
}

/** What the project plans: "60 plants", "10 kg" or "2 m²"; `undefined` without an amount. */
export function plannedText(project: CropProject, language: AppLanguage): string | undefined {
  if (project.amount !== undefined) {
    return countText(project.start, project.amount, language);
  }
  return project.goal && goalText(project.goal, language);
}

/** "40 of 60 plants planted" when fewer than planned were recorded. */
export function someOfText(
  { project, recordedAmount }: ProjectView,
  language: AppLanguage,
): string | undefined {
  const planned = project.amount;
  if (planned === undefined || recordedAmount === undefined || recordedAmount >= planned) {
    return undefined;
  }
  const key =
    project.start === 'sown'
      ? language.plural(recordedAmount, 'someSeedsSownOne', 'someSeedsSownOther')
      : language.plural(recordedAmount, 'somePlantsPlantedOne', 'somePlantsPlantedOther');
  return language.text(key, {
    count: language.number(recordedAmount),
    planned: language.number(planned),
  });
}

/** "Sowing 2 of 4" for a repeated sowing or planting. */
export function repeatText(project: CropProject, language: AppLanguage): string | undefined {
  return (
    project.repeat &&
    language.text(project.start === 'sown' ? 'sowingOf' : 'plantingOf', {
      index: language.number(project.repeat.index),
      count: language.number(project.repeat.count),
    })
  );
}

/** "80 plants planted", or "Planned: 60 plants" when no amount was recorded. */
function doneAmount(
  { project, recordedAmount }: ProjectView,
  language: AppLanguage,
): string | undefined {
  if (recordedAmount === undefined) {
    const amount = plannedText(project, language);
    return amount && language.text('plannedAmountIs', { amount });
  }
  const key =
    project.start === 'sown'
      ? language.plural(recordedAmount, 'seedsSownCountOne', 'seedsSownCountOther')
      : language.plural(recordedAmount, 'plantsPlantedCountOne', 'plantsPlantedCountOther');
  return language.text(key, { count: language.number(recordedAmount) });
}

/**
 * What a row adds about the amount and the repeat: "60 seeds · Sowing 2 of 4", "10 kg wanted"
 * or, once recorded, "40 of 60 plants planted", "80 plants planted" or "Planned: 60 plants";
 * `''` with neither.
 */
export function projectAmount(view: ProjectView, language: AppLanguage): string {
  const { project } = view;
  const amount = project.recorded
    ? (someOfText(view, language) ?? doneAmount(view, language))
    : project.goal?.kind === 'harvest'
      ? language.text('harvestWanted', { amount: goalText(project.goal, language) })
      : plannedText(project, language);
  return [amount, repeatText(project, language)].filter(Boolean).join(' · ');
}

/** "The second project, 20 plants of Lettuce, stays on the plan." */
export function secondProjectText(project: CropProject, language: AppLanguage): string {
  const crop = projectName(project, language);
  return project.amount === undefined
    ? language.text('secondProjectStays', { crop })
    : language.text('secondProjectAmountStays', {
        crop,
        amount: countText(project.start, project.amount, language),
      });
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
