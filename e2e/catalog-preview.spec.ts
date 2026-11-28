import { expect, test, type Locator, type Page } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { previewFixture } from '../test/catalog-preview-fixture';

const bilingualPreview = process.env['HORTINIS_BILINGUAL_CATALOG_PREVIEW_DIR'];
const discoveryPreview = process.env['HORTINIS_DISCOVERY_CATALOG_PREVIEW_DIR'];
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
  const language = page.getByLabel('Language');
  await language.selectOption('fr');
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
  await expect(page.getByLabel('Langue')).toHaveValue('fr');
  await expect(page.getByRole('heading', { name: 'Aperçu interne du catalogue' })).toBeVisible();
  await subject.selectOption('plant');
  await expect(display).toContainText('French display text');
  await page.getByLabel('Langue').selectOption('en');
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
  await page.getByLabel('Language').selectOption('fr');
  await expect(subject).toHaveValue(selected);
  await expect(page.getByRole('heading', { name: 'Fraisier cultivé' })).toBeVisible();
  await expect(displayedValues.filter({ hasText: 'Gel de courte durée' }).first()).toBeVisible();
  await page.getByLabel('Langue').selectOption('en');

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
  await page.getByLabel('Language').selectOption('fr');
  await expect(
    page.getByText('Sujet photographié (libellé propre à la révision)').first(),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: 'Green Oak Leaf' })).toBeVisible();
  expect(externalRequests).toEqual([]);
});

async function expectDecoded(image: Locator): Promise<void> {
  await expect(image).toHaveAttribute('src', /^blob:/);
  await image.evaluate((element: HTMLImageElement) => element.decode());
}

async function waitForOfflineShell(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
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
  await page.goto('/');
  const preview = page.getByRole('link', { name: 'Internal catalog preview' });
  const setup = page.getByRole('button', { name: 'New garden' });
  await expect(preview.or(setup)).toBeVisible();
  if (await setup.isVisible()) {
    await setup.click();
    await page.getByRole('textbox').fill('Playwright preview test garden');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
  }
  await preview.click();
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
