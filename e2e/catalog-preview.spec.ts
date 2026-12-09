import { expect, test, type Locator, type Page } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { previewFixture } from '../test/catalog-preview-fixture';

const bilingualPreview = process.env['HORTINIS_BILINGUAL_CATALOG_PREVIEW_DIR'];
const discoveryPreview = process.env['HORTINIS_DISCOVERY_CATALOG_PREVIEW_DIR'];
const yieldSpacingPreview = process.env['HORTINIS_YIELD_SPACING_CATALOG_PREVIEW_DIR'];
const guidancePreview = process.env['HORTINIS_GUIDANCE_CATALOG_PREVIEW_DIR'];
const november30Preview = process.env['HORTINIS_NOVEMBER_30_CATALOG_PREVIEW_DIR'];
const december1Preview = process.env['HORTINIS_DECEMBER_1_CATALOG_PREVIEW_DIR'];
const reviewName = 'Yield, spacing, temperature and establishment review';
test('imports a synthetic local preview and keeps facts on their own subjects', async ({
  page,
}) => {
  await openPreview(page);
  await importFixture(page, '1.0.0');
  const subject = page.getByLabel('Browse subjects');
  await subject.selectOption('plant');
  await expect(page.getByRole('heading', { name: 'frost_sensitivity' })).toHaveCount(2);
  await subject.selectOption('cultivar');
  await expect(page.getByRole('heading', { name: 'transplant' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'frost_sensitivity' })).toHaveCount(0);
  await subject.selectOption('growing_type');
  await expect(page.getByText('No facts or rules are recorded for this subject.')).toBeVisible();
  await importFixture(page, '2.0.0');
  await page.getByRole('button', { name: 'Restore previous preview (1.0.0)' }).click();
  await expect(page.getByText('Version 1.0.0 · Schema 1.0.0 · 3 subjects')).toBeVisible();
});

test('switches the interface and a selected catalog subject offline', async ({ page, context }) => {
  await openPreview(page);
  await importFixture(page, '1.0.0', true);
  const subject = page.locator('#catalog-subject');
  const display = page.locator('article > pre').filter({ hasText: 'Recorded display text' });
  await subject.selectOption('plant');
  await expect(page.getByRole('heading', { name: 'Fixture plant' })).toBeVisible();
  await expect(display).toContainText('English display text');
  await expect(display).toBeVisible();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.getByRole('radio', { name: 'Français' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('heading', { name: 'Aperçu interne du catalogue' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'French fixture plant' })).toBeVisible();
  await expect(subject).toHaveValue('plant');
  await expect(display).toContainText('French display text');
  await expect(display).toBeVisible();
  await subject.selectOption('growing_type');
  await expect(page.getByRole('heading', { name: 'English growing type' })).toHaveAttribute(
    'lang',
    'en',
  );
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Français' })).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Aperçu interne du catalogue' })).toBeVisible();
  await subject.selectOption('plant');
  await expect(display).toContainText('French display text');
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(subject).toHaveValue('plant');
  await expect(display).toContainText('English display text');
});

test('displays the curator-approved bilingual catalog in both languages offline', async ({
  page,
  context,
}) => {
  test.skip(!bilingualPreview, 'The bilingual catalog preview directory is not configured.');
  await openPreview(page);
  await importDirectory(page, bilingualPreview!);
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 30_000,
  });
  const subject = page.locator('#catalog-subject');
  await subject.selectOption({ label: 'Bintje (cultivar)' });
  const harvestClaims = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'harvest_guidance' }),
  });
  await expect(harvestClaims).toHaveCount(2);
  await harvestClaims.first().getByText('Scope, content review and evidence').click();
  await expect(
    harvestClaims
      .first()
      .getByText(/Rights pending-review/)
      .first(),
  ).toBeVisible();
  await subject.selectOption({ label: 'Garden strawberry (generic)' });
  const displayedValues = page.locator('article > pre');
  const guidance = displayedValues.filter({ hasText: 'Short-term frost' }).first();
  await expect(guidance).toBeVisible();
  const selected = await subject.inputValue();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.getByRole('radio', { name: 'Français' }).click();
  await expect(subject).toHaveValue(selected);
  await expect(page.getByRole('heading', { name: 'Fraisier cultivé' })).toBeVisible();
  await expect(displayedValues.filter({ hasText: 'Gel de courte durée' }).first()).toBeVisible();
  await page.getByRole('radio', { name: 'English' }).click();

  await importFixture(page, '2.0.0');
  const response = await page.reload();
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.getByText('Version 2.0.0 · Schema 1.0.0 · 3 subjects')).toBeVisible();
  await page.getByRole('button', { name: 'Restore previous preview (0.0.0)' }).click();
  const restored = page.getByText('Version 0.0.0 · Schema 1.0.0 · 163 subjects');
  await expect(restored).toBeVisible();
  await page.reload();
  await expect(restored).toBeVisible();
});

