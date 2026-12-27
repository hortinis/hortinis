import { type CatalogNames, type PlantName } from '../planting';
import { type Language } from '../../localization/app-language';
import { type CropCatalogState } from './crop-catalog';

/** A name to show and the language it is in, which differs from the app's on fallback. */
export interface DisplayName {
  text: string;
  language: Language;
}

/** The name in `language`, or else in the other language. */
export function displayName(names: CatalogNames, language: Language): DisplayName | undefined {
  const other: Language = language === 'en' ? 'fr' : 'en';
  const text = names[language]?.trim();
  if (text) {
    return { text, language };
  }
  const fallback = names[other]?.trim();
  return fallback ? { text: fallback, language: other } : undefined;
}

/**
 * The text of a crop or variety. A catalog name carries its language; an own name carries
 * none, as the gardener's words are never translated.
 */
export function plantNameText(
  name: PlantName,
  language: Language,
): { text: string; language?: Language } {
  if (name.source === 'own') {
    return { text: name.name };
  }
  return displayName(name.names, language) ?? { text: name.subjectId };
}

/** Lower case without accents or ligatures, so "coeur" finds "Cœur" and "eté" finds "Été". */
export function normalizeName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae');
}

/**
 * Catalog crops or varieties whose name in either language contains `query`. Matches at the
 * start of a word come before matches inside one, then matches on the app language's name,
 * then names in alphabetical order. An empty query returns everything alphabetically.
 */
export function searchNames<T extends { names: CatalogNames }>(
  items: readonly T[],
  query: string,
  language: Language,
): T[] {
  const wanted = normalizeName(query.trim());
  const other: Language = language === 'en' ? 'fr' : 'en';
  const ranked: { item: T; rank: number; text: string }[] = [];
  for (const item of items) {
    const text = displayName(item.names, language)?.text;
    if (text === undefined) {
      continue;
    }
    const ranks = [language, other].flatMap((name, languageRank) => {
      if (!wanted) {
        return [0];
      }
      const match = matchRank(normalizeName(item.names[name] ?? ''), wanted);
      return match === undefined ? [] : [match * 2 + languageRank];
    });
    if (ranks.length > 0) {
      ranked.push({ item, rank: Math.min(...ranks), text });
    }
  }
  const collator = new Intl.Collator(language, { sensitivity: 'base' });
  return ranked
    .sort((a, b) => a.rank - b.rank || collator.compare(a.text, b.text))
    .map(({ item }) => item);
}

/** The catalog crop of that exact name, in either language, or else the gardener's own. */
export function typedCrop(
  text: string,
  catalog: CropCatalogState | undefined,
  language: Language,
): PlantName {
  const wanted = normalizeName(text);
  const crop =
    catalog?.status === 'installed' &&
    searchNames(catalog.crops, text, language).find(({ names }) =>
      [names.en, names.fr].some((known) => known && normalizeName(known) === wanted),
    );
  return crop
    ? { source: 'catalog', subjectId: crop.subjectId, release: catalog.release, names: crop.names }
    : { source: 'own', name: text };
}

/** 0 for a match at the start of a word, 1 for one inside a word, `undefined` for none. */
function matchRank(name: string, query: string): number | undefined {
  let index = name.indexOf(query);
  if (index < 0) {
    return undefined;
  }
  while (index >= 0) {
    if (index === 0 || !/[\p{L}\p{N}]/u.test(name.charAt(index - 1))) {
      return 0;
    }
    index = name.indexOf(query, index + 1);
  }
  return 1;
}
