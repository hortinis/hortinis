import { TestBed } from '@angular/core/testing';
import { AppLanguage } from '../../localization/app-language';
import { versionText } from './app-version';

describe('versionText', () => {
  const text = (language: string, build?: string) => {
    const appLanguage = TestBed.inject(AppLanguage);
    appLanguage.select(language);
    return versionText(appLanguage, build);
  };

  afterEach(() => TestBed.inject(AppLanguage).select('en'));

  it('formats the date and hash of the build for the language', () => {
    expect(text('en', '2026-12-31 f56a79c')).toBe('Version 31 Dec 2026 · f56a79c');
    expect(text('fr', '2026-12-31 f56a79c')).toBe('Version du 31 déc. 2026 · f56a79c');
  });

  it('names a development build', () => {
    expect(text('en')).toBe('Development version');
    expect(text('fr')).toBe('Version de développement');
  });
});
