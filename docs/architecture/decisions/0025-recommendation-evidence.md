# ADR-0025: Recommendation evidence contract

- Status: Accepted
- Date: 2026-12-08

## Context

Garden walk milestone 3 turns a gardener's check into suggested work, starting with a soil check
that can lead to watering, then emergence and harvest checks for sown and planted crops. The
internal plant catalog cannot drive these suggestions on its own. None of its cultivation rules
can be evaluated against a soil observation. Watering advice is the `watering_guidance` plant
fact: steps with a role, localized guidance, an optional stage, a free-text observation trigger,
conditions, amounts, a source setting and qualifications. Most facts are on plant concepts and
a few on cultivars, and some crops have none. Localized text is either an English and French
pair or a plain string recorded in one language. Each fact names its evidence references, the
source behind them, its content review and its cultivation context.

The catalog is also replaced and rolled back independently of garden data
([ADR-0014](0014-plant-catalog-distribution.md)), and the current releases are internal previews
not yet cleared for commercial use. A suggestion's explanation must stay readable and traceable
after such changes, so that a cleared release can replace it later.

## Decision

### What Hortinis evaluates

- Hortinis owns each check's logic and decides when a check applies. The catalog only supplies
  the evidence shown with it.
- The app evaluates only the gardener's observation and, from Garden walk milestone 3
  subsession 3 on, germination time (`germination_profile` duration) and time to harvest. The
  watering check evaluates the "Soil near the roots" observation alone: Dry opens a suggestion,
  Moist and no check do not.
- Everything else in catalog guidance is shown as written and never evaluated: stage, observation
  trigger, conditions, amounts and their timing, intervals, applicability, source setting,
  cultivation context and qualifications. Guidance is never filtered by setting, and spaces get
  no type.
- Hortinis adds no advice of its own. With no catalog, a crop named by the gardener or no
  guidance, the explanation says so and the suggestion rests on the observation alone.
- The yield and spacing review artifact is not used.

### Evidence items

- **Subject chain.** For a planting, Hortinis reads the active snapshot's watering guidance on
  its catalog variety (scope `variety`), on its catalog crop (scope `crop`) and on the crop above
  a growing type through `parentPlantConceptId` (scope `broader-crop`). The explanation keeps
  these three apart from the gardener's dated observation. A crop the gardener named has no
  catalog evidence; a subject missing from the active snapshot has no guidance.
- **Eligible facts.** Active `watering_guidance` facts whose content review is not rejected or
  superseded.
- **Contents.** Each item carries its fact and subject IDs, the subject's names, each step's
  text as recorded (a language pair or one string), the stage, setting, context and
  qualifications, its source, its review status and the catalog release.
- **Source label.** The link text is the host of the URL in the source's name without `www.`
  (for example `biaugerme.com`), linked to that URL. A source with a real name keeps it and
  links its homepage when it has one. Guidance is not filtered by site.

### Responses and saved evidence

- Before a response, the explanation is read live from the active snapshot. When the gardener
  responds with a task, a watering or a dismissal, the response keeps a copy of the evidence
  with the observation, every text in both languages or as recorded, and the release. The task's
  "Why this task" stays readable after a language switch, a catalog replacement or a rollback.
- Suggestion episodes are stored in the garden-owned `suggestion` table with a deterministic key
  made of the garden, planting, check and episode number. Every write checks the episode's state
  in one IndexedDB transaction, so a second accept, a retry or a second tab never creates a
  second task.
- A dismissal is stored per planting and check, with its evidence copy, until the gardener
  restores it.
- An episode is open, reminded, accepted, settled or closed. A watering of the planting or its
  whole space dated on or after the latest Dry check settles an unanswered episode. An accepted
  episode waits for its task: only Mark done on that task settles it, and a plain watering does
  not. While the task is open, a new Dry check counts in that episode instead of opening another.
- The check itself is an `activity` entry of the planting, so history, delete and Undo work as
  for other entries. Dry entries, the watering that settles a suggestion and the task made from
  one name the suggestion.

## Alternatives considered

Evaluating the catalog's cultivation rules would need rule types and site data the catalog does
not hold for watering, and would add advice the owner has not reviewed. Filtering guidance by
setting or site would hide evidence the gardener can judge better than Hortinis can. Working out
episodes from history on every read would avoid storing them, but a dismissal and its restore
must apply from the moment they happen, which a stored episode expresses directly. Keeping only
catalog IDs with a response would leave tasks unexplained after a catalog replacement.

## Consequences

- A cleared release can replace the internal preview without changing the contract: every item
  names its release, source and review status, and saved copies keep the text they showed.
- Emergence and harvest checks reuse the same evidence scopes, saved copies and deduplication
  key, and add the evaluated germination and harvest durations.
- Evidence copies grow with the guidance they hold; they are small next to the catalog itself.

## Verification

Table-driven tests cover the evidence projection (`catalog-evidence.rule.spec.ts`) and episode
rules (`suggestions.rule.spec.ts`). Persistence and service specs run against fake IndexedDB
with a fixed clock and the synthetic catalog fixture's `gardenChecks` records, including two
database connections accepting the same suggestion and a snapshot replacement and rollback after
a response.
