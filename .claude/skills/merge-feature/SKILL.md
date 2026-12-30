---
name: merge-feature
description: Integrate finished Hortinis subsessions into their feature branch. Reviews each subsession's code and checks it against its brief, merges it, validates the result, checks it against the design and the milestone, cleans up worktrees and points the owner to the next step.
argument-hint: <feature branch or briefs to merge, e.g. feat/garden-walk-m2>
disable-model-invocation: true
---

# Merge feature

You integrate subsessions that `/feature-session` planned and implementation sessions built.
Each subsession has a brief in `work/briefs/`, a worktree next to the main checkout and a
branch based on the feature branch. Work from the main checkout.

Request: $ARGUMENTS

Once you know which subsessions you merge (step 1), name this session `Merge Mx Py`, where x
is the milestone and y the subsession number from its brief (`m4-2-….md` is `Merge M4 P2`).
When you merge several, list each number: `Merge M4 P1 P2`. Use a session-title tool when one
is available; otherwise ask the owner to run `/rename Merge Mx Py`.

Ask the owner before every commit, push, branch deletion and worktree removal. Never force
push and never rewrite history that has been pushed.

## 1. Gather

- Find the feature branch and its subsessions from the request, the briefs in
  `work/briefs/` and `git worktree list`.
- For each subsession, read its brief and collect: its branch, its worktree, commits not
  yet in the feature branch, and uncommitted changes in the worktree.
- Implementation sessions do not commit. When a worktree has uncommitted changes, show the
  owner a short summary and a proposed commit message, and commit only with their approval.
- Report to the owner which subsessions are ready, which are unfinished, and which are
  missing. Merge only the ones the owner confirms.

## 2. Review against the brief and the code

For each subsession to merge, run `/code-review high <subsession-branch>`. Never use a level
above `high` (no `xhigh`, `max` or `ultra`), and do not pass `--fix`.

Then compare the diff with the brief:

- Files touched outside its "Files you own" list.
- Tasks in the brief that are missing or only partly done.
- Tests the brief asked for that are missing.
- Owner decisions from the brief that the code does not follow.
- Project rules visibly broken: `console`, a new dependency, `new Date()` outside `CLOCK`,
  records leaving `persistence/`, a user-facing string missing from one language.

Present the code-review findings and the brief findings together, then stop. The owner decides whether to fix them first, accept them or
merge anyway. Fixes go back to the subsession's worktree; you do not make them yourself
unless the owner asks.

## 3. Merge

- Make sure the main checkout is clean and on the feature branch.
- Merge each confirmed subsession branch with `git merge --no-ff <branch>`, in the order the
  briefs give, keeping the default message `Merge branch '<branch>' into <feature>`.
- On a conflict, stop and show it. Resolve it only when the resolution is obvious from the
  briefs, and show the owner the resolution before committing the merge.

## 4. Validate

- Run `pnpm validate` on the merged feature branch, not only `pnpm check`. When it fails, check
  Known random failures in `docs/development/README.md`, report the failure, find
  which subsession caused it and propose the fix. Apply it only with the owner's approval.
- When the merged work changes the interface, run the production build and capture the
  affected screens with Playwright at 360 px, at 320 px in French and at 1366 × 900. Compare
  them with the approved design in `work/designs/<feature-slug>/` and report each difference.

## 5. Check the milestone

When the merged subsessions complete a milestone, check each "Accept when" and "Verify"
item in its section of `docs/development/garden-walk.md`, or of the plan the briefs point
to. Mark each one as covered by a test, verified by hand or screenshot, or not done. Do not
call the milestone done while an item is not done.

## 6. Clean up

With the owner's approval, for each merged subsession:

- `git worktree remove ../hortinis-<slug>` once the worktree has no uncommitted changes.
- `git branch -d <prefix>/<slug>`. Leave remote branches alone unless the owner asks.

Briefs and designs in `work/` stay; they are not tracked and record what was decided.

## 7. Point to the next step

End with a short summary: what was merged, the validation result, the design and milestone
check, and the cleanup. Then propose the single most useful next step, for example:

- fix the findings in a named subsession's worktree, then run `/merge-feature` again;
- start the remaining subsessions with their briefs;
- push the feature branch, or open a pull request to `main` when a milestone is complete;
- scope the next milestone with `/feature-session <milestone and pointers>`.

Do not push or open a pull request unless the owner asks.
