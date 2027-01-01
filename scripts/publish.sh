#!/usr/bin/env bash
# Publishes the app or the plant catalog to the server over SSH, or goes back to an earlier version
# of the app. See docs/development/deployment.md.
set -euo pipefail

usage() {
  cat >&2 <<'USAGE'
Usage:
  scripts/publish.sh app                       validate, build and publish this commit
  scripts/publish.sh catalog <release folder>  publish a plant catalog release
  scripts/publish.sh rollback [version]        go back to the previous app version, or to the one named
USAGE
  exit 2
}

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

command="${1:-}"
case "$command:$#" in
  app:1 | rollback:1 | rollback:2) ;;
  catalog:2) release="$(realpath -- "$2")" ;;
  *) usage ;;
esac

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repository_root"

target="$(node --env-file-if-exists=.env.local -p 'process.env.HORTINIS_PUBLISH_TARGET ?? ""')"
[[ -n "$target" ]] || fail 'Set HORTINIS_PUBLISH_TARGET=user@server in .env.local.'

# Runs a Bash script on the server, in /srv/hortinis/<kind>: on_server <script> <kind> [arguments].
# The script goes as one argument, so a lost connection never runs half of it.
on_server() {
  local setup='
    set -euo pipefail
    umask 022
    cd "/srv/hortinis/$1"
    mkdir -p releases
    live="$(readlink current || true)"
    live="${live#releases/}"
    # In one step: the link always names a complete version.
    switch_to() {
      ln -sfn "releases/$1" next
      mv -T next current
    }
    # Out of releases/ first, so that an interrupted removal never leaves half a version there.
    remove() {
      rm -rf removed
      mv "releases/$1" removed
      rm -rf removed
    }
    # The most recently published first.
    list() {
      printf "Versions on the server, latest first:\n"
      ls -1t releases | while IFS= read -r version; do
        if [[ "$version" == "$live" ]]; then printf "  %s (live)\n" "$version"; else printf "  %s\n" "$version"; fi
      done
    }
  '
  ssh "$target" "$(printf '%q ' bash -c "$setup$1" publish "${@:2}")"
}

check_name() {
  [[ "$1" =~ ^[0-9A-Za-z][0-9A-Za-z._-]*$ ]] || fail "Not a version name: $1"
}

refuse_live() {
  local live
  live="$(on_server 'printf "%s" "$live"' "$1")"
  [[ "$live" != "$2" ]] || fail "$2 is already live. Nothing was changed."
}

# publish <kind> <version> <folder> <number of versions to keep>
publish() {
  on_server 'rm -rf incoming' "$1"
  rsync -rt --chmod=D755,F644 -- "$3/" "$target:/srv/hortinis/$1/incoming/"
  on_server '
    version="$2"
    if [[ "$version" == "$live" ]]; then
      printf "%s is already live. Nothing was changed.\n" "$version" >&2
      exit 1
    fi
    if [[ -e "releases/$version" ]]; then remove "$version"; fi
    mv incoming "releases/$version"
    touch "releases/$version"
    previous="$live"
    switch_to "$version"
    live="$version"
    printf "Now live: %s %s\n" "$1" "$live"
    ls -1t releases | tail -n "+$(($3 + 1))" | while IFS= read -r old; do
      # After a rollback, the version that was live can be older than the last ones.
      if [[ "$old" != "$live" && "$old" != "$previous" ]]; then remove "$old"; fi
    done
    list
  ' "$1" "$2" "$4"
}

check_clean() {
  local changes
  changes="$(git status --porcelain --untracked-files=all -- . ':(exclude)work')"
  [[ -z "$changes" ]] || fail "Commit or remove these changes first:"$'\n'"$changes"
}

publish_app() {
  local version build=dist/web/browser found
  check_clean
  version="$(git log -1 --format='%cs-%h')"
  refuse_live app "$version"

  pnpm validate
  check_clean
  [[ "$(git log -1 --format='%cs-%h')" == "$version" ]] || fail 'The commit changed during the checks.'

  [[ -f "$build/index.html" && -f "$build/ngsw.json" ]] || fail "There is no complete build in $build."
  found="$(find "$build" -name '*.jsonl*' -o -name manifest.json -o -name schemas.json \
    -o -name source-manifests.json -o -name image-pack.json -o -name catalog)"
  [[ -z "$found" ]] || fail "The build contains catalog files:"$'\n'"$found"

  publish app "$version" "$build" 5
}

