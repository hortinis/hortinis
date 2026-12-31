# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

Hortinis is an offline-first garden-management PWA (Angular, strict TypeScript, Dexie/IndexedDB,
English and French). It helps a gardener plan and manage garden plants. There is no backend:
all data lives on the device. Plant knowledge comes from the sibling repository
`../hortinis-plants`, which holds catalog data, evidence and curation. Its schemas and release
builder live in `../hortinis-plants-tooling`. Hortinis only consumes immutable catalog release
artifacts that an operator imports through the UI
([ADR-0014](docs/architecture/decisions/0014-plant-catalog-distribution.md)).

## Keep it simple

Hortinis is a personal app for now. Keep all code simple: write the most direct solution that
meets the need, and don't add abstractions, layers, options or generality for hypothetical
future use. Add structure only when real duplication or a concrete requirement calls for it.

## Prerequisites

- Node.js 26 (26.12.1 or later) and pnpm 11.26.0, pinned in `.nvmrc` and `package.json`. pnpm
  refuses another Node.js version.
- `HORTINIS_CATALOG_SCHEMA_BUNDLE` must point to the pinned bilingual `schemas.json`, set in the
  ignored `.env.local`. A local copy normally lives at `.catalog/schemas.json`. Without it,
  `start`, `build`, `test`, `typecheck` and `ng` fail. Every one of these scripts first runs
  `pnpm catalog:validators`. That step checks the bundle's pinned SHA-256 in
  `scripts/catalog-schema-bundle.mjs` and compiles the Ajv standalone validators into
  `src/app/features/catalog-preview/catalog-validators.mjs`. The output is generated and
  git-ignored, so never edit it by hand.

## Commands

```shell
pnpm install --frozen-lockfile
pnpm start                      # dev server at http://localhost:4200
pnpm test                       # Vitest via the Angular unit-test builder (jsdom, fake-indexeddb)
pnpm ng test --watch=false --include src/app/persistence/hortinis-database.spec.ts   # single spec
pnpm test:e2e                   # Playwright: builds production, serves via e2e/production-server.mjs
pnpm exec playwright test e2e/catalog-preview.spec.ts   # single e2e file (still rebuilds)
HORTINIS_E2E_PORT=4300 pnpm test:e2e   # when another worktree runs its browser tests on 4200
pnpm lint / pnpm lint:fix
pnpm architecture:check         # boundary lint rules plus import-cycle detection over src/app
pnpm test:architecture          # node:test suite for the architecture checker itself
pnpm typecheck                  # app, spec and e2e tsconfigs
pnpm fix                        # lint:fix then prettier --write
pnpm check                      # static checks and unit tests, for use while working
pnpm validate                   # full gate (scripts/validate.sh); run before declaring work done
```

Install Chromium once for e2e with `pnpm exec playwright install chromium`. A production build
writes to `dist/web/browser`.

## Architecture

**Layers, enforced by `scripts/eslint-plugin-architecture.cjs` and `eslint.config.js`:**

- Components (`*.ts` with templates) must not import from `persistence/`
  (`architecture/no-component-persistence-import`). Components call feature services, and
  services call persistence classes.
- Pure business rules go in `*.rule.ts` files. These files may not import Angular, Dexie,
  RxJS, persistence, providers or Node modules, and may not use browser globals (`window`,
  `indexedDB`, `fetch`, ...). Put framework-independent rule evaluation and date, geometry and
  quantity math there.
- Import cycles inside `src/app` fail `architecture:check`. Fixtures for each rule are in
  `scripts/architecture-fixtures/`.
- Component and directive selectors use the `hortinis` prefix.

**Angular conventions ([ADR-0024](docs/architecture/decisions/0024-angular-application-conventions.md)):**

- Zoneless with default OnPush. State lives in signals. RxJS only at framework edges,
  converted at once. `effect()` only for syncing with things outside Angular.
- Garden-owned data shown in a view is read with `liveResource` (`persistence/live-resource.ts`,
  the only place that imports Dexie `liveQuery`). Never `reload()` after a write. Immutable
  catalog content uses `resource()` keyed on the snapshot ID. Commands, guards and exports use
  plain async reads.
- Commands are async service methods. Expected failures return `CommandResult`
  (`utils/command-result.ts`); thrown errors are bugs.
- Storage records stay inside `persistence/`; persistence maps them to feature domain types.
  Child components use `input()`/`model()`/`output()` only and do not inject feature services.
  An exception: a child may expose a public method that only moves focus, such as
  `focusFirstInvalid()`, for its parent to call. `SeasonCrop.pending()` is the only other one:
  the season page reads the row the open form holds, to save it before the crop leaves the screen.
