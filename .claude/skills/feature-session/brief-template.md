# <Area> <milestone> · Subsession <n>: <short title>

Session name: `Impl : M<milestone> P<n>`

Working directory: `/home/julien/Documents/workspace/hortinis-<slug>`
(branch `<prefix>/<slug>`, based on `feat/<feature>` at `<short commit>`). Dependencies,
`.env.local` and `.catalog/schemas.json` are already in place.

## Read first

`CLAUDE.md`, `AGENTS.md`, and only the sections of other documents this subsession needs,
named precisely. The owner has authorized <milestone or feature>.

## Design

<Link to `work/designs/<feature-slug>/` and the screens or flows this subsession
implements. The approved design is the reference, not the maquette. Omit this section when
there is no design.>

## Owner decisions (<YYYY-MM-DD>)

- <Each decision from the scoping session, including approved departures from the maquette.>

## Task

<What to deliver, as a numbered list. Name domain types, files, functions and commands
where the scope settled them. Where mobile and desktop differ, describe each.>

## Tests

<The behaviors and edge cases to cover, and which kind of test covers each: pure-rule
table tests, persistence or service specs, component specs, Playwright.>

## Files you own (touch nothing else)

<The exact files to create, edit or delete. Name the files other subsessions own and what
this subsession may assume about them.>

## Constraints

Keep it simple: write the most direct code and add no extra abstractions. No new runtime
dependency, no `console`, IDs from `utils/uuid-v7.ts`, the current time only from `CLOCK`.
Storage records never leave `persistence/`. Add every user-facing string to both
`messages.en.ts` and `messages.fr.ts`. <Feature-specific constraints.>

## Process

0. **Name this session** `Impl : M<milestone> P<n>`. Use a session-title tool when one is
   available; otherwise ask the owner to run `/rename Impl : M<milestone> P<n>`.
1. **Analyse, then present an implementation plan and stop.** Read this brief, the files it
   names and the code you will touch. Reply with a short plan the owner can adjust:
   - the files to create, edit or delete, with one line each on what changes;
   - the new or changed types, functions, commands, tables and routes, with their signatures;
   - the tests you will write and the edge cases they cover;
   - the user-facing strings to add, in English and French;
   - choices the owner should confirm, and anything in the brief that looks wrong,
     contradicts the code or needs a file you do not own.

   Wait for the owner's approval. Apply their tweaks, then implement the plan as approved.

2. **If the brief turns out to be wrong** during implementation, or the work needs a file you
   do not own, stop and ask. Do not widen the scope or work around it silently.
3. Implement, using `pnpm check` while working, then run `pnpm validate` in this worktree until it
   passes. When a test you did not touch fails, see Known random failures in
   `docs/development/README.md`.
4. **Check the design** when this subsession changes the interface: run the production
   build, capture the affected screens with Playwright at 360 px, at 320 px in French and at
   1366 × 900, and compare them with the approved design. Fix what differs unless the
   difference is deliberate. <Omit this step when the subsession has no interface change.>
5. **Do not commit or push.** Report:
   - **Changed files**, one line each.
   - **Tests:** what was added and the `pnpm validate` result.
   - **Design:** the screenshots and each remaining difference from the approved design, with
     its reason.
   - **Departures from the approved plan,** with their reason.
   - **Open questions.**