publish_catalog() {
  local version sums
  [[ -f "$release/catalog/manifest.json" && -f "$release/image-pack/image-pack.json" ]] ||
    fail "Not a catalog release: $release needs catalog/manifest.json and image-pack/image-pack.json."

  # As it is served. The checks read this copy, so they cover exactly what is sent.
  stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' EXIT
  cp -rL -- "$release/catalog/." "$release/image-pack/image-pack.json" "$release/image-pack/images" "$stage"

  version="$(node -p 'JSON.parse(fs.readFileSync(process.argv[1], "utf8")).catalogVersion' "$stage/manifest.json")"
  check_name "$version"

  # Lists the SHA-256 and path of every file. Refuses a file that nothing vouches for.
  sums="$(node - "$stage" <<'NODE'
const { readFileSync, readdirSync } = require('node:fs');
const { join, relative } = require('node:path');
const stage = process.argv[2];
const read = (name) => JSON.parse(readFileSync(join(stage, name), 'utf8'));
const manifest = read('manifest.json');
const files = [...manifest.requiredArtifacts, ...manifest.optionalArtifacts, ...read('image-pack.json').assets];
const sums = new Map(files.map(({ path, sha256 }) => [path, sha256]));
for (const entry of readdirSync(stage, { recursive: true, withFileTypes: true })) {
  const path = relative(stage, join(entry.parentPath, entry.name));
  if (!entry.isDirectory() && path !== 'manifest.json' && !sums.has(path)) {
    console.error(`Neither the manifest nor the image-pack index names this file: ${path}`);
    process.exit(1);
  }
}
for (const [path, sha256] of sums) console.log(`${sha256}  ${path}`);
NODE
  )"
  (cd "$stage" && sha256sum --check --strict --quiet) <<<"$sums" ||
    fail 'The release has missing or altered files. Nothing was sent.'
  HORTINIS_CATALOG_SCHEMA_BUNDLE="$stage/schemas.json" node --input-type=module \
    -e 'import { readCatalogSchemaBundle } from "./scripts/catalog-schema-bundle.mjs"; readCatalogSchemaBundle();' ||
    fail 'This version of Hortinis cannot read the release. Nothing was sent.'

  refuse_live catalog "$version"
  printf 'Sending %s (%s)\n' "$version" "$(du -sh --apparent-size -- "$stage" | cut -f1)"
  publish catalog "$version" "$stage" 2
}

rollback() {
  if [[ -n "$1" ]]; then check_name "$1"; fi
  on_server '
    version="${2:-}"
    if [[ -z "$version" ]]; then
      version="$(ls -1t releases | grep -Fx -A1 -- "$live" | tail -n +2)" || true
    fi
    if [[ -z "$version" || ! -d "releases/$version" ]]; then
      printf "%s. Nothing was changed.\n" "${version:+There is no version }${version:-There is no earlier version}" >&2
      list >&2
      exit 1
    fi
    if [[ "$version" == "$live" ]]; then
      printf "%s is already live. Nothing was changed.\n" "$version" >&2
      exit 1
    fi
    # An open app ignores a manifest it has already seen. A new timestamp makes it another one.
    manifest="releases/$version/ngsw.json"
    now="$(date +%s%3N)"
    sed -E "s/^(  \"timestamp\": )[0-9]+,$/\1$now,/" "$manifest" > ngsw.json.next
    if [[ "$(grep -cFx "  \"timestamp\": $now," ngsw.json.next)" != 1 ]]; then
      printf "%s has no usable timestamp. Nothing was changed.\n" "$manifest" >&2
      exit 1
    fi
    # The date of the folder is when it was published, and list follows it.
    touch -r "releases/$version" published
    mv -T ngsw.json.next "$manifest"
    touch -r published "releases/$version"
    rm published
    switch_to "$version"
    live="$version"
    printf "Now live: app %s\n" "$live"
    list
  ' app "$1"
}

case "$command" in
  app) publish_app ;;
  catalog) publish_catalog ;;
  rollback) rollback "${2:-}" ;;
esac
