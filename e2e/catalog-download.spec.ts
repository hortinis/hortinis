import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { type FixtureOptions } from '../test/catalog-preview-fixture';
import { serverFixture } from '../test/catalog-server-fixture';
import {
  addSpace,
  createGarden,
  expectNoClippedText,
  expectNoHorizontalScroll,
  navigation,
  openFold,
  phone,
  waitForServiceWorker,
} from './helpers';

const strip = (page: Page) => page.getByRole('region', { name: /^(Notice|Message)$/ });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });

/**
 * The catalog beside the app. `context.route` also answers what the service worker requests,
 * which `page.route` misses.
 */
class CatalogServer {
  private files = new Map<string, Buffer>();
  private held: { path: RegExp; until: Promise<void> } | undefined;
  private broken: RegExp | undefined;

  static async start(context: BrowserContext, options: FixtureOptions): Promise<CatalogServer> {
    const server = new CatalogServer();
    server.publish(options);
    await context.route(
      (url) => url.pathname.startsWith('/catalog/'),
      async (route) => {
        const path = new URL(route.request().url()).pathname.slice('/catalog/'.length);
        if (server.held?.path.test(path)) {
          await server.held.until;
        }
        const body = server.files.get(path);
        // The page may have stopped the download meanwhile.
        await (
          server.broken?.test(path)
            ? route.abort('connectionfailed')
            : body
              ? route.fulfill({ body, contentType: 'application/octet-stream' })
              : route.fulfill({ status: 404 })
        ).catch(() => undefined);
      },
    );
    return server;
  }

  publish(options: FixtureOptions): void {
    this.files = serverFixture(options);
  }

  /** Keeps the matching files back until the returned function is called. */
  hold(path: RegExp): () => void {
    let free: () => void = () => undefined;
    const held = { path, until: new Promise<void>((resolve) => (free = resolve)) };
    this.held = held;
    return () => {
      if (this.held === held) {
        this.held = undefined;
      }
      free();
    };
  }

  fail(path: RegExp | undefined): void {
    this.broken = path;
  }
}

