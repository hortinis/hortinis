# ADR-0024: Angular application conventions

- Status: Accepted
- Date: 2026-11-28

## Context

Garden walk adds spaces, plantings, tasks, activity history and recommendations. A write made
in one view, such as logging watering from a dialog, has to appear in Tasks, Activity history
and the space view without each writer knowing every reader. Milestones need controlled dates
and must keep business rules testable without Angular. Angular 22 runs without Zone.js and
uses OnPush change detection by default, and the existing code already uses signals,
`resource()`, Signal Forms and `@Service()`. This record fixes those choices before the slice
grows.

## Decision

### Reactivity

- The application is zoneless. Do not add `zone.js`, `NgZone`, `fakeAsync` or manual
  `ApplicationRef.tick()` calls.
- Components use the default OnPush change detection. Lint rejects
  `ChangeDetectionStrategy.Eager`.
- Signals hold state: `signal`, `computed` and `linkedSignal`. Services expose read-only
  signals. RxJS appears only where an API requires it, such as Material dialogs or router
  events, and is converted at once with `firstValueFrom` or `toSignal`. Subjects are not used
  as stores.
- `effect()` only synchronizes with something outside Angular, such as the document language.
  One exception: an effect may navigate the router to correct a URL that live data has made
  stale, as the Garden walk does when another tab adds a space or deletes the garden it shows.
  Reacting to live-list changes needs an effect, and the alternatives only hide one.
  Derived values use `computed` or `linkedSignal`.

### Reads and writes

Ask whether the data can change while the view is open because of something other than that
view.

- **Yes: live query.** Garden-owned data a view shows (gardens, spaces, plantings, tasks,
  activities, forecasts, stock, plans and the walk context) and the small catalog
  active-snapshot pointer use `liveResource` from `persistence/live-resource.ts`. It wraps
  Dexie `liveQuery` in an Angular streaming `resource()`. Dexie runs the query again after
  any committed write that overlaps the ranges it read, including writes from another tab.
  Nothing calls `reload()` after a write.
- **No: plain read.** Immutable catalog content uses `resource({ params, loader })` keyed on
  the snapshot ID, so it follows the live pointer without running again after garden writes.
  Commands, guards, resolvers, exports and rule inputs read once with `async` methods.
- Services choose the kind of read. A service method that returns a `liveResource` must be
  called in an injection context, normally a component field initializer, so the query stops
  with the component. `liveQuery` is imported nowhere else.
- Writes are `async` commands on services. Expected failures return a `CommandResult` from
  `utils/command-result.ts`. Thrown errors are bugs and reach the global error handler.
  Persistence classes own each `transaction('rw', …)`.

### Structure

- Features stay flat and use naming conventions: `*-service.ts` for queries and commands,
  `*.rule.ts` for pure rules, and components for views.
- Storage records stay inside `persistence/`. Persistence classes map records to the domain
  types declared by features, so a schema change does not reach components.
- Routed pages inject services. Child components receive data through `input()` and
  `model()` and report through `output()`; they inject only `AppLanguage` and Angular or
  Material services.
- Service classes call concrete persistence classes. No repository interfaces are added while
  there is one storage backend.

### Components and templates

- Use `input()`, `input.required()`, `model()`, `output()`, `viewChild()`, `contentChildren()`
  and the `host` metadata property instead of the matching decorators.
- Template members are `protected`. Injected fields and signals are `readonly`.
- Templates use built-in control flow (`@if`, `@for` with `track`, `@switch`), `@let` and
  `@defer` for heavy views that are rarely used.
- Animations use CSS with `animate.enter` and `animate.leave`, not `@angular/animations`.

### Forms

Forms use Signal Forms from `@angular/forms/signals`. `FormsModule` and `ReactiveFormsModule`
are not used. Validators that encode business rules call `*.rule.ts` functions.

### Routing and UI state

- The URL identifies the selected garden, space or record. Route parameters reach components
  as inputs through component input binding when routes need them.
- Guards and resolvers are functions. Every feature route is lazy.
- State that must survive a restart, such as the last space for each garden, lives in
  IndexedDB. Local storage only keeps device preferences such as the language.

### Time and units

- `CLOCK` from `utils/clock.ts` is the only source of the current time. Services read it and
  pass the values to rules. Rules never call `new Date()` for the current time.
- Calendar days are `LocalDate` strings (`YYYY-MM-DD`) handled by `utils/local-date.rule.ts`.
  No date library is added. Reconsider `Temporal` once every supported browser ships it.
- Quantities are stored with their unit, in metric units and degrees Celsius. Display goes
  through `Intl` with the selected language.

### Dependencies and limits

- A new runtime dependency needs its own decision record. That excludes state libraries such as
  NgRx, date libraries, other UI kits and drawing libraries. Bed drawing uses SVG and Pointer
  Events, with the CDK where it helps.
- Keep the production budgets in `angular.json`. The application is client rendered only.

### Strictness and checks

- TypeScript enables `noUncheckedIndexedAccess` in addition to `strict`.
- ESLint uses type information and enforces `no-floating-promises`, `no-misused-promises`,
  `consistent-type-imports`, `no-console`, the angular-eslint signal, `inject()`, service and
  control-flow rules, and the import restrictions above.

### Tests

- Unit tests run zoneless with Vitest. Wait with `fixture.whenStable()` and use
  `vi.useFakeTimers()` when timers matter. Provide `fixedClock()` for dates.
- Pure rules use table-driven tests without `TestBed`.
- Views that read live data are tested against a fake-IndexedDB `HortinisDatabase`, writing
  through services and checking that the view follows.

## Alternatives considered

Reloading `resource()` after each write couples writers to every view that shows the same
data and leaves other tabs stale. A signal store library such as NgRx SignalStore would add a
dependency and a second state model on top of IndexedDB, which is already the source of truth.
Explicit domain, application and UI folders inside each feature would add structure the
current size does not need; naming conventions and the persistence boundary are enough for
now. Making every read live would make large catalog reads run again after unrelated garden
writes.

## Verification

`pnpm lint`, `pnpm architecture:check` and `pnpm typecheck` enforce the static rules.
`live-resource.spec.ts` covers updates, parameter changes, idle parameters, errors and
stopping with the injector. The Garden page tests show a list following writes made through
the service.