test('verifies and displays the 2026.11.26 discovery release and image pack offline', async ({
  page,
  context,
}) => {
  test.skip(!discoveryPreview, 'The discovery catalog release directory is not configured.');
  test.setTimeout(120_000);
  const catalog = resolve(discoveryPreview!, 'catalog');
  const pack = resolve(discoveryPreview!, 'image-pack');
  const discovery = JSON.parse(readFileSync(resolve(catalog, 'discovery.json'), 'utf8')) as {
    photoPlacements: { path: string; byteSize: number; subject: { id: string } }[];
  };
  const photosBySubject = new Map<string, number>();
  for (const { subject } of discovery.photoPlacements) {
    photosBySubject.set(subject.id, (photosBySubject.get(subject.id) ?? 0) + 1);
  }
  expect(discovery.photoPlacements).toHaveLength(78);
  expect(new Set(discovery.photoPlacements.map(({ path }) => path)).size).toBe(77);

  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && url.origin !== 'http://127.0.0.1:4200') {
      externalRequests.push(url.href);
    }
  });
  await openPreview(page);
  const imported = page.getByRole('status').getByText('Catalog preview imported.');
  const installed = page.getByText('Image pack installed for offline viewing.');
  const subject = page.getByLabel('Browse subjects');
  const photos = page.getByRole('region', { name: 'Photos' });
  const memberships = page.getByRole('region', { name: 'Browse memberships' });
  const sweetPepper = 'c4-plant-concepts-0c0b5c6aa3b04194adf48d85734f3453';
  const bellPepper = 'c4-plant-concepts-a544f54d8905e321bedfb0069b74559b';
  const lettuce = 'c4-plant-concepts-081fceed5689fbc6a024aac5226ec721';
  const tomato = 'c4-cultivars-b331fafdc89ebf11b40020cbab094e73';

  await importDirectory(page, catalog);
  await expect(imported).toBeVisible();
  await expect(page.getByText('Version 2026.11.26 · Schema 1.0.0 · 163 subjects')).toBeVisible();
  await expect(page.getByText('118 browse memberships · 78 photo placements')).toBeVisible();
  await expect(installed).toHaveCount(0);

  const category = page.getByLabel('Browse category');
  await category.selectOption({ label: 'Fruiting vegetables' });
  await expect(subject.locator(`option[value="${sweetPepper}"]`)).toHaveText(
    'Sweet pepper (generic)',
  );
  await expect(subject.locator(`option[value="${bellPepper}"]`)).toHaveText(
    'Bell pepper / Grossum group (growing-type)',
  );
  for (const id of [sweetPepper, bellPepper]) {
    await subject.selectOption(id);
    await expect(memberships.getByText('Fruiting vegetables', { exact: true })).toBeVisible();
  }
  await category.selectOption('');
  await subject.selectOption(lettuce);
  const fallback = photos.locator('figure').filter({ hasText: 'Green Oak Leaf example' });
  await expect(fallback.getByText('Crop fallback', { exact: true })).toBeVisible();
  await expect(fallback.locator('dd')).toHaveText([
    'Loose-leaf lettuce',
    'Green Oak Leaf',
    'Jamain',
    'CC BY-SA 3.0',
  ]);
  await expect(fallback.getByText('Pictured subject (review-local label)')).toBeVisible();
  await expect(fallback.getByRole('img')).toHaveCount(0);

  const folder = page.getByLabel('Catalog image-pack folder');
  await folder.setInputFiles(pack);
  await expect(installed).toBeVisible({ timeout: 30_000 });
  await expectDecoded(fallback.getByRole('img', { name: 'Green Oak Leaf' }));
  await expect(fallback.getByRole('link', { name: 'CC BY-SA 3.0' })).toHaveAttribute(
    'href',
    'https://creativecommons.org/licenses/by-sa/3.0/',
  );

  await importDirectory(page, catalog, [resolve(pack, 'image-pack.json')]);
  await expect(imported).toBeVisible();
  await expect(installed).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore previous preview (2026.11.26)' }).click();
  await expect(installed).toBeVisible();

  const firstPhoto = discovery.photoPlacements[0]!;
  await page.evaluate((byteSize) => {
    const subtle = crypto.subtle;
    const digest = subtle.digest;
    subtle.digest = async function (algorithm, data) {
      if (byteSize === data.byteLength) {
        await new Promise<void>((release) => {
          document.addEventListener('resume-image-check', () => release(), { once: true });
          document.documentElement.dataset['imageCheckPending'] = 'true';
        });
        subtle.digest = digest;
      }
      return digest.call(subtle, algorithm, data);
    };
  }, firstPhoto.byteSize);
  await folder.setInputFiles(pack);
  await expect(page.locator('html')).toHaveAttribute('data-image-check-pending', 'true');
  await page.getByRole('button', { name: 'Cancel catalog operation' }).click();
  await page.evaluate(() => document.dispatchEvent(new Event('resume-image-check')));
  await expect(page.getByRole('status')).toHaveText('Catalog operation cancelled.');
  await expect(installed).toBeVisible();

  const altered = mkdtempSync(resolve(tmpdir(), 'hortinis-altered-pack-'));
  try {
    cpSync(pack, altered, { recursive: true });
    const path = discovery.photoPlacements.at(-1)!.path;
    const image = resolve(altered, path);
    const bytes = readFileSync(image);
    bytes[bytes.length - 1]! ^= 1;
    writeFileSync(image, bytes);
    await folder.setInputFiles(altered);
    await expect(page.getByRole('alert')).toHaveText(`SHA-256 check failed for ${path}.`, {
      timeout: 30_000,
    });
    await expect(installed).toBeVisible();
  } finally {
    rmSync(altered, { recursive: true, force: true });
  }

  await waitForOfflineShell(page);
  await context.setOffline(true);
  const response = await page.reload();
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(installed).toBeVisible();
  await subject.selectOption(tomato);
  await expect(page.getByRole('heading', { name: 'Gardener’s Delight' })).toBeVisible();
  const exact = photos.locator('figure').filter({ hasText: 'Andy / Andrew Fogg' });
  await expect(exact.getByRole('link', { name: 'Photo source' })).toHaveAttribute(
    'href',
    'https://commons.wikimedia.org/w/index.php?title=File:Tomatoes_(66458067).jpg&oldid=898404643',
  );
  await expect(exact.locator('dd')).toHaveText([
    'Gardener’s Delight',
    'Gardener’s Delight',
    'Andy / Andrew Fogg',
    'CC BY 2.0',
  ]);
  await expect(exact.getByText('Crop fallback', { exact: true })).toHaveCount(0);
  await expectDecoded(exact.getByRole('img', { name: 'Gardener’s Delight' }));

  for (const [id, count] of photosBySubject) {
    await subject.selectOption(id);
    const images = photos.getByRole('img');
    await expect(images).toHaveCount(count);
    for (const image of await images.all()) {
      await expectDecoded(image);
    }
  }
  await subject.selectOption(lettuce);
  await page.getByRole('radio', { name: 'Français' }).click();
  await expect(
    page.getByText('Sujet photographié (libellé propre à la révision)').first(),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: 'Green Oak Leaf' })).toBeVisible();
  expect(externalRequests).toEqual([]);
});