test('downloads the catalog on a new phone, then uses a crop of it offline', async ({
  page,
  context,
}) => {
  // Caching the app shell for offline use can take 30 seconds or more.
  test.setTimeout(90_000);
  const server = await CatalogServer.start(context, { gardenChecks: true });
  await page.setViewportSize(phone);
  await page.goto('/');
  await expect(strip(page)).toContainText('Plant catalog');
  await expect(strip(page)).toContainText('with photos');
  const menu = await navigation(page);
  await expect(menu.getByRole('link', { name: 'Plant catalog' })).toContainText('Not installed');
  await menu.getByRole('button', { name: 'Close' }).click();

  const releaseData = server.hold(/^plant-fact/);
  // The second tap of a double tap falls on Details, and does nothing.
  await strip(page).getByRole('button', { name: 'Download' }).dblclick();
  await expect(strip(page).getByRole('progressbar', { name: 'Plant data' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeVisible();
  // The download goes on from page to page and while the gardener works.
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }).last(), 'Home');
  await addSpace(page, 'North bed');
  await page.getByRole('link', { name: 'Tasks' }).click();
  await expect(strip(page).getByRole('progressbar', { name: 'Plant data' })).toBeVisible();

  const releasePhotos = server.hold(/^images/);
  releaseData();
  await expect(strip(page).getByRole('progressbar', { name: 'Photos' })).toBeVisible();
  await strip(page).getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plant catalog' })).toBeFocused();
  await expect(strip(page)).toBeHidden();
  await expect(
    page.getByText('The plant catalog is ready. Photos are still downloading.').last(),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Garden walk' }).click();
  await expect(strip(page).getByRole('progressbar', { name: 'Photos' })).toBeVisible();
  releasePhotos();
  await expect(strip(page)).toContainText('Plant catalog ready');
  await strip(page).getByRole('button', { name: 'Close: Plant catalog ready' }).click();
  await expect(strip(page)).toBeHidden();

  await waitForServiceWorker(page);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const add = page.getByRole('dialog', { name: 'Add a planting' });
  await expect(add).toBeFocused();
  await add.getByLabel('Crop').fill('check');
  await page
    .getByRole('option', { name: /^Check crop/ })
    .first()
    .click();
  await add.getByRole('radio', { name: 'Sown', exact: true }).click();
  await add.getByRole('button', { name: 'Add planting' }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole('main').getByText('Check crop').first()).toBeVisible();

  // The photos came with it.
  await page.goto('/catalog-preview');
  await openFold(page, 'Browse the catalog');
  await page.getByLabel('Browse subjects').selectOption('plant');
  const photo = page.getByRole('region', { name: 'Photos' }).getByRole('img');
  await photo.evaluate((element: HTMLImageElement) => element.decode());
});

test('replaces the catalog with a new release, then restores the one before', async ({
  page,
  context,
}) => {
  const server = await CatalogServer.start(context, { version: '1.0.0' });
  await page.goto('/catalog-preview');
  await page.getByRole('button', { name: /^Download the plant catalog/ }).click();
  await expect(heading(page, 'Plant catalog ready')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  server.publish({ version: '2.0.0' });
  await page.goto('/gardens');
  await expect(strip(page)).toContainText('New plant catalog');
  // A closed offer stays in the menu and on the page.
  await strip(page).getByRole('button', { name: 'Close: New plant catalog' }).click();
  await page.reload();
  const entry = page.locator('mat-sidenav').getByRole('link', { name: 'Plant catalog' });
  await expect(entry).toContainText('New catalog available');
  await expect(strip(page)).toBeHidden();
  await entry.click();
  await page.getByRole('button', { name: /^Download and replace/ }).click();

  const device = page.locator('.card').filter({ has: heading(page, 'On this device') });
  await expect(device).toContainText(/In use\s*2\.0\.0/);
  await expect(heading(page, 'Plant catalog ready')).toBeVisible();
  await expect(device).toContainText(/Previous\s*1\.0\.0/);
  await device.getByRole('button', { name: 'Restore the previous catalog' }).click();
  await expect(page.getByRole('status')).toHaveText('Previous catalog preview restored.');
  await expect(device).toContainText(/In use\s*1\.0\.0/);
  await expect(device).toContainText(/Previous\s*2\.0\.0/);

  // Neither of the two is offered again.
  await page.reload();
  await expect(device).toBeVisible();
  await expect(page.getByRole('button', { name: /^Download/ })).toBeHidden();
  await expect(entry).not.toContainText('New catalog available');
});

test('keeps the plant data when the photos fail, and tries again after a failure', async ({
  page,
  context,
}) => {
  const server = await CatalogServer.start(context, {});
  server.fail(/^plant-fact/);
  await page.setViewportSize(phone);
  await page.goto('/gardens');
  await strip(page).getByRole('button', { name: 'Download' }).click();
  await expect(strip(page)).toContainText('Catalog not downloaded');
  await expect(strip(page)).toContainText('Could not reach the server.');

  server.fail(/^images/);
  await strip(page).getByRole('button', { name: 'Try again' }).click();
  await expect(strip(page)).toContainText('Photos not downloaded');
  await strip(page).getByRole('button', { name: 'Close: Photos not downloaded' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  server.fail(undefined);
  await (await navigation(page)).getByRole('link', { name: 'Plant catalog' }).click();
  await expect(heading(page, 'Photos not downloaded')).toBeVisible();
  await page.getByRole('button', { name: 'Download photos' }).click();
  await expect(heading(page, 'Plant catalog ready')).toBeVisible();
});

test('stops a download and leaves the device without a catalog', async ({ page, context }) => {
  const server = await CatalogServer.start(context, {});
  await page.goto('/catalog-preview');
  server.hold(/^plant-fact/);
  await page.getByRole('button', { name: /^Download the plant catalog/ }).click();
  await openFold(page, 'Import from files');
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeDisabled();
  // Stop does nothing just after the start, where a double tap would fall on it.
  await expect(async () => {
    await page.getByRole('button', { name: 'Stop' }).click({ timeout: 500 });
    await expect(heading(page, 'Download stopped')).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(page.getByText('No catalog was installed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeEnabled();
});

test.describe('in French at 320 px', () => {
  test.use({ locale: 'fr-FR', viewport: { width: 320, height: 640 } });

  test('fits the strip and the page in each state', async ({ page, context }) => {
    const server = await CatalogServer.start(context, { version: '1.0.0' });
    /** The title of the strip ends before its button. */
    const stripFits = async () => {
      const overlap = await strip(page).evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element.querySelector('strong')!);
        const button = element.querySelector('.action')!.getBoundingClientRect();
        return range.getBoundingClientRect().right - button.left;
      });
      expect(overlap, 'the title stays clear of the button').toBeLessThanOrEqual(0);
    };
    const fits = async () => {
      await expectNoHorizontalScroll(page);
      await expectNoClippedText(page.locator('mat-sidenav-content'));
    };
    await page.goto('/gardens');
    await expect(strip(page)).toContainText('avec photos');
    await fits();
    const free = server.hold(/^plant-fact/);
    await strip(page).getByRole('button', { name: 'Télécharger' }).click();
    await expect(strip(page).getByRole('progressbar')).toBeVisible();
    await fits();
    await expect(async () => {
      await strip(page).getByRole('button', { name: 'Détails' }).click({ timeout: 500 });
      await expect(heading(page, 'Téléchargement du catalogue de plantes')).toBeVisible({
        timeout: 500,
      });
    }).toPass();
    await fits();
    server.fail(/^images/);
    free();
    await expect(heading(page, 'Photos non téléchargées')).toBeVisible();
    await fits();

    // The photos fail again once another page shows.
    const failPhotos = server.hold(/^images/);
    await page.getByRole('button', { name: 'Télécharger les photos' }).click();
    await page.getByRole('link', { name: 'Tâches' }).click();
    await expect(strip(page).getByRole('progressbar', { name: 'Photos' })).toBeVisible();
    failPhotos();
    await expect(strip(page)).toContainText('Photos non téléchargées');
    await fits();
    await stripFits();

    server.publish({ version: '2.0.0' });
    await page.goto('/gardens');
    await expect(strip(page)).toContainText('Nouveau catalogue');
    await fits();
    await stripFits();
    server.fail(/^plant-fact/);
    await strip(page).getByRole('button', { name: 'Télécharger' }).click();
    await expect(strip(page)).toContainText('Impossible de joindre le serveur.');
    await fits();
    await page.goto('/catalog-preview');
    await expect(heading(page, 'Nouveau catalogue disponible')).toBeVisible();
    await openFold(page, 'Importer depuis des fichiers');
    await openFold(page, 'Parcourir le catalogue');
    await expect(page.getByLabel('Parcourir les fiches')).toBeVisible();
    await fits();
  });
});
