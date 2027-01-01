import { expect, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type FixtureOptions, previewFixture } from '../test/catalog-preview-fixture';

export const phone = { width: 360, height: 760 };

export const english = {
  createGarden: 'Create a garden',
  create: 'Create',
  addSpace: 'Add a space',
  spaceName: 'Space name',
  add: 'Add',
  spaces: 'Spaces',
  nextSpace: 'Next space',
  nextSpaceTo: 'Next space: ',
  menu: 'Menu',
  walk: 'Garden walk',
  tasks: 'Tasks',
  history: 'Activity history',
  addTask: 'Add a task',
  noTasks: 'No tasks or suggestions yet',
};
export type Words = typeof english;
export const french: Words = {
  createGarden: 'Créer un jardin',
  create: 'Créer',
  addSpace: 'Ajouter un espace',
  spaceName: 'Nom de l’espace',
  add: 'Ajouter',
  spaces: 'Espaces',
  nextSpace: 'Espace suivant',
  nextSpaceTo: 'Espace suivant : ',
  menu: 'Menu',
  walk: 'Tour du jardin',
  tasks: 'Tâches',
  history: 'Historique des travaux',
  addTask: 'Ajouter une tâche',
  noTasks: 'Aucune tâche ni suggestion pour l’instant',
};

export async function createGarden(
  page: Page,
  trigger: Locator,
  name: string,
  words: Words = english,
): Promise<void> {
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: words.createGarden });
  await dialog.getByRole('textbox').fill(name);
  await dialog.getByRole('button', { name: words.create, exact: true }).click();
  await expect(dialog).toBeHidden();
}

export async function addSpace(page: Page, name: string, words: Words = english): Promise<void> {
  await page.getByRole('button', { name: words.addSpace }).last().click();
  const dialog = page.getByRole('dialog', { name: words.addSpace });
  await dialog.getByRole('textbox', { name: words.spaceName }).fill(name);
  await dialog.getByRole('button', { name: words.add, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(spaceName(page)).toHaveText(name);
}

export function spaceName(page: Page): Locator {
  return page.locator('.space__name');
}

/** Opens the phone drawer, or uses the sidebar on desktop. */
export async function navigation(page: Page): Promise<Locator> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible()) {
    await menu.click();
  }
  return page.locator('mat-sidenav');
}

/** The message shown, without an earlier one that is still closing. */
export function message(page: Page): Locator {
  return page.locator('mat-snack-bar-container:not(.mat-snack-bar-container-exit)');
}

/**
 * Lets the current message run out, by moving the test's clock rather than waiting: on a phone it
 * covers the bottom bar. The test must have set `page.clock` before it opened the page.
 */
export async function messageGone(page: Page): Promise<void> {
  // A message starts counting once it has opened, so one clock move can come too early.
  await expect(async () => {
    await page.clock.fastForward(10_000);
    await expect(page.locator('mat-snack-bar-container')).toBeHidden({ timeout: 250 });
  }).toPass({ intervals: [0], timeout: 15_000 });
}

/** Reloads under the service worker, then waits until it has cached the app shell. */
export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await waitForOfflineShell(page);
}

/**
 * Waits until the service worker controls the page and has cached every prefetched file of
 * the app shell, so any route and lazy chunk opens offline. The worker starts caching after
 * 5 seconds without a request, or after 30 seconds at most.
 */
export async function waitForOfflineShell(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const shell = await page.evaluate(async () => {
    const manifest = (await (await fetch('/ngsw.json')).json()) as {
      assetGroups: { name: string; urls: string[] }[];
    };
    return manifest.assetGroups.find(({ name }) => name === 'app')?.urls ?? [];
  });
  expect(shell).toContain('/index.html');
  // `waitForFunction` does not wait for an async function: its promise already counts as true.
  await expect
    .poll(
      () =>
        page.evaluate(async (urls) => {
          const name = (await caches.keys()).find((key) => key.includes(':assets:app:cache'));
          const requests = name ? await (await caches.open(name)).keys() : [];
          const cached = new Set(requests.map(({ url }) => new URL(url).pathname));
          return urls.filter((url) => !cached.has(url)).length;
        }, shell),
      { message: 'files of the app shell not cached yet', timeout: 45_000 },
    )
    .toBe(0);
}

/** Checks that each label's text lines stay inside its button or link. */
export async function expectLabelsToFit(labels: Locator[]): Promise<void> {
  for (const label of labels) {
    await expect(label).toBeVisible();
    const fits = await label.evaluate((element) => {
      const bounds = element.closest('button, a')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].every(
        (line) => line.left >= bounds.left - 0.5 && line.right <= bounds.right + 0.5,
      );
    });
    expect(fits, `${await label.textContent()} should fit within its control`).toBe(true);
  }
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('main, .page')].some(
      (element) => element.scrollWidth > element.clientWidth + 1,
    ),
  );
  expect(overflow, 'no horizontal scroll').toBe(false);
}