test('keeps the 2026.11.27 yield and spacing review with its internal snapshot', async ({
  page,
  context,
}) => {
  test.skip(
    !yieldSpacingPreview || !discoveryPreview,
    'The yield and spacing and discovery release directories are required.',
  );
  test.setTimeout(120_000);
  await openPreview(page);

  const imported = page.getByRole('status').getByText('Catalog preview imported.');
  const review = page.getByRole('region', { name: reviewName });
  const scope = review.getByLabel('Browse review scopes without a catalog subject');
  const subject = page.getByLabel('Browse subjects');
  const approvedYield = review.getByRole('article').filter({ hasText: '3.1–5 kg/m²' });
  const pendingSpacing = review.getByRole('article').filter({ hasText: '150–200 cm' });

  await importDirectory(page, resolve(yieldSpacingPreview!, 'catalog'));
  await expect(imported).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Version 2026.11.27 · Schema 1.0.0 · 163 subjects')).toBeVisible();
  await expect(review).toContainText(
    '80 packet revisions across 79 plant reviews · 233 recommendations · 43 curator approved · 190 pending',
  );
  await subject.selectOption('c4-plant-concepts-e84088d8ceb6209f515658e8b0c08cf2');
  await expect(approvedYield).toHaveCount(1);
  await expect(approvedYield.getByText('Curator approved on 2026-11-27')).toBeVisible();
  await expect(approvedYield.getByText(/3.1–5 kg\/m².*crop-cycle/)).toBeVisible();
  await expect(review.getByText('Longum-type hot pepper', { exact: true })).toHaveCount(0);

  await subject.selectOption('c4-plant-concepts-c8d70ffccea88253985aec3bb24fbbeb');
  await expect(
    pendingSpacing.getByText('Pending proposal · awaiting curator approval'),
  ).toBeVisible();
  await expect(
    pendingSpacing.getByText(/within-row 150–200 cm × between-row 300–400 cm/),
  ).toBeVisible();
  await pendingSpacing.getByText('Applicability', { exact: true }).click();
  await expect(
    pendingSpacing.getByText('outdoor trellised commercial rows', { exact: true }),
  ).toBeVisible();
  await pendingSpacing.getByText('Source records and locators').click();
  await expect(
    pendingSpacing.getByRole('link', { name: 'Petits Fruits Bio Certifiés AB' }),
  ).toBeVisible();
  await expect(pendingSpacing.getByText(/Guide \/ Mûrier .*Espacement type/)).toBeVisible();
  await expect(review.getByRole('article').filter({ hasText: 'Triple Crown' })).toHaveCount(0);

  await scope.selectOption({ label: 'Fuji (Apple)' });
  await expect(subject).toHaveValue('');
  await expect(review.getByText(/6.34–7.24 kg\/m².*production-year/)).toBeVisible();
  await expect(review.getByText('Curator approved on 2026-11-27')).toBeVisible();

  await subject.selectOption('c4-plant-concepts-9db246485c8aa7afd8c780b162ee13f5');
  await expect(scope).toHaveValue('');
  await expect(review.getByText('Deferred · no recommendation')).toBeVisible();
  await expect(review.getByRole('heading', { name: 'Final garden spacing' })).toBeVisible();

  await page
    .getByLabel('Catalog image-pack folder')
    .setInputFiles(resolve(yieldSpacingPreview!, 'image-pack'));
  await expect(page.getByText('Image pack installed for offline viewing.')).toBeVisible({
    timeout: 30_000,
  });
  await waitForOfflineShell(page);
  await context.setOffline(true);
  const response = await page.reload();
  expect(response?.fromServiceWorker()).toBe(true);
  await subject.selectOption('c4-plant-concepts-e84088d8ceb6209f515658e8b0c08cf2');
  await expect(approvedYield.getByText('Curator approved on 2026-11-27')).toBeVisible();

  await review.getByLabel('Review topic').selectOption('harvest');
  await importDirectory(page, resolve(discoveryPreview!, 'catalog'));
  await expect(imported).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Version 2026.11.26 · Schema 1.0.0 · 163 subjects')).toBeVisible();
  await expect(review).toHaveCount(0);

  await page.getByRole('button', { name: 'Restore previous preview (2026.11.27)' }).click();
  await expect(review).toBeVisible();
  await expect(review.getByLabel('Review topic')).toHaveValue('');
  await scope.selectOption({ label: 'Fuji (Apple)' });
  await expect(review.getByText(/6.34–7.24 kg\/m².*production-year/)).toBeVisible();
  await subject.selectOption('c4-plant-concepts-081fceed5689fbc6a024aac5226ec721');
  await expectDecoded(page.getByRole('img', { name: 'Green Oak Leaf' }));
  await page.getByRole('button', { name: 'Restore previous preview (2026.11.26)' }).click();
  await expect(review).toHaveCount(0);
});

