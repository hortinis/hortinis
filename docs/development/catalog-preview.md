# Plant catalog

Hortinis gets its plant catalog in two ways, both on the **Plant catalog** page: a
[download from the server](#download-from-the-server) that serves the app, or an
[import from files](#import-from-files). Both go through the same checks. The catalog is an
internal preview: it includes evidence with pending rights and carries no publication or
commercial clearance.

Open Hortinis over HTTPS or localhost so the browser can verify SHA-256 digests.

## Download from the server

[`scripts/publish.sh catalog`](deployment.md#publish-a-catalog) puts a release under `/catalog/`,
beside the app. `CatalogDownload` offers and downloads it. Nothing is downloaded without a tap.

- **Offer.** On opening, on coming back and when the page opens, the app reads
  `/catalog/manifest.json`, and `image-pack.json` once for each release, to know the release and its
  sizes. No answer, a 404 or something else than a release means no offer, without a message. The
  active and the previous release are not offered. Closing the offer hides it for that release; the
  menu entry and the page keep it.
- **Checks before downloading.** The manifest and `schemas.json` tell whether this version of the app
  can read the release, including every kind of record it holds. Where the browser can tell, the free
  space must be at least twice the size of the download, because records are stored unpacked. For the
  photos alone, it is their size.
- **Plant data, then photos.** The files named by the manifest go to the import below, then the photos
  to the image installation. The plant data can be used as soon as it is imported. When the photos
  fail or are stopped, **Download photos** downloads all of them again, and only them.
- **Failures and Stop** leave the catalog in use. A missing or altered file, a server that is not
  reached or sends nothing for 30 seconds, too little space and a release that needs a newer app each
  have their own text. Any other import error shows the importer's text.
- **Two tabs.** When another tab installed the same release during the download, the catalogs stay as
  they are, and only missing photos are still downloaded.
- **One at a time.** The download goes on from page to page while the app is open. Meanwhile the file
  import, the image installation and restoring are disabled, and the notice of a new app version waits.

Requests go only to the app's own address, skip the browser's cache and do not name the page they come
from, since its address holds a garden ID. The manifest's version names a release: publish changed
content under another version.

## Import from files

Use this when the download does not work, or to try a release that is not on the server. Open **Import
from files** at the end of the page and choose **Choose files**. Select all files in the generated
bilingual preview directory together. The browser reads them locally. **Install image pack**, below it,
installs the photos.

After a download or an import, open **Browse the catalog** and use
**Browse subjects** to inspect each subject's own facts, rule parameters,
applicability and provenance. Growing types, cultivar groups and cultivars keep
their own identities and parent links. Source alternatives appear as individual
records. Rule parameters are displayed without garden or weather evaluation.

## Internal release 2026.12.22-internal-r13

This is the current release. Use
`../hortinis-plants/local-output/internal-preview-2026.12.22-internal-r13/` from
the Hortinis workspace. It was verified at Hortinis Plants commit `ba5bd84`, and
its catalog manifest SHA-256 is
`ed94c746e4230d631f855767c6bce63fd24712457e73be61e5975e25d5fbce1d`. Select the
files in `catalog/` together with `image-pack/image-pack.json`, then install the
sibling `image-pack/`. On a phone, use the sibling
`internal-preview-2026.12.22-internal-r13-mobile/` instead. It holds the same
plant data with smaller photos. Take both folders from the same release.

The catalog contains the same 239 subjects and photos as 2026.12.22-internal-r12,
with 2717 active plant facts and 255 active cultivation rules. It adds rotation
steps for the 44 annual crops and, for four green manures (phacelia, winter rye,
crimson clover and hairy vetch), their rotation group, sowing dates, time in the
ground, last stage and wait before the next crop. Every other fact and rule equals
r12, and its `schemas.json` is byte-identical. The release is not publishable, and
its commercial rights clearance is pending.

## Internal release 2026.12.22-internal-r12

Use
`../hortinis-plants/local-output/internal-preview-2026.12.22-internal-r12/` from
the Hortinis workspace. It was verified at Hortinis Plants commit `ed7fecd`, and
its catalog manifest SHA-256 is
`99367c3f365f889f7dcbdbaa0e5e9780d34df5b9af92641c57e337e18ed649df`. Select the
files in `catalog/` together with `image-pack/image-pack.json`, then install the
sibling `image-pack/`. On a phone, use the sibling
`internal-preview-2026.12.22-internal-r12-mobile/` instead. It holds the same
plant data with smaller photos. Take both folders from the same release.

The catalog contains the same 239 subjects and photos as 2026.12.22-internal-r11,
with 2658 active plant facts and 250 active cultivation rules. It adds the values
for planning a season to 69 edible crops: sun, rotation group, default spacing, time
to harvest, picking period, yield, and calendar and frost-relative dates. Its
`schemas.json` is new, so r11 and earlier releases can no longer be imported.
Snapshots already imported stay available. The release is not publishable, and its
commercial rights clearance is pending.

## Internal release 2026.12.22-internal-r11

Use
`../hortinis-plants/local-output/internal-preview-2026.12.22-internal-r11/` from
the Hortinis workspace. It was verified at Hortinis Plants commit `4617eb3`, and
its catalog manifest SHA-256 is
`758dcf7ea9c9e1e61faafea954ca538188f3bff14a1f8b36f5b79bd2653dd4a4`. Select the
files in `catalog/` together with `image-pack/image-pack.json`, then install the
sibling `image-pack/`. On a phone, use the sibling
`internal-preview-2026.12.22-internal-r11-mobile/` instead. It holds the same
plant data with smaller photos. Take both folders from the same release.

The catalog contains the same 239 subjects, 2348 active plant facts, 117 active
cultivation rules and photos as 2026.12.22-internal-r7, and its `schemas.json` is
byte-identical. Compared with r7, every fact, rule and cultivation context is in
metric units and Celsius, curators' notes are gone from the text shown to
gardeners, and limits that only the context notes held are now also in other
fields. The release is not publishable, and its commercial rights clearance is
pending.

## Internal release 2026.12.22-internal-r7

Use
`../hortinis-plants/local-output/internal-preview-2026.12.22-internal-r7/` from
the Hortinis workspace. It was verified at Hortinis Plants commit `1ce3eef`, and
its catalog manifest SHA-256 is
`99d0b5d71e37e4a8042a3eb372ea019115493ddb2d9086602a469111f3ba416e`. Select the
files in `catalog/` together with `image-pack/image-pack.json`, then install the
sibling `image-pack/`. The catalog contains 239 subjects, 2348 active plant
facts and 117 active cultivation rules. All subjects except Extra-sweet sweet
corn have a photo.

Compared with 2026.12.1-internal, it adds 60 cultivars, short crop and cultivar
descriptions, variety traits and yields, and extends the harvest, care,
nutrition, watering, site and pollination guidance. The release is not
publishable, and its commercial rights clearance is pending.

## Internal release 2026.12.1-internal

Use `../hortinis-plants/local-output/internal-preview-2026.12.1-internal/`
from the Hortinis workspace. It was verified at Hortinis Plants commit
`3093c01`, and its catalog manifest SHA-256 is
`c21476c99760add400b4933fad9240d0f13da5baadfa6e9bb8ed01e623058d41`. Select
the files in `catalog/` together with `image-pack/image-pack.json`, then
install the sibling `image-pack/`. The catalog contains 179 subjects, 1009
active plant facts and 113 active cultivation rules. Its `schemas.json` is
byte-identical to the 2026.11.30-internal-r2 bundle, and the image pack keeps
the same 163 placements and 136 files.

The release adds 34 active plant facts and 16 subjects: the cultivars Black
Mission, Calimyrna, Early Italian prune, Delicious, Elberta, Fireball,
Strawberry Blonde, Bing and Bartlett, and the growing types Zonal bedding,
Extra-sweet sweet corn, American-type aubergine, Japanese-type aubergine,
Chinese-type aubergine, Tropical waterlilies and Hardy pond waterlilies.
Twenty-five of the new facts belong to these subjects. The other nine extend
existing subjects. The new subjects have no photos or browse categories. The
release uses the `dev-validation` profile, is not publishable, and its
commercial rights clearance is pending.

## Internal release 2026.11.30-internal-r2

Use `../hortinis-plants/local-output/internal-preview-2026.11.30-r2/` from
the Hortinis workspace. The manifest SHA-256 is
`73623a186f1aaa78cbfa2d10200cb5d24272c467f9532c24ea39ae71645bd9ec`.
Select the files in `catalog/` together, then install the sibling
`image-pack/`. The catalog contains 163 subjects, 975 active plant facts and
113 active cultivation rules. The locked contract supports the approved
establishment durations for Cardoon, Common vervain and Garden daffodil.

## Growing guidance release 2026.11.28

Use `../hortinis-plants/local-output/internal-preview-2026.11.28/` from the
Hortinis workspace. It was frozen at Hortinis Plants commit `a273b65`, and its
catalog manifest SHA-256 is
`360797402d52ee9794f9ad71dcbc22ea205e952908f2873578bbbfcee74ce688`. Select
the files in `catalog/` together, then install the sibling `image-pack/`. The
admitted catalog has 163 subjects, 867 active plant facts and 113 active
cultivation rules. Those admitted records are the only catalog data for garden
planning.

`yield-and-spacing-review.json` is review data. The **Yield, spacing,
temperature and establishment review** section shows 207 packet revisions
across 104 plant reviews, with 674 recommendations: 43 curator approved and 631
pending. Revisions of the same packet are complementary. Revision 3 holds yield
and spacing with the 2026-11-27 approvals. Later revisions add temperature,
sowing, germination and transplanting proposals. All revisions are shown, newest
first. Each revision states whether an approval is recorded for that exact
revision and packet SHA-256. Each claim is marked approved, pending,
alternative or deferred.

Use **Review topic** to narrow the claims to one domain, such as
**Temperature** or **Sowing, germination, transplanting and spacing**. Values
are shown with their units, which are localized to °C, °F, cm, in, days and
weeks. Comparisons, exposure, timing anchors, calendar months and source
guidance text appear on the same line. Each claim names its scope (generic,
growing type or cultivar), its parent scope and whether the scope is
review-local. **Applicability** gives the conditions, source setting,
interpretation and catalog-mapping status. **Source records and locators**
links each source and shows the source's original value. Pending proposals are
for review only. Nothing else in the app reads them.

## Yield and spacing release 2026.11.27

Use `../hortinis-plants/local-output/internal-preview-2026.11.27/` from the
Hortinis workspace. Select the files in `catalog/` together, including
`yield-and-spacing-review.json`. Install the sibling `image-pack/` using the
same steps as for the discovery release below.

The review section shows proposals, recorded curator
approvals, deferred items and earlier packet revisions. Choose a subject in
**Browse subjects** to see claims scoped to its exact catalog ID. Use
**Browse review scopes without a catalog subject** for research tied to a
review-local scope, such as the Fuji apple trial. Each claim gives its recorded
conditions and source locators. Spacing distances are shown together for the
same planting step. Yield includes the recorded time basis.

The release includes 80 packet revisions and 233 recommendations, 43 with
recorded curator approval. Hortinis verifies the review document against
the manifest and stores it as optional snapshot metadata. It follows the
active snapshot on offline reload and **Restore the previous catalog**. The
records are for internal inspection only. Schema and admission work is still
required before any of these proposals can enter active assertions, garden
calculations or production catalogs. Earlier releases without the review
artifact remain importable.

## Local discovery release 2026.11.26

Use the verified candidate at
`../hortinis-plants/local-output/internal-discovery-2026.11.26/` from
the Hortinis workspace. The release contains 163 subjects, 118 browse
memberships and 78 photo placements backed by 77 distinct JPEGs.

1. Start the app using [the development guide](README.md) and open **Plant
   catalog**. Under **Import from files**, choose **Choose files** and select the files
   inside the candidate's `catalog/` directory together. The catalog works
   with these files alone. To verify the optional index during import, make a
   temporary copy of `catalog/`, copy `image-pack/image-pack.json` into it,
   and select the files in that copy together.
2. Use **Browse category** to narrow **Browse subjects** to approved members.
   Each subject shows its own memberships and photo placement metadata.
3. Choose **Install image pack** and select the entire `image-pack/` directory.
   Keep `image-pack.json` at its root and the images in its `images/` directory.
   Wait for the installation confirmation before reloading. The installed
   photos are available offline once the application shell has been cached.

Photo captions give the placement subject and the pictured subject or
review-local label separately. Crop fallbacks carry an explicit label. Photo
credit, licence, source page and original file links accompany each placement.

## Supported contract

[ADR-0014](../architecture/decisions/0014-plant-catalog-distribution.md) defines
operator selection as the trust entry point; for a download, it is the operator's own server
([ADR-0028](../architecture/decisions/0028-app-deployment.md)). SHA-256 checks establish integrity
relative to the manifest. The importer verifies the file set before
staging, then rechecks each artifact it rereads and parses the checked bytes in
memory. This keeps verification tied to the bytes used for import if a file
changes on disk. The preview supports flat file sets and the
`dev-validation` profile with schema version `1.0.0` and checks exact
fingerprints for the pinned consumer schemas. Stable `minimumConsumerVersion` values are compared
numerically with the Hortinis package version. Prerelease minimums and other
schema versions need explicit consumer support.

### Build input

Hortinis compiles standalone browser validators with Ajv from one pinned external
schema bundle. Set `HORTINIS_CATALOG_SCHEMA_BUNDLE` to
`catalog/schemas.json` from the 2026.12.22-internal-r13 preview before starting,
building, or testing Hortinis. That bundle (SHA-256
`85295c5656f545019a0d648c18287ff6ada7cffd3935242b5066f8e6c1f5d338`) is generated from
Hortinis Plants Tooling revision `5289dac55e5b0d085adf6be973bbe2d7d396b4e4`, which adds the
`default_spacing` predicate, the `calculated` basis of a cultivation rule and the `not-stated`
mass basis of a yield. Earlier previews carry an older bundle and are refused
at import with a schema-drift message; snapshots already imported stay available. For local development, add the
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
The original bilingual schema bundle remains accepted by its exact SHA-256.
The current compiled validators check the records of every import. Previously
imported snapshots can still be browsed and restored from local storage.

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
validated snapshot survive reloads, including offline reloads. **Restore the
previous catalog** swaps the two pointers. An invalid, cancelled or failed
import leaves the validated snapshots usable. A newly verified import replaces
any abandoned stage and fences out earlier writers. Catalog storage is separate
from the service worker's application-shell cache and from user garden records.

The image installation, from the server or a picked folder, checks the index size and SHA-256 against the
active snapshot's manifest descriptor, then checks the index against the
discovery placements. Each placement declares its `mediaType`, and its
`path` must be `images/<sha256>.<extension>` for that type: `image/jpeg` uses
`jpg`, `image/png` uses `png` and `image/webp` uses `webp`. Placements that
share a SHA-256 must declare the same size and media type. The browser verifies
each distinct image's exact size, SHA-256 and file signature: `FF D8 FF` for
JPEG, the 8-byte PNG signature, and `RIFF` followed by `WEBP` at byte 8 for
WebP. The importer supports images up to 24 MiB each and packs up to 512 MiB
of distinct files. A single IndexedDB transaction stores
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
imports a synthetic fixture built with the pinned schema input, and downloads it with photos in
[the download suite](../../e2e/catalog-download.spec.ts). To exercise the
approved bilingual preview, set `HORTINIS_BILINGUAL_CATALOG_PREVIEW_DIR` to the
complete generated preview directory. Playwright checks the real import, switches
a plant name and reviewed guidance offline, and restores the snapshot after a
reload. Catalog payloads stay outside the application source and build.

Set `HORTINIS_DISCOVERY_CATALOG_PREVIEW_DIR` to the candidate root (the directory
containing `catalog/` and `image-pack/`) to run the discovery release browser
test. It checks both import modes, image installation, cancellation, rejection
of an altered JPEG, and decoding all 78 placements after an offline reload.

Set `HORTINIS_YIELD_SPACING_CATALOG_PREVIEW_DIR` to the 2026.11.27 release root
and `HORTINIS_DISCOVERY_CATALOG_PREVIEW_DIR` to the 2026.11.26 release root to
run the review browser test. It covers approved yield, pending paired
spacing, exact subject scope, review-local scopes, earlier revisions,
offline reload, importing and restoring both releases, and decoding an
installed image from the restored snapshot.

Set `HORTINIS_GUIDANCE_CATALOG_PREVIEW_DIR` to the 2026.11.28 release root to run
its browser test. It imports the catalog and image pack and covers several
cases. On one crop, it checks an earlier curator-approved yield and a pending
temperature proposal. It also checks a pending sowing proposal on an admitted
cultivar, an approved spacing claim beside a later pending sowing route, a
review-local cultivar freeze claim, and the topic filter. After an offline
reload it checks French display and image decoding.

Set `HORTINIS_NOVEMBER_30_CATALOG_PREVIEW_DIR` to the 2026.11.30-internal-r2
release root to verify the corrected import and image pack in Chromium.
The test checks the four active facts and their duration values and source
settings, then decodes the installed photo placements after an offline reload.

Set `HORTINIS_DECEMBER_1_CATALOG_PREVIEW_DIR` to the 2026.12.1-internal release
root to verify that import in Chromium. The test checks the summary, several
added facts on new cultivars and growing types against their catalog records,
and the four establishment facts from the r2 test, then decodes all 163 photo
placements after an offline reload.

The same variable also runs the Garden walk checks test in
[the garden checks suite](../../e2e/garden-checks.spec.ts). It reads the expected
records from the release files, imports the release, and sows Cultivated carrot
with the variety Touchon. A Dry check shows the Touchon guidance from
`biaugerme.com` and the crop guidance from `manitoba.ca`, each marked curator
accepted with its release. The emergence check is due 4 days after sowing, from
the GROW Edible Plant Database germination time at 26 °C. After Came up, the
harvest check counts 120 days from sowing from the Touchon harvest time. Sweet
basil shows no watering guidance.

`HORTINIS_DECEMBER_1_CATALOG_PREVIEW_DIR` also runs the French bean and cucumber
windows test in [the garden plan suite](../../e2e/garden-plan.spec.ts).

Set `HORTINIS_DECEMBER_22_R13_CATALOG_PREVIEW_DIR` to the 2026.12.22-internal-r13 release root
to run the growing guide test in [the garden guide suite](../../e2e/garden-guide.spec.ts). It
imports the release, plants Yellow onion · Yellow Sweet Spanish, Outdoor potato · Charlotte and
Tomato, and reads their guides in English and French. It checks the descriptions, the separate
variety, crop and broader-crop groups, the tomato's default spacing, the potato's recommended crop rotation and its fertiliser
amount in grams only, the French-only rating's tag, and that no °F appears.

The same variable also runs the season estimates test in
[the garden season suite](../../e2e/garden-season.spec.ts). It drafts a season and wants 10 kg of
each crop with the catalog's default spacing. Sown Cultivated carrot needs 2.5–3.3 m² and 167–222
plants, planted Tomato 1–2 m² and 2–4 plants, and planted Lettuce 2.9–11.1 m² and 32–123 plants.
A sown Tomato has no default spacing, so it gives an area and asks for a spacing. Golden garden
purslane needs 4.2 m², from the yield of its broader crop, Garden purslane. Each explanation says
that the source does not state how the yield was weighed. Cultivated edible root radish lists its
other spacings beside the default.

It also runs the automatic planning test in
[the garden planning suite](../../e2e/garden-planning.spec.ts). On 19 January 2027, with a last
frost on 6 March, it fills in a draft with these dates: planted Tomato 15–29 May, sown Cultivated
carrot 15–27 March, planted Leek 15–20 March, planted Courgette 15 April–30 May and sown French bean
15 April–29 May, or 15 April–5 May and 6–26 May when repeated. The tomatoes keep their bed until 12
December. Winter rye after the beans is sown 3 September–15 November, or until 6 October before sweet
peppers on 1 June 2028; it is then dug in by 30 April and the bed is free by 31 May. Phacelia does not
fit that bed. The crop picker lists the four green manures: crimson clover, hairy vetch, phacelia and
winter rye.

`HORTINIS_DECEMBER_1_CATALOG_PREVIEW_DIR` runs the Garden walk forecast test in
[the garden forecast suite](../../e2e/garden-forecast.spec.ts), which evaluates
`frost_sensitivity`. It imports the release, adds Courgette, Leek and Tomate
plantings and enters a frost forecast. Courgette is
frost-sensitive from the GROW Edible Plant Database, curator accepted. Leek is
named as hardy. The release has no frost value for tomato and names it in
French only, so Tomate is listed with its frost sensitivity not known.
