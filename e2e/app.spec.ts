import { expect, test } from '@playwright/test';

test('loads the application shell', async ({ page }) => {
  const response = await page.goto('/');

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('Hortinis');
  await expect(page.getByRole('heading', { level: 1, name: /Hortinis/ })).toBeVisible();
});

test('keeps navigation labels inside their buttons on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');

  async function expectLabelsToFit(labels: string[]): Promise<void> {
    const toolbar = page.locator('mat-toolbar');
    for (const label of labels) {
      const button = toolbar.getByRole('button', { name: label, exact: true });
      const text = button.getByText(label, { exact: true });
      await expect(text).toBeVisible();
      const fits = await text.evaluate((element) => {
        const bounds = element.closest('button')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        return [...range.getClientRects()].every(
          (line) => line.left >= bounds.left && line.right <= bounds.right,
        );
      });
      expect(fits, `${label} should fit within its button`).toBe(true);
    }
  }

  await expectLabelsToFit(['Home', 'Garden', 'Add a note', 'Schedule', 'Diary']);
  await page.getByLabel('Language').selectOption('fr');
  await expectLabelsToFit(['Accueil', 'Jardin', 'Noter', 'Planifier', 'Journal']);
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
    return cachedPaths.includes('/index.html') && cachedPaths.some((path) => path.endsWith('.js'));
  });

  await context.setOffline(true);
  try {
    const response = await page.reload();

    expect(response?.status()).toBe(200);
    expect(response?.fromServiceWorker()).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: /Hortinis/ })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test.describe('French browser preference', () => {
  test.use({ locale: 'fr-FR' });

  test('uses French on first launch and remembers an explicit English choice', async ({ page }) => {
    await page.goto('/configure');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await page.getByRole('button', { name: 'Nouveau jardin' }).click();
    const garden = page.getByRole('dialog');
    await expect(garden).toHaveAccessibleName('Créer un jardin');
    await expect(garden.getByRole('textbox')).toHaveValue('Mon jardin');
    await garden.getByRole('button', { name: 'Annuler' }).click();
    const language = page.getByLabel('Langue');
    await expect(language).toHaveValue('fr');
    await language.selectOption('en');
    await expect(page.getByRole('heading', { name: 'Welcome to Hortinis' })).toBeVisible();
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Internal catalog preview' })).toBeVisible();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByLabel('Language')).toHaveValue('en');
  });
});
