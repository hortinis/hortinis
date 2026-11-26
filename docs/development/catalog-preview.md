# Internal catalog preview

From the configured Hortinis home page, open **Internal catalog preview** and
choose **Import catalog preview**. Select all files in the generated bilingual
preview directory together. The reviewed preview includes evidence with pending rights. The preview is
intended for internal inspection and carries no publication or commercial
clearance.

Open Hortinis over HTTPS or localhost so the browser can verify SHA-256
digests. The browser reads the selected files locally. After a successful import, use
**Browse subjects** to inspect each subject's own facts, rule parameters,
applicability and provenance. Growing types, cultivar groups and cultivars keep
their own identities and parent links. Source alternatives appear as individual
records. Rule parameters are displayed without garden or weather evaluation.

## Local discovery release 2026.11.26

Use the verified candidate at
`../hortinis-plants/local-output/internal-discovery-2026.11.26/` from
the Hortinis workspace. The release contains 163 subjects, 118 browse
memberships and 78 photo placements backed by 77 distinct JPEGs.

1. Start the app using [the development guide](README.md) and open **Internal
   catalog preview**. Choose **Import catalog preview** and select the files
   inside the candidate's `catalog/` directory together. The catalog works
   with these files alone. To verify the optional index during import, make a
   temporary copy of `catalog/`, copy `image-pack/image-pack.json` into it,
   and select the files in that copy together.
2. Use **Browse category** to narrow **Browse subjects** to approved members.
   Each subject shows its own memberships and photo placement metadata.
3. Choose **Install image pack** and select the entire `image-pack/` directory.
   Keep `image-pack.json` at its root and the JPEGs in its `images/` directory.
   Wait for the installation confirmation before reloading. The installed
   photos are available offline once the application shell has been cached.

Photo captions give the placement subject and the pictured subject or
review-local label separately. Crop fallbacks carry an explicit label. Photo
credit, licence, source page and original file links accompany each placement.

## Supported contract

[ADR-0014](../architecture/decisions/0014-plant-catalog-distribution.md) defines
operator selection as the trust entry point. SHA-256 checks establish integrity
relative to the selected manifest. The importer verifies the file set before
staging, then rechecks each artifact it rereads and parses the checked bytes in
memory. This keeps verification tied to the bytes used for import if a file
changes on disk. The preview supports flat file sets and the
`dev-validation` profile with schema version `1.0.0` and checks exact
fingerprints for the pinned bilingual consumer schemas. Stable `minimumConsumerVersion` values are compared
numerically with the Hortinis package version. Prerelease minimums and other
schema versions need explicit consumer support.

### Build input

Hortinis compiles standalone browser validators with Ajv from one pinned external
schema bundle. Set `HORTINIS_CATALOG_SCHEMA_BUNDLE` to the `schemas.json`
from the
[curator-approved bilingual preview](https://github.com/hortinis/hortinis-plants/blob/bb08487/data/curation/french-localization/README.md)
before starting, building, or testing Hortinis. For local development, add the
setting to the repository's ignored `.env.local` file. To keep a local copy of the
bundle, place it in the ignored `.catalog/` directory and set the path to
`.catalog/schemas.json`. An exported environment variable takes precedence over
the file and can be used in CI. Absolute paths and paths relative to the Hortinis
repository root work.

The build checks the pinned SHA-256 value before compiling the consumer schemas and
their transitive dependencies. Review bundle changes against
[the schema bundle loader](../../scripts/catalog-schema-bundle.mjs) before updating
the pin, including changes limited to authoring definitions.

In the browser, the importer checks the selected bundle's hash against its manifest
and compares the supported definitions structurally against the pinned contract.
Previously imported snapshots can still be browsed and restored from local storage.

The importer requires `manifest.json`, the declared `schemas.json` audit
bundle, the declared `source-manifests.json` array, and at least one plant
concept. Supported chunk families are taxon, taxonomic name, plant concept,
cultivar group, cultivar, localized name, cultivation context, geographic
context, plant fact, cultivation rule, relationship, evidence reference, source,
licence, review, and attribution. A selected optional artifact passes the same
checks as a required one. Other tagged audit JSON documents such as
`candidate-scope.json` are verified and parsed as metadata. Unreferenced
selected files are ignored. Source manifests are validated and stored for
provenance. Source record IDs refer to upstream data. Content admission and
review history can include historical authoring identifiers outside the live
consumer snapshot.

The file set is limited to 256 descriptors, a 256 KiB manifest, 8 MiB per
metadata file and 2 MiB per compressed chunk. Ingestion limits individual JSONL
records to 16 MiB, inflated chunks to 64 MiB and all inflated chunks to
128 MiB. Each record is schema-validated. Duplicate record IDs, mismatched
counts, dangling or incorrectly typed live record references, mismatched
source releases and invalid review-purpose references fail import. The
snapshot retains exact assertion scope and raw validated payloads.

## Activation and recovery

Validation writes bounded batches to isolated Dexie records keyed by staged
snapshot and catalog ID. Activation updates the active and previous pointers
in one transaction after the whole stage passes. The transaction also removes
the displaced older snapshot. Both the active snapshot and the previous
validated snapshot survive reloads, including offline reloads. **Restore
previous preview** swaps the two pointers. An invalid, cancelled or failed
import leaves the validated snapshots usable. A newly verified import replaces
any abandoned stage and fences out earlier writers. Catalog storage is separate
from the service worker's application-shell cache and from user garden records.

The explicit image install checks the index size and SHA-256 against the
active snapshot's manifest descriptor, then checks the index against the
discovery placements. The browser verifies each distinct JPEG's exact size,
SHA-256 and JPEG header. The importer supports JPEGs up to 24 MiB each and
packs up to 512 MiB of distinct files. A single IndexedDB transaction stores
the verified bytes and marks the pack installed for that snapshot. A failed
or cancelled installation preserves the active snapshot and its installed
images. Restoring a previous snapshot also restores access to its images.
The preview uses local Blob URLs for photos. The catalog and images stay out
of Git and the application bundle.

## Language

The language control changes the interface, catalog labels and reviewed display text
in the same snapshot. The preview shows cultivar denominations and unpaired prose
in their recorded wording. The identity and raw data sections retain technical
identifiers and the unprojected values for inspection.

## Verification

`pnpm validate` runs the application and browser tests. The browser suite always
imports a synthetic fixture built with the pinned schema input. To exercise the
approved bilingual preview, set `HORTINIS_BILINGUAL_CATALOG_PREVIEW_DIR` to the
complete generated preview directory. Playwright checks the real import, switches
a plant name and reviewed guidance offline, and restores the snapshot after a
reload. Catalog payloads stay outside the application source and build.

Set `HORTINIS_DISCOVERY_CATALOG_PREVIEW_DIR` to the candidate root (the directory
containing `catalog/` and `image-pack/`) to run the discovery release browser
test. It checks both import modes, image installation, cancellation, rejection
of an altered JPEG, and decoding all 78 placements after an offline reload.
