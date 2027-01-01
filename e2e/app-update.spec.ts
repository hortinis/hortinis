import { expect, type Page, test } from '@playwright/test';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  addSpace,
  createGarden,
  expectNoClippedText,
  expectNoHorizontalScroll,
  navigation,
  phone,
  selectLanguage,
  spaceName,
  waitForServiceWorker,
} from './helpers';

/** Sends the event that Chrome and Edge fire when Hortinis can be installed. */
async function offerInstall(page: Page): Promise<void> {
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        document.documentElement.dataset['prompted'] = 'true';
      },
    });
    window.dispatchEvent(event);
  });
}

const strip = (page: Page) => page.getByRole('region', { name: /^(Notice|Message)$/ });

test.describe('a published version', () => {
  // Its own server and folder, so the other tests keep the build they started with.
  const port = Number(process.env['HORTINIS_E2E_PORT'] ?? 4200) + 100;
  const origin = `http://hortinis.localhost:${port}`;
  const nextHash = 'abcdef0';
  let folder: string;
  let server: ChildProcess;
  let hash: string;
  let changed: { name: string; before: string; manifest: string };

  test.beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'hortinis-update-'));
    cpSync('dist/web/browser', folder, { recursive: true });
    hash = execFileSync('git', ['log', '-1', '--format=%h'], { encoding: 'utf8' }).trim();
    const name = readdirSync(folder).find(
      (file) =>
        file.endsWith('.js') &&
        new RegExp(`\\d ${hash}`).test(readFileSync(join(folder, file), 'utf8')),
    );
    expect(name, 'the build carries the hash of the last commit').toBeDefined();
    changed = {
      name: name!,
      before: readFileSync(join(folder, name!), 'utf8'),
      manifest: readFileSync(join(folder, 'ngsw.json'), 'utf8'),
    };
    server = spawn('node', ['e2e/production-server.mjs', folder, String(port)]);
    await expect
      .poll(() =>
        fetch(`http://127.0.0.1:${port}`).then(
          ({ ok }) => ok,
          () => false,
        ),
      )
      .toBe(true);
  });

  test.afterAll(() => {
    server.kill();
    rmSync(folder, { recursive: true, force: true });
  });

  /** Publishes the build with another hash in its version line, as a new commit would. */
  function publishNext(): void {
    const text = changed.before.replaceAll(` ${hash}`, ` ${nextHash}`);
    const manifest = JSON.parse(changed.manifest) as { hashTable: Record<string, string> };
    manifest.hashTable[`/${changed.name}`] = createHash('sha1').update(text).digest('hex');
    writeFileSync(join(folder, changed.name), text);
    writeFileSync(join(folder, 'ngsw.json'), JSON.stringify(manifest));
  }

  function rollBack(): void {
    writeFileSync(join(folder, changed.name), changed.before);
    writeFileSync(join(folder, 'ngsw.json'), changed.manifest);
  }

  /** Browsers stop an idle service worker. It forgets the versions no page uses when it starts. */
  async function restartWorker(page: Page): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await cdp.detach();
  }

  /** Comes back to the app until it has found the new version, then restarts. */
  async function restartIntoNewVersion(page: Page): Promise<void> {
    await expect(async () => {
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(strip(page).getByText('New version ready')).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await strip(page).getByRole('button', { name: 'Restart' }).click();
    await expect(strip(page)).toBeHidden();
  }

  async function expectVersion(page: Page, expected: string): Promise<void> {
    await expect(page.locator('.version__text')).toContainText(`· ${expected}`);
    await expect(spaceName(page)).toHaveText('Greenhouse');
    await expect(page.getByRole('button', { name: 'Garden: Orchard' }).first()).toBeVisible();
  }

  test('updates and rolls back without losing the garden, and works offline after each', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await page.goto(origin);
    await createGarden(
      page,
      page.getByRole('button', { name: 'Create a garden' }).last(),
      'Orchard',
    );
    await addSpace(page, 'Greenhouse');
    await waitForServiceWorker(page);
    await expectVersion(page, hash);
    const url = page.url();

    for (const [publish, version] of [
      [publishNext, nextHash],
      [rollBack, hash],
    ] as const) {
      publish();
      await restartWorker(page);
      await restartIntoNewVersion(page);
      expect(page.url()).toBe(url);
      await expectVersion(page, version);

      await context.setOffline(true);
      await page.reload();
      await expectVersion(page, version);
      await context.setOffline(false);
    }
  });
});

test('installs from the strip when the browser offers it', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/gardens');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(strip(page)).toBeHidden();
  await offerInstall(page);
  await expect(strip(page).getByText('Install Hortinis')).toBeVisible();

  await strip(page).getByRole('button', { name: 'Install', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-prompted', 'true');
  await expect(strip(page)).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  // Without the browser's question, the menu shows the steps; focus then goes back to Menu.
  const menu = await navigation(page);
  await menu.getByRole('button', { name: 'Install Hortinis' }).click();
  const steps = page.getByRole('dialog', { name: 'Install from the browser menu' });
  await expect(steps.getByRole('listitem')).toHaveCount(3);
  await steps.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
});

test('keeps a closed install hint closed', async ({ page }) => {
  await page.goto('/gardens');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await offerInstall(page);
  await strip(page).getByRole('button', { name: 'Close: Install Hortinis' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await offerInstall(page);
  await expect(page.locator('mat-sidenav').getByText('Install Hortinis')).toBeVisible();
  await expect(strip(page)).toBeHidden();
});

test.describe('on an iPhone', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
    viewport: phone,
  });

  test('puts installing first, then warns that the installed app starts empty', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Install Hortinis first' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Create a garden' })).toBeHidden();
    await page.getByRole('button', { name: 'Continue in Safari' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Orchard');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Set up a space' })).toBeVisible();
    await expect(strip(page)).toBeHidden();

    await (await navigation(page)).getByRole('button', { name: 'Install Hortinis' }).click();
    await expect(page.getByRole('dialog', { name: 'Install Hortinis' })).toContainText(
      'The installed app starts empty.',
    );
  });
});

test.describe('in French at 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('fits the strip and the menu without horizontal scroll', async ({ page }) => {
    await page.goto('/gardens');
    await selectLanguage(page, 'Français');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await offerInstall(page);
    await expect(strip(page).getByText('Installer Hortinis')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoClippedText(strip(page));

    const menu = await navigation(page);
    await menu.locator('.version').scrollIntoViewIfNeeded();
    await expect(menu.locator('.version')).toContainText('Version du');
    await expectNoClippedText(menu);
    expect(
      await menu
        .locator('.mat-drawer-inner-container')
        .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBe(true);
  });
});

test('scrolls the strip with the page on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 });
  await page.goto('/catalog-preview');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await offerInstall(page);
  await expect(strip(page)).toBeInViewport();
  await page.locator('.scroll').evaluate((element) => element.scrollTo(0, 1000));
  expect((await strip(page).boundingBox())!.y).toBeLessThan(0);
  await expect(page.getByRole('button', { name: 'Menu' })).toBeInViewport();
});
