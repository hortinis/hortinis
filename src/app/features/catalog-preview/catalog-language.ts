import type { Language } from '../../localization/app-language';

export function catalogText(value: unknown, language: Language): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => catalogText(item, language));
  }
  if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value);
    const pair = value as Record<string, unknown>;
    if (fields.length === 2 && typeof pair['en'] === 'string' && typeof pair['fr'] === 'string') {
      return pair[language];
    }
    return Object.fromEntries(
      fields.map(([key, field]: [string, unknown]) => [key, catalogText(field, language)]),
    );
  }
  return value;
}