- Signal Forms only. No `@angular/animations`, `FormsModule`, `ReactiveFormsModule` or subjects
  as stores. No `console`. No new runtime dependency without an ADR.
- The current time comes from `CLOCK` (`utils/clock.ts`). Calendar days are `LocalDate`
  strings from `utils/local-date.rule.ts`. Tests use `fixedClock()`.
- `noUncheckedIndexedAccess` is on, and ESLint uses type information (`no-floating-promises`).

**Persistence (`src/app/persistence/`):** a single Dexie database, `HortinisDatabase`, whose
name is injected via `HORTINIS_DATABASE_NAME`. Until the first release the app is in
development and local data is not migrated: the schema is a single `this.version(1)` that is
edited in place, with no upgrade code and no tolerance for older rows. A schema change may
break existing installs, whose owner then deletes the local database. Update
`hortinis-database.spec.ts` with the table list. Each domain has its own persistence class
that owns its tables and explicit `transaction('rw', ...)` boundaries:

- `features/garden-persistence.ts`: `garden`, with its optional size in metres and its optional
  last spring frost: a day and month, or none, with its origin. It refuses a size that would leave
  a placed space outside. It also clears the garden's `walkPreference` and,
  when it names that garden, the `current-garden` `appPreference` when a garden is removed.
- `features/space-persistence.ts`: `space`, with its optional sun and its optional place on the
  plan: a rectangle inside the garden that overlaps no other space.
- `features/walk-preference-persistence.ts`: `walkPreference` and `appPreference`.
- `features/planting-persistence.ts`: `planting`. A planting belongs to a garden and one of its
  spaces and names its crop and optional variety from the catalog (subject ID and release) or
  as the gardener's own name. It has an optional amount: seeds when sown, plants when planted. A cleared planting has a cleared day: it leaves the walk, Log
  work, checks, suggestions and the forecast, and keeps its history.
- `features/task-persistence.ts`: `task`. A task targets nothing, a whole space or a planting.
  A seedlings task also has a last day (`until`).
  Mark done and its Undo write the task and its "Done" `activity` row in one transaction.
- `features/activity-persistence.ts`: `activity` and the Activity history. History adds each
  planting's Sown or Planted entry, which is read from the planting itself, not stored.
  Deleting a "Done" entry reopens its task in the same transaction.
- `features/suggestion-persistence.ts`: `suggestion` and `dismissal`. A suggestion is one
  episode of a planting's check, keyed by garden, planting, check and episode, so a second
  accept or a second tab never adds a second task. Its writes share one transaction with the
  `activity` and `task` rows they link: a check, a watering, an accepted task, Mark done and
  their Undo.
- `features/forecast-persistence.ts`: `forecast` and `precaution`. One current forecast per
  garden; a new one replaces it. A precaution is keyed by garden, planting, warning and
  forecast date, is written in one transaction with its task and keeps the task's saved copy.
  Deleting the task, moving it to another planting or removing the planting frees the key.
- `features/crop-project-persistence.ts`: `cropProject`. A crop project plans a crop in a space
  with an optional window, point and frozen list of plantings to wait for. Rescheduling keeps
  the earlier windows. Recording adds the planting and marks the project done in one
  transaction, once. Removing that planting reopens the project. It plans an optional amount, or
  a goal in m² or kg with a saved copy of the evidence it was estimated from, never both.
  `repeat` numbers its sowing, and `remainderOf` names the recorded project whose rest it plans.
- `features/season-draft-persistence.ts`: `seasonDraft`, one per garden. Without rows it reads as no
  draft, but an empty one with a last run stays stored, so that the run can be undone once its rows
  are back. Each write reads and writes the draft in one transaction, by row ID, so two tabs keep
  each other's rows. Creating turns the ready rows into crop projects, one per sowing, and takes
  them out of the draft in one transaction, once, with a task for each row of own seedlings. Undo
  reverses that unless a project is recorded or gone, and keeps a task marked done. A row marks the
  values Hortinis filled in (`filled`) and why others stay empty (`left`), as catalog IDs. The
  only catalog text it keeps is crop and variety names: of an earlier crop in the space, of the crop
  planned after a green manure, and of the crop the reasons were worked out for (`reasonsFor`). A run
  is written only to the rows it was worked out from. Only the draft's last run can be undone, value
  by value, keeping what was edited since.
- `catalog/catalog-persistence.ts`: `catalogRecords`, `catalogState` and `catalogImages`.

Writes that span tables, such as removing a planting with its history and tasks, stay in one
transaction. IDs are UUIDv7 (`utils/uuid-v7.ts`).

