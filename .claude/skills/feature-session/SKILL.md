---
name: feature-session
description: Scope a Hortinis feature before implementation. Reads the request and its pointers, challenges which functions to build, presents them in user terms, gets a mobile and desktop design when needed, then writes implementation briefs and sets up subsession worktrees. Never implements.
argument-hint: <feature request, with pointers to milestones, briefs or designs>
disable-model-invocation: true
---

# Feature session

You scope one feature for the owner. You do not implement it. The session ends with
approved briefs and ready worktrees that implementation sessions will pick up.

Request: $ARGUMENTS

## Session name

Name this session `Feature Mx`, where x is the milestone being scoped (for example
`Feature M4`). Use a session-title tool when one is available; otherwise ask the owner to
run `/rename Feature Mx` first.

Talk to the owner in plain, user-facing language: what a gardener can do, see and decide.
Give technical detail (files, types, tables, services) only when the owner asks for it.

## 1. Read

- The request and every pointer in it: briefs, milestone sections, designs, files, links.
- `CLAUDE.md`, `AGENTS.md`, `docs/architecture/decisions/0024-angular-application-conventions.md`.
- The matching milestone and "Data and evidence decisions" in `docs/development/garden-walk.md`.
- `docs/design/garden-walk/README.md` and its screenshots. The maquette is a rough idea of
  the flow and interface, not a specification: question it like any other proposal.
- Earlier approved designs in `work/designs/` and earlier briefs in `work/briefs/`.
- The current code the feature touches, so you know what already exists and can be reused.

## 2. Challenge

Work out the functions: things the gardener can do. For each one, check:

- **Milestone fit.** Does it belong to this milestone? Does it depend on something not
  built yet? Is it early?
- **Real need.** Does a workflow in this slice actually use it? Write no code before a real
  consumer needs it. Cut generality, options and "while we're here" extras.
- **The maquette.** Does its flow, navigation, label or screen really work for a gardener?
  When it doesn't, propose something better and say why.
- **Mobile first.** How does the function work on a phone, one-handed, at 320 px and in
  French? Then what changes on desktop (760 px and up), which may be completely different.
- **Gaps.** Empty, disabled and error states, offline use, English and French, catalog
  evidence with its source and review status.
- **Size.** Should it be split into subsessions that can run in parallel with separate
  file ownership?

## 3. Present, then stop

Reply with:

- **Will build:** each function in one or two sentences, saying what the gardener can do on
  a phone and, when it differs, on desktop.
- **Deferred or cut:** each with its reason.
- **Departures from the maquette:** each with its reason.
- **Questions for the owner:** only decisions that are genuinely theirs.
- **Design view:** needed or not, which kind, and why (see step 4).
- **Proposed split:** the subsessions, what each delivers and in which order, if any.

Then stop and wait. Do not design, write briefs or create worktrees until the owner
approves the scope. Iterate on the scope as often as the owner asks.

## 4. Design

Small changes, such as a button or a label, need no design. Recommend one for everything
else and wait for the owner's yes, unless they have already asked for it.

Choose the kind from the feature: an HTML mockup when it has screens, a user-flow diagram
when it is a multi-step workflow, or both.

Delegate the design to the `hortinis-designer` subagent and keep the same one for the
whole session:

- **First request:** start it with the Agent tool (`subagent_type: "hortinis-designer"`,
  in the foreground). Give it the approved functions, the departures from the maquette, the
  kind of design, the output folder `work/designs/<feature-slug>/`, and the relevant
  pointers. Note the agent ID it returns.
- **Later requests:** send them to that agent with `SendMessage`, so it keeps its context
  and only needs the change ("move Log work to the bottom bar").
- **Lost agent:** if the ID is gone (new session, summarized context), start a new
  designer and point it at the files already in `work/designs/<feature-slug>/`.

Every design shows a mobile version and a desktop version. Show the owner the screenshots
and relay the designer's UI and UX challenges. Apply none of them without the owner's
decision. If a challenge changes the scope, go back to step 3.

## 5. Write briefs

Once the owner approves the scope and the design (if any), write one brief per subsession
in `work/briefs/<milestone>-<n>-<slug>.md`, for example `m2-1-plantings.md`. Follow
[brief-template.md](brief-template.md).

- Give each brief its session name `Impl : Mx Py`, where x is the milestone and y the
  subsession number, matching the file name (`m2-1-plantings.md` is `Impl : M2 P1`).

- Record every owner decision from this session with today's date, including approved
  departures from the maquette.
- Spell out mobile and desktop behavior where they differ.
- Link the approved design and state that it, not the maquette, is the reference.
- Give each subsession its own list of owned files, with no overlap. Say what each one
  may assume about the others' work and the shapes it must not import yet.
- Keep the project rules in the constraints: simple code, `*.rule.ts` purity, no new
  dependency, `CLOCK`, records inside `persistence/`, both message files for user text.

Keep the brief's Process section as in the template, so each implementation session
presents its implementation plan before writing code and checks its result against the
design.

Show the briefs to the owner and adjust them until approved.

## 6. Set up subsessions

For each approved brief, from the main checkout:

1. Create the feature branch if missing: `git branch feat/<feature> <base>`, normally from
   the current branch. Ask the owner if the base is unclear.
2. `git worktree add ../hortinis-<slug> -b <prefix>/<slug> feat/<feature>`, where the prefix
   names the area and milestone, for example `gw/m2-plantings`.
3. Copy `.env.local` and `.catalog/schemas.json` into the worktree. Fix the schema bundle
   path in the copied `.env.local` if it is not relative.
4. Run `pnpm install --frozen-lockfile` in the worktree.

Make sure each brief's working directory and branch match the worktree. Report to the owner:
each worktree path, its branch, the brief to hand to its session and that session's name
(`Impl : Mx Py`), and that once the
subsessions are done and committed, `/merge-feature` integrates them.

## Never

- Implement, run code generators or edit `src/`, `e2e/` or `test/`.
- Commit, push or open pull requests.
- Commit anything in `work/`; designs and briefs stay untracked.
- Treat the maquette as a specification.
