import { DOCUMENT, inject, Service, signal } from '@angular/core';
import { english, type MessageKey } from './messages.en';
import { french } from './messages.fr';

export type Language = 'en' | 'fr';

const preferenceKey = 'hortinis.language';
const messages = { en: english, fr: french };

function isSupported(value: unknown): value is Language {
  return value === 'en' || value === 'fr';
}

@Service()
export class AppLanguage {
  private readonly document = inject(DOCUMENT);
  private readonly selected = signal(this.initialLanguage());

  readonly language = this.selected.asReadonly();

  constructor() {
    this.document.documentElement.lang = this.language();
  }

  select(language: string): void {
    if (!isSupported(language)) {
      return;
    }
    this.selected.set(language);
    this.document.documentElement.lang = language;
    try {
      this.document.defaultView?.localStorage.setItem(preferenceKey, language);
    } catch {
      // The selected language remains available for the current session.
    }
  }

  text(key: MessageKey, parameters: Readonly<Record<string, unknown>> = {}): string {
    return messages[this.language()][key].replace(/\{(\w+)\}/g, (placeholder, key: string) =>
      Object.hasOwn(parameters, key) ? String(parameters[key] ?? '') : placeholder,
    );
  }

  number(value: number): string {
    return new Intl.NumberFormat(this.language()).format(value);
  }

  plural(value: number, singular: MessageKey, plural: MessageKey): MessageKey {
    return new Intl.PluralRules(this.language()).select(value) === 'one' ? singular : plural;
  }

  private initialLanguage(): Language {
    const browser = this.document.defaultView;
    try {
      const saved = browser?.localStorage.getItem(preferenceKey);
      if (isSupported(saved)) {
        return saved;
      }
    } catch {
      // Browser language is available when local storage is restricted.
    }
    return (
      browser?.navigator.languages
        .map((tag) => tag.toLowerCase().split('-')[0])
        .find(isSupported) ?? 'en'
    );
  }
}
