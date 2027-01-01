import { expect, type Page, test } from '@playwright/test';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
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
  let origin: string;
  let folder: string;
  let server: ChildProcess;
  let hash: string;
  let changed: { name: string; before: string; manifest: string };

  // Playwright reads the fixtures from the first argument, which must be a pattern.
  // eslint-disable-next-line no-empty-pattern
  test.beforeAll(async ({}, { parallelIndex }) => {
    // A port of its own for each worker, since repeated tests run side by side.
    const port = Number(process.env['HORTINIS_E2E_PORT'] ?? 4200) + 1000 + parallelIndex;
    origin = `http://hortinis.localhost:${port}`;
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
    // Only this server has this file: another one on the same port does not pass for it.
    const marker = `started-${randomUUID()}.html`;
    writeFileSync(join(folder, marker), '');
    let output = '';
    server = spawn('node', ['e2e/production-server.mjs', folder, String(port)]);
    server.stderr!.on('data', (data) => (output += String(data)));
    await expect(async () => {
      const ours = await fetch(`http://127.0.0.1:${port}/${marker}`).then(
        ({ ok }) => ok,
        () => false,
      );
      expect(ours, `the test's own server does not answer on port ${port}. ${output}`).toBe(true);
    }).toPass({ timeout: 10_000 });
  });

  test.afterAll(async () => {
    if (server.exitCode === null) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
    rmSync(folder, { recursive: true, force: true });
  });

  /** Publishes the build with another hash in its version line, as a new commit would. */
  function publish(next: string): void {
    const text = changed.before.replaceAll(` ${hash}`, ` ${next}`);
    const manifest = JSON.parse(changed.manifest) as { hashTable: Record<string, string> };
    manifest.hashTable[`/${changed.name}`] = createHash('sha1').update(text).digest('hex');
    writeFileSync(join(folder, changed.name), text);
    writeFileSync(join(folder, 'ngsw.json'), JSON.stringify(manifest));
  }

  /** Like `scripts/publish.sh rollback`: a new timestamp makes the earlier build a new version. */
  function rollBack(): void {
    const manifest = JSON.parse(changed.manifest) as { timestamp: number };
    writeFileSync(join(folder, changed.name), changed.before);
    writeFileSync(
      join(folder, 'ngsw.json'),
      JSON.stringify({ ...manifest, timestamp: Date.now() }),
    );
  }

  /** Comes back to the app until the service worker has downloaded another version. */
  async function downloadVersion(page: Page): Promise<void> {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const comeBack = () => document.dispatchEvent(new Event('visibilitychange'));
          const timer = setInterval(comeBack, 1000);
          navigator.serviceWorker.addEventListener('message', ({ data }) => {
            if ((data as { type?: string }).type === 'VERSION_READY') {
              clearInterval(timer);
              resolve();
            }
          });
          comeBack();
        }),
    );
    await expect(strip(page).getByText('New version ready')).toBeVisible();
  }

  async function restart(page: Page): Promise<void> {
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

    const restartInto = async (version: string) => {
      await restart(page);
      expect(page.url()).toBe(url);
      await expectVersion(page, version);

      await context.setOffline(true);
      await page.reload();
      await expectVersion(page, version);
      await context.setOffline(false);
    };

    publish('abcdef0');
    await downloadVersion(page);
    await restartInto('abcdef0');
    rollBack();
    await downloadVersion(page);
    await restartInto(hash);

    // Rolled back after the new version was downloaded, before it was started.
    publish('abcdef1');
    await downloadVersion(page);
    rollBack();
    await downloadVersion(page);
    await restartInto(hash);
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

test.describe('keeps the place on the page', () => {
  const place = (page: Page) =>
    page.locator('.space__name').evaluate((element) => element.getBoundingClientRect().top);

  /** Opens a walk longer than the screen, scrolled down. */
  async function openScrolled(page: Page): Promise<void> {
    await page.goto('/');
    await createGarden(
      page,
      page.getByRole('button', { name: 'Create a garden' }).last(),
      'Orchard',
    );
    await addSpace(page, 'Greenhouse');
    await expect(page.locator('.no-plantings')).toBeVisible();
    await page.locator('.page').evaluate((element) => element.scrollTo(0, 120));
    expect(await page.locator('.page').evaluate((element) => element.scrollTop)).toBe(120);
  }

  /** The strip appears on coming back to the app. */
  async function showStrip(page: Page): Promise<void> {
    await offerInstall(page);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(strip(page)).toBeAttached();
  }

  const closeStrip = (page: Page) =>
    strip(page)
      .getByRole('button', { name: 'Close: Install Hortinis' })
      // Without scrolling the button into view, which a click would do.
      .evaluate((button: HTMLElement) => button.click());

  test('when the strip comes and goes on a short screen', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 360 });
    await openScrolled(page);
    const before = await place(page);
    await showStrip(page);
    await expect.poll(() => place(page)).toBeCloseTo(before, 0);
    // The strip scrolls with the page; the bottom bar stays.
    await expect(strip(page)).not.toBeInViewport();
    await expect(page.getByRole('button', { name: 'Menu' })).toBeInViewport();

    await closeStrip(page);
    await expect(strip(page)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect.poll(() => place(page)).toBeCloseTo(before, 0);
  });

  test('when a keyboard makes the screen short and the strip is then closed', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 560 });
    await openScrolled(page);
    const before = await place(page);
    await showStrip(page);
    const stripHeight = (await strip(page).boundingBox())!.height;
    await expect.poll(() => place(page)).toBeCloseTo(before + stripHeight, 0);

    // The strip moves into the page: the content fills the room it leaves.
    await page.setViewportSize({ width: 360, height: 330 });
    await expect(page.locator('.page hortinis-notice-strip')).toBeAttached();
    await expect.poll(() => place(page)).toBeCloseTo(before, 0);
    await page.setViewportSize({ width: 360, height: 560 });
    await expect(page.locator('.page hortinis-notice-strip')).toBeHidden();
    await expect.poll(() => place(page)).toBeCloseTo(before + stripHeight, 0);

    await closeStrip(page);
    await expect(strip(page)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect.poll(() => place(page)).toBeCloseTo(before, 0);
  });
});