**App flow:** every route in `app.routes.ts` is a lazy child of `Layout`: `walk` (the start
page; `''` and unknown paths redirect to it), `tasks`, `history`, `plan`, `gardens` and
`catalog-preview`. Walk URLs name the garden and space shown (`/walk/:gardenId/:spaceId`,
`/walk/:gardenId` for a garden without spaces, `/walk` with no garden). `walkGuard` in
`features/walk/walk-navigation.ts` stores a valid requested garden and space as the current
garden and its last space, and redirects anything else to the remembered or first one. Tasks
(`/tasks/:gardenId`), Activity history (`/history/:gardenId`) and the Plan page
(`/plan/:gardenId`) name their garden the same way; `gardenPageGuard` in `features/garden/garden-page-guard.ts` stores it as the current
garden or redirects to the current one, and switching garden there reloads the page for that
garden. There is no first-run setup step; gardens are created from the walk, the garden switcher
or the Gardens page. The walk's space card lists the space's due tasks and plantings and opens
Log work (`features/activity/log-work/`), which can add a planting as a step in the same dialog.
Log work also records a planting's checks; their suggestions appear in Log work, under
Suggestions on Tasks and on the walk. The forecast line (`features/forecast/`), above the
space card on the walk and above Suggestions on Tasks, opens the forecast view, or the form
when the garden has no forecast. The Plan page (`features/plan/`), in the drawer and the
sidebar, sets the garden size, its last spring frost and the sun of its spaces, places spaces and
plans crop projects. It opens the season draft
(`/plan/:gardenId/season`, `features/season/`), which hides the bottom bar and the sidebar. A project shows on Tasks
in its group and, from the start of its window, under Planned here in the walk's space card,
where Record adds its planting. A planting's menu on the walk clears it; Activity history's
Cleared entry changes or undoes that. `Layout` builds both shells from the `destinations` list
in `utils/routing.ts`. Below 760 CSS px (`Device.wide` in `utils/device.ts`) it shows a bottom
bar with Menu, Garden walk and Tasks and a left drawer; from 760 px a permanent sidebar. After each route change focus moves to the page's
`h1`.

**Catalog preview (`features/catalog-preview/`):** this is the most complex area. The user
selects a release file set locally. The importer verifies SHA-256 digests against the manifest,
validates every JSONL record with the compiled Ajv validators, checks references and limits,
then stages and activates a snapshot. Previous snapshots can be restored, and image packs are
stored as blobs in `catalogImages`. `catalog-language.ts` projects localized display text.
The optional yield/spacing review artifact is snapshot metadata only. The current releases
are internal previews and are not cleared for commercial use. By the owner's decision,
development features may still read and use the current catalog without waiting for that
clearance. Keep the source, review state and release of each catalog-derived value traceable,
so the app can switch to a production-eligible release later. The contract and limits are in
[docs/development/catalog-preview.md](docs/development/catalog-preview.md). A synthetic catalog
for tests is in `test/catalog-preview-fixture.ts`. Real releases are produced under
`../hortinis-plants/local-output/`.

**Suggestions (`features/suggestion/`):** the evidence contract is
[ADR-0025](docs/architecture/decisions/0025-recommendation-evidence.md). Hortinis owns each
check's logic: a Dry "Soil near the roots" check suggests watering, and a sown planting gets an
emergence check, then a harvest check. It evaluates only the gardener's observation, the
catalog's germination time and its time to harvest (`sowing-checks.rule.ts`). Everything else
in catalog guidance is shown as written, with its scope (variety, crop or broader crop), source,
review status and release (`catalog-evidence.rule.ts`), and Hortinis adds no advice of its own.
Before a response, the explanation is read live from the active snapshot. A task, watering or
dismissal saves a copy of the evidence, so its "Why this task" survives a language switch, a
catalog replacement or a rollback.

The forecast (`features/forecast/`, the forecast section of ADR-0025) works the same way. A
forecast's low at or below 0 °C gives a frost alert and its high at or above 32 °C a heat alert
(`forecast.rule.ts`). Frost lists each planting as frost-sensitive or hardy from the catalog's
`frost_sensitivity` on its variety, crop and broader crop, or as not known; heat lists every
planting. Add task creates one precaution task per planting, warning and forecast date, with a
saved copy of the forecast and evidence. A forecast before today has expired and offers no
alerts. Hortinis's example forecast is never saved and cannot add tasks.

The crop project form and screen show the catalog's sowing and planting windows as written,
with their region, scope, source, review status and release (`catalog-windows.rule.ts`, the
catalog cultivation windows section of ADR-0025). Hortinis never evaluates or filters them and
suggests no time to sow there; "Use these dates" only fills a window's next dates into a form. Plan
geometry (sizes, rectangles, overlap, free spots, points) is in
`plan-geometry.rule.ts`, and project status, waiting and Tasks groups in `crop-project.rule.ts`.

