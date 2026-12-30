#!/usr/bin/env bash
# The full gate, `pnpm validate`. With --quick, `pnpm check`: no builds, browser tests or
# repository checks.
set -euo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repository_root"

run_check() {
  printf '\n%s\n' "> $*"
  "$@"
}

# Runs the commands at the same time, then prints the output of each. Fails when any failed.
run_together() {
  local logs command index failed=()
  local pids=()
  logs="$(mktemp -d)"
  printf '\n%s\n' 'Running together:'
  for command in "$@"; do
    printf '%s\n' "  $command"
    $command >"$logs/${#pids[@]}" 2>&1 &
    pids+=("$!")
  done
  for index in "${!pids[@]}"; do
    command="${*:index+1:1}"
    wait "${pids[index]}" || failed+=("$command")
    printf '\n%s\n' "> $command"
    cat "$logs/$index"
  done
  rm -r "$logs"
  if ((${#failed[@]})); then
    printf '\n%s\n' 'These checks failed; their output is above:' >&2
    printf '  %s\n' "${failed[@]}" >&2
    return 1
  fi
}

printf '%s\n' 'Validating Hortinis web application'

run_check node --version
run_check pnpm --version
run_check pnpm list --depth -1

printf '\n%s\n' 'Frontend validation'
# Compiled once first: checks that run together must not rewrite the validators under each other.
run_check pnpm catalog:validators
checks=(
  'pnpm format:check'
  'pnpm lint'
  'pnpm architecture:check'
  'pnpm test:architecture'
  'pnpm typecheck:compiled'
)
if [[ "${1:-}" == --quick ]]; then
  run_together "${checks[@]}"
  run_check pnpm test
  printf '\n%s\n' 'The quick checks passed. Run pnpm validate before declaring work done.'
  exit
fi

run_together "${checks[@]}" 'pnpm exec ng build --configuration development'
run_check pnpm test
# Builds production first and tests that build. It stays in dist/web/browser.
run_check pnpm test:e2e

printf '\n%s\n' 'Repository validation'
run_check git diff --check
run_check git ls-files -ci --exclude-standard
run_check git check-attr text eol -- .gitattributes README.md
run_check git ls-files --eol

printf '\n%s\n' 'All validation checks passed.'
