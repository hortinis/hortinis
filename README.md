# Hortinis

Hortinis is an offline-first garden-management web application built with Angular.
The app and catalog preview support English and French, including offline language
switching. The repository root is the application: `src` contains the UI and local IndexedDB
persistence, `public` contains static assets, and `e2e` contains browser tests.

## Garden walk

The offline maquette is a rough draft of the flow and interface, to be challenged. Each feature is built from its own approved design, mobile first with a separate desktop version.

[Open the offline maquette](docs/design/garden-walk/garden-walk.html?layout=rounds) · [Design reference](docs/design/garden-walk/README.md) · [Angular implementation plan](docs/development/garden-walk.md)

## Development

Use Node.js 26.12.1 or a later 26 release and pnpm 11.26.0. Set the path to the pinned
[bilingual catalog schema bundle](docs/development/catalog-preview.md#build-input)
before starting, building, or testing Hortinis.

Set the bundle path in the repository's ignored `.env.local` file.

```dotenv
HORTINIS_CATALOG_SCHEMA_BUNDLE=/path/to/bilingual/schemas.json
```

```shell
pnpm install --frozen-lockfile
pnpm start
```

Open `http://localhost:4200/`.

## Build and validate

```shell
pnpm build
pnpm exec playwright install chromium
pnpm validate
```

The production build writes static files to `dist/web/browser`. Browser tests
verify application loading and offline PWA shell reloads. See the
[development guide](docs/development/README.md) for individual checks and the
[deployment guide](docs/development/deployment.md) for publishing to your own server.

Use `pnpm fix` to run lint fixes followed by formatting.
`pnpm-workspace.yaml` holds pnpm installation settings only; there are no workspace members.

Hortinis is licensed under the GNU Affero General Public License version 3 only.
See [LICENSE](LICENSE).
