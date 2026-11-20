import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { previewFixture } from '../test/catalog-preview-fixture';

const bilingualPreview = process.env['HORTINIS_BILINGUAL_CATALOG_PREVIEW_DIR'];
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

async function waitForOfflineShell(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

async function importDirectory(page: Page, directory: string): Promise<void> {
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
    .setInputFiles(paths.map((path) => resolve(directory, path)));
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