test('reads the 2026.11.28 growing guidance review beside the admitted catalog', async ({
  page,
  context,
}) => {
  test.skip(!guidancePreview, 'The 2026.11.28 internal preview directory is required.');
  test.setTimeout(180_000);
  await openPreview(page);

  const review = page.getByRole('region', { name: reviewName });
  const subject = page.getByLabel('Browse subjects');
  const topic = review.getByLabel('Review topic');
  const claim = (text: string) => review.getByRole('article').filter({ hasText: text });
  const hotPepper = 'c4-plant-concepts-e84088d8ceb6209f515658e8b0c08cf2';
  const approvedYield = claim('3.1–5 kg/m²');
  const hardening = claim(
    'Move hardening seedlings to shelter if night air is expected below 55 °F.',
  );

  await importDirectory(page, resolve(guidancePreview!, 'catalog'));
  await expect(page.getByRole('status').getByText('Catalog preview imported.')).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText('Version 2026.11.28 · Schema 1.0.0 · 163 subjects')).toBeVisible();
  await expect(review).toContainText(
    '207 packet revisions across 104 plant reviews · 674 recommendations · 43 curator approved · 631 pending',
  );

  // Earlier curator-approved yield and a pending temperature proposal on the same crop.
  await subject.selectOption(hotPepper);
  await expect(
    review.getByText(
      'Curator approval recorded for packet revision 3 on 2026-11-27 · 4 approved claims in this packet',
    ),
  ).toBeVisible();
  await expect(
    approvedYield.getByText('Curator approved on 2026-11-27 for packet revision 3'),
  ).toBeVisible();
  await expect(approvedYield.getByText(/3\.1–5 kg\/m².*timeBasis: crop-cycle/)).toBeVisible();
  await expect(hardening.getByText('Pending proposal · awaiting curator approval')).toBeVisible();
  await expect(
    hardening.getByText(/move-to-shelter.*< 55°F.*medium: air.*timeBasis: nighttime/),
  ).toBeVisible();
  await expect(hardening.getByText('Hot pepper (generic)')).toBeVisible();
  await hardening.getByText('Applicability', { exact: true }).click();
  await expect(hardening.getByText('Minnesota, USA', { exact: true })).toBeVisible();
  await expect(hardening.getByText(/temperature_guidance · planned/)).toBeVisible();
  await hardening.getByText('Source records and locators').click();
  await expect(
    hardening.getByRole('link', { name: 'Growing peppers in home gardens' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Facts and rule parameters' })).toBeVisible();

  await topic.selectOption({ label: 'Temperature' });
  await expect(approvedYield).toHaveCount(0);
  await expect(claim('Transplants may be frost-damaged.').first()).toBeVisible();
  await topic.selectOption('');

  // Cultivar-specific establishment proposal on an admitted cultivar.
  await subject.selectOption('c4-cultivars-8cb4d30c1cb460f137f8530d7a0d0d65');
  const butternut = claim('Start seed 3–4 weeks before the last frost');
  await expect(
    butternut.getByText('Waltham Butternut (cultivar · within Butternut squash)'),
  ).toBeVisible();
  await expect(butternut.getByText('Pending proposal · awaiting curator approval')).toBeVisible();
  await expect(butternut.getByText(/70–85°F/).first()).toBeVisible();

  // Earlier approved spacing and a later pending sowing route for a named chilli.
  await subject.selectOption('c4-cultivars-fd085c49163c9332265ac501e5b2a18e');
  const spacing = claim('within-row 50 cm × between-row 50 cm');
  await expect(
    spacing.getByText('Curator approved on 2026-11-27 for packet revision 3'),
  ).toBeVisible();
  const sowing = claim('Sow in individual pots in February–March');
  await expect(sowing.getByText('Pending proposal · awaiting curator approval')).toBeVisible();
  await expect(sowing.getByText(/Feb, Mar/).first()).toBeVisible();

  // Review-local cultivar scope without a catalog subject.
  await review.getByLabel('Browse review scopes without a catalog subject').selectOption({
    label: 'Triple Crown (Garden blackberry)',
  });
  const freeze = claim('Triple Crown internal floral temperature and freeze injury');
  await expect(freeze.getByText('Triple Crown (cultivar · review-local scope)')).toBeVisible();
  await expect(freeze.getByRole('listitem').first()).toContainText('allKilledBelow: 27°F, 27.5°F');

  await page
    .getByLabel('Catalog image-pack folder')
    .setInputFiles(resolve(guidancePreview!, 'image-pack'));
  await expect(page.getByText('Image pack installed for offline viewing.')).toBeVisible({
    timeout: 30_000,
  });
  await waitForOfflineShell(page);
  await context.setOffline(true);
  const response = await page.reload();
  expect(response?.fromServiceWorker()).toBe(true);
  await page.getByRole('radio', { name: 'Français' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

  const frenchReview = page.getByRole('region', {
    name: 'Révision des rendements, espacements, températures et de l’implantation',
  });
  await expect(frenchReview).toContainText(
    '207 révisions de dossiers pour 104 plantes révisées · 674 recommandations · 43 approuvées · 631 en attente',
  );
  await page.getByLabel('Parcourir les fiches').selectOption(hotPepper);
  const frenchYield = frenchReview.getByRole('article').filter({ hasText: '3,1–5 kg/m²' });
  await expect(
    frenchYield.getByText('Approbation éditoriale du 2026-11-27 pour la révision 3 du dossier'),
  ).toBeVisible();
  const frenchHardening = frenchReview.getByRole('article').filter({
    hasText: 'Move hardening seedlings to shelter',
  });
  await expect(frenchHardening.getByText('Proposition en attente d’approbation')).toBeVisible();
  await expect(frenchHardening.getByText(/< 55\s°F/)).toBeVisible();
  await page
    .getByLabel('Parcourir les fiches')
    .selectOption('c4-plant-concepts-081fceed5689fbc6a024aac5226ec721');
  await expectDecoded(page.getByRole('img', { name: 'Green Oak Leaf' }));
});

test('imports the November 30 facts and decodes the installed image pack offline', async ({
  page,
  context,
}) => {
  test.skip(!november30Preview, 'The November 30 catalog preview directory is required.');
  test.setTimeout(120_000);
  const catalog = resolve(november30Preview!, 'catalog');
  const pack = resolve(november30Preview!, 'image-pack');
  await openPreview(page);
  await importDirectory(page, catalog, [resolve(pack, 'image-pack.json')]);
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 30_000,
  });
  await expect(
    page.getByText('Version 2026.11.30-internal-r2 · Schema 1.0.0 · 163 subjects'),
  ).toBeVisible();

  await page.getByLabel('Catalog image-pack folder').setInputFiles(pack);
  const installed = page.getByText('Image pack installed for offline viewing.');
  await expect(installed).toBeVisible({ timeout: 30_000 });
  await waitForOfflineShell(page);
  await context.setOffline(true);
  expect((await page.reload())?.fromServiceWorker()).toBe(true);
  await expect(installed).toBeVisible();

  const subject = page.getByLabel('Browse subjects');
  const facts = [
    {
      subjectId: 'c4-plant-concepts-cdf4696b9ed7c40d84078de68bab96b5',
      id: 'c4-assertions-5e6211aa5faae05978570242370e606b',
      sourceSetting: 'commercial vegetable nursery, France',
      durations: [
        { minimum: 7, maximum: 10, unit: 'wk' },
        { minimum: 10, maximum: 18, unit: 'd' },
      ],
    },
    {
      subjectId: 'c4-plant-concepts-34265e1376c7352d88fd60abad80462c',
      id: 'c4-assertions-b3271f6abe35274207b1a4b4bc7562e2',
      sourceSetting: 'nursery seedlings, Switzerland',
      durations: [{ amount: 4, unit: 'wk' }],
    },
    {
      subjectId: 'c4-plant-concepts-78c281bafcdc7daa9191747683f8f605',
      id: 'c4-assertions-babb737717575c53947724c016130ae7',
      sourceSetting: 'indoor forcing of potted bulbs, Wisconsin, USA',
      durations: [{ minimum: 15, maximum: 17, unit: 'wk' }],
    },
    {
      subjectId: 'c4-plant-concepts-78c281bafcdc7daa9191747683f8f605',
      id: 'c4-assertions-e7d445eb4e7b5dcbbf5cd6d051393bbc',
      sourceSetting: 'indoor forcing of potted bulbs, Wisconsin, USA',
      durations: [
        { minimum: 3, maximum: 5, unit: 'wk' },
        { amount: 3, approximate: true, unit: 'wk' },
      ],
    },
  ];
  for (const { subjectId, id, sourceSetting, durations } of facts) {
    await subject.selectOption(subjectId);
    const fact = page.getByRole('article').filter({
      has: page.getByRole('heading', { name: 'establishment_guidance', exact: true }),
      hasText: id,
    });
    const value = JSON.parse(await fact.locator(':scope > pre').innerText()) as {
      sourceSetting: string;
      series: { steps: { duration?: unknown }[] }[];
    };
    expect(value.sourceSetting).toBe(sourceSetting);
    expect(
      value.series.flatMap(({ steps }) =>
        steps.flatMap(({ duration }) => (duration ? [duration] : [])),
      ),
    ).toEqual(durations);
  }

  const { photoPlacements } = JSON.parse(
    readFileSync(resolve(catalog, 'discovery.json'), 'utf8'),
  ) as {
    photoPlacements: { path: string; subject: { id: string } }[];
  };
  expect(photoPlacements).toHaveLength(163);
  expect(new Set(photoPlacements.map(({ path }) => path)).size).toBe(136);
  const photosBySubject = new Map<string, number>();
  for (const {
    subject: { id },
  } of photoPlacements) {
    photosBySubject.set(id, (photosBySubject.get(id) ?? 0) + 1);
  }
  const photos = page.getByRole('region', { name: 'Photos' });
  for (const [id, count] of photosBySubject) {
    await subject.selectOption(id);
    const images = photos.getByRole('img');
    await expect(images).toHaveCount(count);
    for (const image of await images.all()) {
      await expectDecoded(image);
    }
  }
});

test('imports the December 1 facts and decodes the installed image pack offline', async ({
  page,
  context,
}) => {
  test.skip(!december1Preview, 'The December 1 catalog preview directory is required.');
  test.setTimeout(120_000);
  const catalog = resolve(december1Preview!, 'catalog');
  const pack = resolve(december1Preview!, 'image-pack');
  await openPreview(page);
  await importDirectory(page, catalog, [resolve(pack, 'image-pack.json')]);
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 30_000,
  });
  await expect(
    page.getByText('Version 2026.12.1-internal · Schema 1.0.0 · 179 subjects'),
  ).toBeVisible();

  await page.getByLabel('Catalog image-pack folder').setInputFiles(pack);
  const installed = page.getByText('Image pack installed for offline viewing.');
  await expect(installed).toBeVisible({ timeout: 30_000 });
  await waitForOfflineShell(page);
  await context.setOffline(true);
  expect((await page.reload())?.fromServiceWorker()).toBe(true);
  await expect(installed).toBeVisible();

  const subject = page.getByLabel('Browse subjects');
  const records = new Map(
    gunzipSync(readFileSync(resolve(catalog, 'plant-fact-0000.jsonl.gz')))
      .toString('utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const record = JSON.parse(line) as {
          id: string;
          predicate: string;
          subject: { id: string };
          value: { applicability?: string; applicabilityPath?: string[] };
        };
        return [record.id, record];
      }),
  );
  const addedFacts = [
    // Black Mission (cultivar)
    'c4-assertions-f6f73e7fc1fffdfec86289d86c360df4',
    // Zonal bedding (growing type)
    'c4-assertions-59e9475cfc38453f9e885388da5b8efe',
    // Japanese-type aubergine (growing type)
    'c4-assertions-2ec29bd0f0da87b7d15171210b92eeaa',
    // Hardy pond waterlilies (growing type)
    'c4-assertions-b41a6e3e9370de8bd20538a83625d274',
    // Bartlett (cultivar)
    'c4-assertions-524899d85ee12cfb2afa6c700e3f9afb',
  ];
  for (const id of addedFacts) {
    const record = records.get(id)!;
    await subject.selectOption(record.subject.id);
    const fact = page.getByRole('article').filter({
      has: page.getByRole('heading', { name: record.predicate, exact: true }),
      hasText: id,
    });
    await expect(fact.locator(':scope > p').first()).toContainText(`· active · ${id}`);
    const shown = JSON.parse(await fact.locator(':scope > pre').innerText()) as typeof record.value;
    expect(shown.applicabilityPath ?? shown.applicability).toEqual(
      record.value.applicabilityPath ?? record.value.applicability,
    );
    const raw = await fact
      .locator('details:has(> summary:text-is("Raw catalog data")) > pre')
      .first()
      .textContent();
    expect(JSON.parse(raw!)).toEqual(record);
  }

  const establishmentFacts = [
    {
      subjectId: 'c4-plant-concepts-cdf4696b9ed7c40d84078de68bab96b5',
      id: 'c4-assertions-5e6211aa5faae05978570242370e606b',
      sourceSetting: 'commercial vegetable nursery, France',
      durations: [
        { minimum: 7, maximum: 10, unit: 'wk' },
        { minimum: 10, maximum: 18, unit: 'd' },
      ],
    },
    {
      subjectId: 'c4-plant-concepts-34265e1376c7352d88fd60abad80462c',
      id: 'c4-assertions-b3271f6abe35274207b1a4b4bc7562e2',
      sourceSetting: 'nursery seedlings, Switzerland',
      durations: [{ amount: 4, unit: 'wk' }],
    },
    {
      subjectId: 'c4-plant-concepts-78c281bafcdc7daa9191747683f8f605',
      id: 'c4-assertions-babb737717575c53947724c016130ae7',
      sourceSetting: 'indoor forcing of potted bulbs, Wisconsin, USA',
      durations: [{ minimum: 15, maximum: 17, unit: 'wk' }],
    },
    {
      subjectId: 'c4-plant-concepts-78c281bafcdc7daa9191747683f8f605',
      id: 'c4-assertions-e7d445eb4e7b5dcbbf5cd6d051393bbc',
      sourceSetting: 'indoor forcing of potted bulbs, Wisconsin, USA',
      durations: [
        { minimum: 3, maximum: 5, unit: 'wk' },
        { amount: 3, approximate: true, unit: 'wk' },
      ],
    },
  ];
  for (const { subjectId, id, sourceSetting, durations } of establishmentFacts) {
    await subject.selectOption(subjectId);
    const fact = page.getByRole('article').filter({
      has: page.getByRole('heading', { name: 'establishment_guidance', exact: true }),
      hasText: id,
    });
    const value = JSON.parse(await fact.locator(':scope > pre').innerText()) as {
      sourceSetting: string;
      series: { steps: { duration?: unknown }[] }[];
    };
    expect(value.sourceSetting).toBe(sourceSetting);
    expect(
      value.series.flatMap(({ steps }) =>
        steps.flatMap(({ duration }) => (duration ? [duration] : [])),
      ),
    ).toEqual(durations);
  }

  const { photoPlacements } = JSON.parse(
    readFileSync(resolve(catalog, 'discovery.json'), 'utf8'),
  ) as {
    photoPlacements: { path: string; subject: { id: string } }[];
  };
  expect(photoPlacements).toHaveLength(163);
  expect(new Set(photoPlacements.map(({ path }) => path)).size).toBe(136);
  const photosBySubject = new Map<string, number>();
  for (const {
    subject: { id },
  } of photoPlacements) {
    photosBySubject.set(id, (photosBySubject.get(id) ?? 0) + 1);
  }
  const photos = page.getByRole('region', { name: 'Photos' });
  for (const [id, count] of photosBySubject) {
    await subject.selectOption(id);
    const images = photos.getByRole('img');
    await expect(images).toHaveCount(count);
    for (const image of await images.all()) {
      await expectDecoded(image);
    }
  }
});

