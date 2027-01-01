import { type AppLanguage } from '../../localization/app-language';
import { dateLocale } from '../../utils/day-text.rule';

/** "2026-12-31 f56a79c", set by `pnpm build`; empty in development builds and tests. */
declare const HORTINIS_BUILD: string;

/** "Version 31 Dec 2026 · f56a79c": the day and short hash of the last commit of the build. */
export function versionText(language: AppLanguage, build = HORTINIS_BUILD): string {
  const [day, code] = build.split(' ');
  if (!day || !code) {
    return language.text('developmentVersion');
  }
  const date = new Intl.DateTimeFormat(dateLocale(language.language()), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(day));
  return language.text('versionLine', { date, code });
}
