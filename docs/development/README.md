# Development

The repository contains one Angular PWA at the repository root. Use Node.js 24.18.0 and
pnpm 11.26.0, pinned by `.nvmrc` and the root package manifest. Supply the pinned
[internal catalog schema bundle](catalog-preview.md#build-input) before starting the app or
running the builds and tests.

Set the bundle path in the repository's ignored `.env.local` file.

```dotenv
HORTINIS_CATALOG_SCHEMA_BUNDLE=/path/to/internal-preview/catalog/schemas.json
```

```shell
pnpm install --frozen-lockfile
pnpm start
```

The pnpm configuration allows install scripts for `@parcel/watcher`, `esbuild`, `lmdb`, and
`msgpackr-extract`, which support the frontend build and file watching.

## Garden walk

- [Interactive offline maquette](../design/garden-walk/garden-walk.html?layout=rounds), a rough draft to challenge
- [Design reference and screenshots](../design/garden-walk/README.md)
- [Angular implementation plan](garden-walk.md)

Scope each feature with `/feature-session` in Claude Code. It challenges the functions and the maquette, gets an approved mobile and desktop design when needed, and writes implementation briefs. Each implementation session presents its plan before writing code. Integrate finished subsessions with `/merge-feature`.

## Validation

Install Playwright Chromium once:

```shell
pnpm exec playwright install chromium
```

Run the full frontend and repository checks with `pnpm validate`.
Individual checks are available from the repository root:

```shell
pnpm format:check
pnpm lint
pnpm architecture:check
pnpm test:architecture
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build:development
pnpm build
git diff --check
git ls-files -ci --exclude-standard
git check-attr text eol -- .gitattributes README.md
git ls-files --eol
```

Browser tests serve the production build and check application loading and offline
shell caching in Chromium. The [catalog preview guide](catalog-preview.md) covers
verification with the approved bilingual artifact and the synthetic fixture.
Unit tests cover local persistence and application behavior.
Architecture checks cover component boundaries, pure rules, and import cycles.
Review changes for English language consistency and valid relative documentation links.

## Local data and build output

Gardens, spaces, walk preferences, and catalog preview snapshots are stored locally in IndexedDB
through Dexie. Until the first release, schema changes are not migrated: delete the local
`hortinis` IndexedDB database after a schema change. There is no backend or frontend/backend
synchronization.

`pnpm build` writes static deployment files to `dist/web/browser`. Serve
that directory over HTTPS, with navigation fallback to `index.html`, for PWA use.
See [the project README](../../README.md).
