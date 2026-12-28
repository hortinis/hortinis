# Repository guidance

## Scope

Keep this repository focused on the Hortinis Angular web application. The one planned
service is the small sync store of
[ADR-0026](docs/architecture/decisions/0026-device-synchronization.md), which keeps an
encrypted file and has no garden logic. Build it only when the owner starts its milestone.
Any other backend service is outside the current scope: do not add one without an explicit
request.

## Repository language

Write repository content in English, including documentation, identifiers,
comments, tests, examples, source interface text, and diagnostics. Use English
descriptive file and directory names. Maintained translations may appear in locale
resources and markup that must display language names or localized fallbacks before
the application runs. Tests may quote the localized output they verify.
Follow [ADR-0018](docs/architecture/decisions/0018-repository-language.md).

## Architecture

- Use Angular with strict TypeScript and pnpm. Node.js is frontend tooling only.
- Organize the application by feature and supporting capability.
- Keep business rules independent of frameworks and persistence.
- Components delegate workflows to services. Dedicated persistence components own
  IndexedDB access through Dexie and explicit transaction boundaries.
- Treat offline operation as the default application state.
- Keep PWA application-shell caching and local application data separate.
- Until the first release, IndexedDB schema changes edit the single schema version and may
  reset local data. From the first release on, preserve local data with versioned migrations.
- Record technology decisions and their rationale in `docs/architecture/decisions/`.

## Privacy

- Ship without telemetry, trackers, third-party analytics, or third-party runtime assets.
- Never log credentials, tokens, garden content, precise locations, or other user-provided content.
- The one exception to sending nothing out is the last spring frost lookup of
  [ADR-0027](docs/architecture/decisions/0027-last-spring-frost-lookup.md): only when the gardener asks,
  it sends a town name, then that town's rounded position, to Open-Meteo, and keeps neither.
- Never commit secrets, local data, generated credentials, or environment-specific configuration.

## Changes and validation

Keep changes focused, add appropriate tests for changed behavior, and update
relevant documentation. Run the checks in [the development guide](docs/development/README.md).
Review changes for English language consistency and resolve relative documentation links.
