# Development

The repository contains one Angular PWA at the repository root. Use Node.js 26
(26.12.1 or later) and pnpm 11.26.0, pinned by `.nvmrc` and the root package manifest. Supply the
pinned [internal catalog schema bundle](catalog-preview.md#build-input) before starting the app or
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

- While working, run `pnpm check`: formatting, lint, architecture, types and unit tests.
- Before declaring work done, run `pnpm validate`. It adds the development build, the browser tests
  on a production build and the repository checks, and stays required. Its production build is left
  in `dist/web/browser`.

Both run the static checks at the same time and print the output of each. Individual checks are
available from the repository root:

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

Browser tests build production, serve it and check application loading and offline
shell caching in Chromium. They run in 6 workers; pass `--workers=3` when another session is
testing. The server uses port 4200. To run the browser tests of two worktrees at once, give one
another port: `HORTINIS_E2E_PORT=4300 pnpm test:e2e`. Each tests its own build. The tests open
`hortinis.localhost`, where the service worker behaves as in production; on `localhost` and
`127.0.0.1` it holds every request until it has cached the whole app. The
[catalog preview guide](catalog-preview.md) covers verification with the approved bilingual artifact and the synthetic fixture.
Unit tests cover local persistence and application behavior.
Architecture checks cover component boundaries, pure rules, and import cycles.
Review changes for English language consistency and valid relative documentation links.

### Known random failures

On an idle machine the last 20 unit runs and 10 browser runs all passed (29 December 2026). These
browser tests can fail when other work keeps the processor busy, the first one also without it. The counts are for full runs with 8
endless-loop processes beside them.

| Test                                                                                                      | Failed                                 | Error                                                     | Cause                                                        |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
| `garden-guide`: reads the guides of the 2026.12.22-internal-r13 release (runs only with its variable set) | 2 of 10; also 3 of 20 without the load | 240-second timeout, waiting for the option "Yellow onion" | App: a crop typed before the catalog has loaded gets no list |
| `garden-walk`: keeps Tasks and Activity history open when switching garden at 360 px                      | 1 of 10                                | 30-second timeout, waiting for Tasks in `mat-sidenav`     | App: a tap on Menu is lost while the drawer closes           |
| `garden-work`: undoes Mark done, and deleting the Done entry reopens the task                             | 1 of 10                                | The Activity history heading is not focused               | Not known                                                    |
| `garden-work`: records watering on the right Basil after returning from Tasks, and keeps it offline       | 2 of 10                                | 30-second timeout, at any step                            | The test is long: about 19 seconds on an idle machine        |

When a test fails that your change should not affect:

1. If it is listed above with the same error, run it again alone, with nothing else running:
   `pnpm exec playwright test e2e/garden-work.spec.ts -g "right Basil" --repeat-each=5`, or
   `pnpm ng test --watch=false --include src/app/features/walk/walk.spec.ts` for a unit spec.
2. If it is not listed, run it alone the same way, first with your change and then in a checkout of the
   base commit. It is yours when it fails only with your change.
3. Report the test, its error and the counts. Do not add retries or a longer timeout, and do not repeat
   `pnpm validate` until it passes.

A failed browser test leaves a trace in `test-results/`; open it with
`pnpm exec playwright show-trace <trace.zip>`.

## Local data and build output

Gardens, spaces, walk preferences, and catalog preview snapshots are stored locally in IndexedDB
through Dexie. Until the first release, schema changes are not migrated: delete the local
`hortinis` IndexedDB database after a schema change. There is no backend or frontend/backend
synchronization.

`pnpm build` writes static deployment files to `dist/web/browser`. Serve
that directory over HTTPS, with navigation fallback to `index.html`, for PWA use.
See [the project README](../../README.md).
