# ADR-0023: Offline localization

- Status: Accepted
- Date: 2026-11-19

## Context

Hortinis supports English and French on a single origin with a local garden database
and an imported catalog. A gardener needs to be able to choose either language
offline, including on their first use of that language.

## Decision

- Bundle typed English source messages and French translations into one Angular
  build. Choose the saved preference, the first supported browser language, or
  English, in that order. Persist the explicit preference under
  `hortinis.language` in local storage. The preference is independent of the
  IndexedDB setup marker and garden data.
- Apply the language immediately to templates, the document language, plural
  selection, number formatting and catalog sorting. Keep the routes and PWA
  installation scope shared across languages.
- Keep the imported catalog as a single validated snapshot. Resolve localized
  names and bilingual fields for display, keeping canonical identifiers,
  denominations, source material and stored records intact. Prefer a name in the
  selected language, then use an English name or a recorded identity label.
- Validate catalog imports against the pinned bilingual consumer schema
  fingerprints. Keep previously imported snapshots available in IndexedDB.
- Keep app message resources within the application shell cache. Garden and
  catalog data use IndexedDB through the existing persistence components.

## Alternatives considered

Angular's compile-time localization produces one application variant per locale.
Deploying both would add locale-specific entry points and offline caching work.
Angular's runtime `$localize` translation API needs a reload to update messages
that have already rendered. Bundled reactive messages support switching in place.

## Verification

Cover browser-language detection, a saved choice, bilingual imports,
catalog name fallback, and switching in both directions while offline. Verify the
curator-approved artifact when available using the
[catalog preview guide](../../development/catalog-preview.md#verification).
