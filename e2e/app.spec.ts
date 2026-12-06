import { expect, test } from '@playwright/test';

test('opens Garden walk as the start page', async ({ page }) => {
  const response = await page.goto('/');

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('Hortinis');
  await expect(page).toHaveURL(/\/walk$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Create your first garden' })).toBeVisible();
});

test('sends unknown paths to Garden walk', async ({ page }) => {
  await page.goto('/schedule');

  await expect(page).toHaveURL(/\/walk$/);
});

test('opens Tasks and Activity history without a garden', async ({ page }) => {
  await page.goto('/tasks');
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Create your first garden' })).toBeVisible();

  await page.goto('/history/unknown-garden');
  await expect(page).toHaveURL(/\/history$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Activity history' })).toBeVisible();
});

test('reloads the application shell offline after the service worker caches it', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Hortinis');

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.waitForFunction(async () => {
    const appCacheName = (await caches.keys()).find((name) => name.includes(':assets:app:cache'));
    if (!appCacheName) {
      return false;
    }

    const appCache = await caches.open(appCacheName);
    const cachedPaths = (await appCache.keys()).map((request) => new URL(request.url).pathname);
    return (
      cachedPaths.includes('/index.html') &&
      cachedPaths.some((path) => path.endsWith('.js')) &&
      cachedPaths.includes('/icons/navigation/walk.svg')
    );
  });

  await context.setOffline(true);
  try {
    const response = await page.reload();

    expect(response?.status()).toBe(200);
    expect(response?.fromServiceWorker()).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test.describe('French browser preference', () => {
  test.use({ locale: 'fr-FR' });

  test('uses French on first launch and remembers an explicit English choice', async ({ page }) => {
    await page.goto('/gardens');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await page.getByRole('button', { name: 'Créer un jardin' }).click();
    const garden = page.getByRole('dialog');
    await expect(garden).toHaveAccessibleName('Créer un jardin');
    await expect(garden.getByRole('textbox')).toHaveValue('Mon jardin');
    await garden.getByRole('button', { name: 'Annuler' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Langue' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Français' })).toBeChecked();
    await page.getByRole('radio', { name: 'English' }).click();
    await expect(page.getByRole('heading', { name: 'Gardens' })).toBeVisible();
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Internal catalog preview' })).toBeVisible();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('radio', { name: 'English' })).toBeChecked();
  });
});