/** Opens a folded part of the Plant catalog page, if it is closed. */
export async function openFold(page: Page, name: string): Promise<void> {
  const fold = page.locator('details.fold').filter({ has: page.getByText(name, { exact: true }) });
  await expect(fold).toBeVisible();
  if (!(await fold.evaluate((element: HTMLDetailsElement) => element.open))) {
    await fold.locator('summary').first().click();
  }
}

/** Imports the synthetic catalog preview, with the garden-check records when asked. */
export async function installCatalog(page: Page, gardenChecks = false): Promise<void> {
  await page.goto('/catalog-preview');
  await openFold(page, 'Import from files');
  await page.getByLabel('Catalog preview files').setInputFiles(
    [...previewFixture({ version: '1.0.0', gardenChecks })].map(([name, buffer]) => ({
      name,
      buffer,
      mimeType: name.endsWith('.gz') ? 'application/gzip' : 'application/json',
    })),
  );
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.');
}

/** Imports a synthetic fixture release on the Plant catalog page, in English. */
export async function importFixture(page: Page, options: FixtureOptions): Promise<void> {
  await page.goto('/catalog-preview');
  await openFold(page, 'Import from files');
  await page.getByLabel('Catalog preview files').setInputFiles(
    [...previewFixture(options)].map(([name, buffer]) => ({
      name,
      buffer,
      mimeType: name.endsWith('.gz') ? 'application/gzip' : 'application/json',
    })),
  );
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.');
}

/**
 * Selects a generated release's manifest and the files it names in the import of the Plant
 * catalog page, with any extra files such as the image-pack index.
 */
export async function importDirectory(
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

  await openFold(page, 'Import from files');
  await page
    .getByLabel('Catalog preview files')
    .setInputFiles([...paths.map((path) => resolve(directory, path)), ...extraFiles]);
}

export async function openPlan(page: Page): Promise<void> {
  await (await navigation(page)).getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeFocused();
}

/**
 * Chooses a day in the month a date field's calendar opens at, or in the next one, with the
 * mouse or, with `touch`, with a finger.
 */
export async function chooseDay(
  page: Page,
  field: Locator,
  dayOfMonth: number,
  { nextMonth = false, touch = false } = {},
): Promise<void> {
  const press = (target: Locator) => (touch ? target.tap() : target.click());
  await press(field);
  await calendarOpened(page);
  const calendar = page.locator('mat-calendar');
  if (nextMonth) {
    await press(calendar.getByRole('button', { name: 'Next month' }));
  }
  await press(
    calendar
      .locator('.mat-calendar-body-cell')
      .filter({ hasText: new RegExp(`^\\s*${dayOfMonth}\\s*$`) }),
  );
  await expect(calendar).toBeHidden();
}

/**
 * Waits for a date field's calendar to finish opening. Material ignores a request to close it
 * during its opening animation, so a day chosen that early leaves the calendar open.
 */
export async function calendarOpened(page: Page): Promise<void> {
  const content = page.locator('mat-datepicker-content');
  await expect(content).toBeVisible();
  await content.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map(({ finished }) => finished));
    // `animationend` reaches Material in the frame after the animation finishes.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  });
  await expect(content).not.toHaveClass(/mat-datepicker-content-animating/);
}

/** Presses Tab, or Shift + Tab, until the locator has focus, as a keyboard user would. */
export async function tabTo(page: Page, target: Locator, key = 'Tab'): Promise<void> {
  for (let press = 0; press < 40; press++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

/** Chooses the language in the phone drawer or the desktop sidebar. */
export async function selectLanguage(page: Page, name: 'English' | 'Français'): Promise<void> {
  await (await navigation(page)).getByRole('radio', { name }).click();
  if (await page.getByRole('button', { name: 'Menu' }).isVisible()) {
    await page.keyboard.press('Escape');
  }
}

/**
 * Checks that no text under `root` is cut: hidden by its own box, or past the edge of the
 * screen. Icons and text only for screen readers are left out.
 */
export async function expectNoClippedText(root: Locator): Promise<void> {
  const clipped = await root.evaluate((element) =>
    [element, ...element.querySelectorAll<HTMLElement>('*')]
      .filter(
        (item) =>
          item.checkVisibility() &&
          !item.closest('.cdk-visually-hidden, mat-icon, svg') &&
          [...item.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          ),
      )
      .filter((item) => {
        const hides = getComputedStyle(item).overflowX !== 'visible';
        const lines = [...item.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .flatMap((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return [...range.getClientRects()];
          });
        return (
          (hides && item.scrollWidth > item.clientWidth + 1) ||
          lines.some(({ left, right }) => left < -0.5 || right > window.innerWidth + 0.5)
        );
      })
      .map((item) => item.textContent?.trim()),
  );
  expect(clipped, 'no clipped text').toEqual([]);
}