The season draft (`features/season/`, the season estimates section of ADR-0025) takes one entry per
crop, a number of seeds or plants, an area or a harvest, and estimates the others as ranges from the
catalog's yields and spacings (`season-estimate.rule.ts`, `season-evidence.rule.ts`). Without a
chosen spacing it uses the catalog's default for Sow or Plant, marked as such and never stored as the gardener's choice. An
area or harvest never gives a number of seeds. A yield from soilless growing, or several at one
level, is not used, and every missing figure says why. `season-saving.ts` saves each change at once
and in order. `season-follow-up.ts` holds the created message and its Undo on the Plan page.

Automatic planning (`features/season/`, the automatic planning section of ADR-0025) fills in what is
empty in the draft when the gardener asks: space, Sow or Plant, dates and amount. A run changes only
empty values and those Hortinis filled in itself, except that it takes away the repeat of a green
manure, which is sown once. `planning-evidence.rule.ts` projects the catalog
records into `PlanningFacts`, `planning-dates.rule.ts` and `planning-space.rule.ts` hold the date and
space rules, and `season-planning.rule.ts` plans the rows from them: the same input always gives the
same result. `SeasonService.fill` reads the garden once, plans and applies; `season-fill.ts` holds the
summary and Undo. `season-why.rule.ts` and `season-why-text.ts` explain each value, live from the
active snapshot. `crop-picker.ts` adds several crops at once, green manures apart.

`features/plan/frost-lookup.ts` is the only code that calls a provider, Open-Meteo, and only when the
gardener asks ([ADR-0027](docs/architecture/decisions/0027-last-spring-frost-lookup.md)). Never log or
store the town, its position or the temperatures. Browser tests answer it with `context.route`, since
`page.route` misses what the service worker requests.

The growing guide (`features/guide/`, the growing guide section of ADR-0025) is a read-only dialog
that shows what the catalog says about a crop and variety: a description, then Care, Watering,
Feeding, Harvest and storage, Spacing, Site and Variety traits, with variety, crop and broader crop kept
apart. `guide.rule.ts` projects the facts, `guide-labels.ts` labels the catalog's codes and
`celsius.rule.ts` turns °F into °C. It evaluates and stores nothing. `GuideDialogs` opens it from a
planting's menu on the walk, from the `hortinis-guide-link` row of the crop fields (off by default,
so Log work has none) and from a crop project. The phone's Back closes only the guide
(`close-watcher.ts`). The crop picker shows the same descriptions (`crop-description.rule.ts`).

**Localization:** messages are bundled TypeScript dictionaries (`localization/messages.en.ts`,
`messages.fr.ts`) and switching happens at runtime offline
([ADR-0023](docs/architecture/decisions/0023-offline-localization.md)). Add every user-facing
string to both files.

**Offline shell:** `ngsw-config.json` caches the app shell. Icons that must work on first
offline use need to be in its prefetch list. Keep shell caching and IndexedDB data separate.

## Direction of work

The next product slice is "Garden walk". It covers spaces, plantings, tasks, activity history
and evidence-backed recommendations, and is delivered milestone by milestone in
[docs/development/garden-walk.md](docs/development/garden-walk.md). The design reference and
offline maquette are in `docs/design/garden-walk/`. The maquette is a rough draft to challenge,
not a specification. Each feature's owner-approved design replaces it: mobile first, with a
desktop version that may be completely different. Scope features with `/feature-session`. The full site maquette is in
`work/Hortinis-Garden-and-Planning.zip`. Git does not track it, but keep it. Milestones 1
(spaces, the walk screen and the navigation shell), 2 (plantings, Log work, Tasks and
Activity history), 3 (checks that lead to suggested work, with catalog evidence), 4 (a
manual forecast that leads to precaution tasks), 5 (the garden plan, crop projects and
cleared plantings), 6 (crop descriptions and the growing guide), 7 (the season draft, estimates
and amounts) and 8 (automatic planning, the sun of spaces and the last spring frost) are in place;
`e2e/garden-work.spec.ts` holds the milestone 2 acceptance
test, `e2e/garden-checks.spec.ts` the milestone 3 one, `e2e/garden-forecast.spec.ts` the
milestone 4 one, `e2e/garden-plan.spec.ts` the milestone 5 one, `e2e/garden-guide.spec.ts`
the milestone 6 one, `e2e/garden-season.spec.ts` the milestone 7 one and
`e2e/garden-planning.spec.ts` the milestone 8 one. Start each later milestone only when the
owner asks for it.