async function expectDecoded(image: Locator): Promise<void> {
  await expect(image).toHaveAttribute('src', /^blob:/);
  await image.evaluate((element: HTMLImageElement) => element.decode());
}

async function waitForOfflineShell(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  // A controller alone does not mean the shell is cached: wait for every prefetched file.
  await page.waitForFunction(async () => {
    const manifest = (await (await fetch('/ngsw.json')).json()) as {
      assetGroups: { name: string; urls: string[] }[];
    };
    const urls = manifest.assetGroups.find(({ name }) => name === 'app')?.urls ?? [];
    const cacheName = (await caches.keys()).find((name) => name.includes(':assets:app:cache'));
    if (!cacheName) {
      return false;
    }
    const cache = await caches.open(cacheName);
    const cached = new Set((await cache.keys()).map(({ url }) => new URL(url).pathname));
    return urls.length > 0 && urls.every((url) => cached.has(url));
  });
}

async function importDirectory(
  page: Page,
  directory: string,
  extraFiles: readonly string[] = [],
): Promise<void> {
  const manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8')) as {
    requiredArtifacts: { path: string }[];
    optionalArtifacts: { path: string }[];
  };
  const paths = ['manifest.json', ...manifest.requiredArtifacts.map(({ path }) => path)];
  for (const { path } of manifest.optionalArtifacts) {
    if (existsSync(resolve(directory, path))) {
      paths.push(path);
    }
  }

  await page
    .getByLabel('Catalog preview files')
    .setInputFiles([...paths.map((path) => resolve(directory, path)), ...extraFiles]);
}

async function openPreview(page: Page): Promise<void> {
  // There is no first-run setup: the desktop sidebar always links to the preview.
  await page.goto('/');
  await page.getByRole('link', { name: 'Internal catalog preview' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Internal catalog preview' }),
  ).toBeFocused();
}

async function importFixture(page: Page, version: string, bilingual = false): Promise<void> {
  await page.getByLabel('Catalog preview files').setInputFiles(
    [...previewFixture({ version, bilingual })].map(([name, buffer]) => ({
      name,
      buffer,
      mimeType: name.endsWith('.gz') ? 'application/gzip' : 'application/json',
    })),
  );
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.');
  await expect(page.getByText(`Version ${version} · Schema 1.0.0 · 3 subjects`)).toBeVisible();
}
