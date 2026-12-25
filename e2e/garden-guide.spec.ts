import { expect, type Locator, type Page, test } from '@playwright/test';
import { resolve } from 'node:path';
import {
  addSpace,
  createGarden,
  expectNoHorizontalScroll,
  importDirectory,
  importFixture,
  navigation,
  phone,
  waitForOfflineShell,
} from './helpers';

/**
 * Garden walk milestone 6 acceptance: descriptions while choosing a crop and the growing guide
 * from the forms, a planting and a crop project, on a production build with the synthetic
 * catalog's guide records. A last test reads the guides of the 2026.12.22-internal-r12 release
 * when its directory is set.
 */

const december22Preview = process.env['HORTINIS_DECEMBER_22_R12_CATALOG_PREVIEW_DIR'];
const desktop = { width: 1366, height: 900 };
const guideCatalog = { version: '1.0.0', gardenChecks: true, gardenGuide: true };

/** The guide dialog, named "Growing guide" and the plant. */
function guideDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: /^(Growing guide|Guide de culture)/ });
}

/** A section of an open guide, by its heading. */
function section(guide: Locator, name: string): Locator {
  return guide.getByRole('region', { name: new RegExp(`^${name}`) });
}

/** The text of each group heading of a section: "Variety · Check cultivar". */
async function scopes(guide: Locator, name: string): Promise<string[]> {
  const headings = await section(guide, name).locator('h4').allInnerTexts();
  return headings.map((text) => text.replace(/\s+/g, ' ').trim());
}

async function startGarden(page: Page): Promise<void> {
  await page.goto('/walk');
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }).first(), 'Home');
  await addSpace(page, 'North bed');
}

async function openAddPlanting(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const add = page.getByRole('dialog', { name: 'Add a planting' });
  // The dialog focuses itself once open; typing earlier would lose the crop list.
  await expect(add).toBeFocused();
  return add;
}

/** Chooses a crop, and a catalog variety when given, in an open form. */
async function chooseCrop(
  page: Page,
  form: Locator,
  crop: string | RegExp,
  search: string,
  variety?: string,
): Promise<void> {
  await form.getByLabel('Crop').fill(search);
  await page.getByRole('option', { name: crop }).first().click();
  if (variety) {
    await form.getByLabel('Variety (optional)').fill(variety);
    await page
      .getByRole('option', { name: new RegExp(`^${variety}`) })
      .first()
      .click();
  }
}

async function addPlanting(
  page: Page,
  crop: string | RegExp,
  search: string,
  variety?: string,
): Promise<void> {
  const add = await openAddPlanting(page);
  await chooseCrop(page, add, crop, search, variety);
  await add.getByRole('radio', { name: 'Sown', exact: true }).click();
  await add.getByRole('button', { name: 'Add planting' }).click();
  await expect(add).toBeHidden();
}

/** The ⋮ button of a planting on the walk. */
function plantingMenu(page: Page, name: string): Locator {
  return page.getByRole('button', { name: new RegExp(`^(More for|Plus d’actions pour) ${name}`) });
}

async function openPlantingGuide(page: Page, name: string): Promise<Locator> {
  await plantingMenu(page, name).click();
  await page.getByRole('menuitem', { name: /^(Growing guide|Guide de culture)/ }).click();
  const guide = guideDialog(page);
  await expect(guide.locator('#guide-name')).toBeFocused();
  return guide;
}

/** Closes the guide with its own button: Back on a phone, Close on a larger screen. */
async function closeGuide(guide: Locator): Promise<void> {
  await guide
    .getByRole('button', { name: /^(Back|Close|Retour|Fermer)$/ })
    .first()
    .click();
  await expect(guide).toBeHidden();
}

async function selectLanguage(page: Page, name: 'English' | 'Français'): Promise<void> {
  await (await navigation(page)).getByRole('radio', { name }).click();
  if (await page.getByRole('button', { name: 'Menu' }).isVisible()) {
    await page.keyboard.press('Escape');
  }
}

for (const [screen, viewport] of [
  ['phone', phone],
  ['desktop', desktop],
] as const) {
  test.describe(`on a ${screen}`, () => {
    test.use({ viewport });

    test('chooses between similar crops and reads the guide without losing the form', async ({
      page,
    }) => {
      await importFixture(page, guideCatalog);
      await startGarden(page);
      const add = await openAddPlanting(page);

      // Two similar crops: one described, one without a description or an empty line.
      await add.getByLabel('Crop').fill('check');
      await expect(
        page.getByRole('option', { name: 'Check crop A leafy check crop, picked young.' }),
      ).toBeVisible();
      const plain = page.getByRole('option', { name: 'Check growing type 1 variety', exact: true });
      await expect(plain).toBeVisible();
      await expect(plain.locator('.option__description')).toHaveCount(0);
      await expect(add.getByRole('button', { name: /^Growing guide/ })).toHaveCount(0);
      await plain.click();

      await add.getByLabel('Variety (optional)').click();
      await page.getByRole('option', { name: 'Check cultivar A compact, early variety.' }).click();
      await add.getByRole('radio', { name: 'Planted', exact: true }).click();

      const row = add.getByRole('button', {
        name: 'Growing guide Check growing type · Check cultivar',
      });
      await row.click();
      const guide = guideDialog(page);
      await expect(guide.locator('#guide-name')).toBeFocused();
      await expect(guide.locator('.description')).toContainText('A compact, early variety.');
      await expect(guide.locator('.description')).toContainText('Variety · Check cultivar');
      await expect(guide.locator('.description')).toContainText('seeds.example');
      await expect(guide.locator('.description')).toContainText('Curator accepted');
      await closeGuide(guide);

      await expect(row).toBeFocused();
      await expect(add.getByLabel('Crop')).toHaveValue('Check growing type');
      await expect(add.getByLabel('Variety (optional)')).toHaveValue('Check cultivar');
      await expect(add.getByRole('radio', { name: 'Planted', exact: true })).toBeChecked();

      // Escape closes only the guide too.
      await row.click();
      await expect(guide).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(guide).toBeHidden();
      await expect(add).toBeVisible();
      await add.getByRole('button', { name: 'Add planting' }).click();
      await expect(add).toBeHidden();
      await expect(plantingMenu(page, 'Check growing type')).toBeVisible();
    });

    test('reads variety, crop and broader-crop guidance apart from a planting', async ({
      page,
    }) => {
      await importFixture(page, guideCatalog);
      await startGarden(page);
      await addPlanting(page, /^Check growing type/, 'check growing', 'Check cultivar');

      const guide = await openPlantingGuide(page, 'Check growing type');
      expect(await scopes(guide, 'Care')).toEqual([
        'Crop · Check growing type',
        'Broader crop · Check crop',
      ]);
      expect(await scopes(guide, 'Watering')).toEqual([
        'Variety · Check cultivar',
        'Broader crop · Check crop',
      ]);
      expect(await scopes(guide, 'Variety traits')).toEqual([
        'Variety · Check cultivar',
        'Crop · Check growing type',
      ]);

      // "Do not" and "Avoid" stand out above their text.
      await expect(section(guide, 'Care').locator('.prohibited')).toHaveText('Do not');
      await expect(section(guide, 'Site').locator('.prohibited')).toHaveText('Avoid');
      expect(await scopes(guide, 'Spacing')).toEqual(['Broader crop · Check crop']);
      await expect(section(guide, 'Spacing')).toContainText(
        /Planted\s*In the row:\s*25 cm\s*Between rows:\s*30 cm/,
      );
      const feeding = section(guide, 'Feeding');
      await expect(feeding).toContainText('about 7 g · 0.25 oz of product per seed piece');
      await expect(feeding).not.toContainText('200dg');
      await expect(section(guide, 'Variety traits').locator('.traits dd').nth(1)).toContainText(
        'Moyenne',
      );
      await expect(section(guide, 'Variety traits').locator('.french')).toBeVisible();

      await closeGuide(guide);
      await expect(plantingMenu(page, 'Check growing type')).toBeFocused();
    });

    test('opens the guide from a crop project', async ({ page }) => {
      await importFixture(page, guideCatalog);
      await startGarden(page);
      await (await navigation(page)).getByRole('link', { name: 'Plan', exact: true }).click();
      await page.getByLabel('Width (m)').fill('8');
      await page.getByLabel('Length (m)').fill('6');
      await page.getByRole('button', { name: 'Save size' }).click();
      await page.getByRole('button', { name: 'Plan a crop' }).first().click();
      const form = page.getByRole('dialog', { name: 'Plan a crop' });
      await expect(form.getByRole('heading', { name: 'Plan a crop' })).toBeFocused();
      await chooseCrop(page, form, /^Check crop/, 'check crop');
      await form.getByRole('combobox', { name: 'Space' }).click();
      await page.getByRole('option', { name: 'North bed', exact: true }).click();
      await form.getByRole('checkbox', { name: 'No date yet' }).check();

      // The form's own way in keeps the space and the date choice.
      await form.getByRole('button', { name: 'Growing guide Check crop' }).click();
      const guide = guideDialog(page);
      await expect(guide.locator('.description')).toContainText('A leafy check crop');
      await closeGuide(guide);
      await expect(form.getByRole('combobox', { name: 'Space' })).toContainText('North bed');
      await expect(form.getByRole('checkbox', { name: 'No date yet' })).toBeChecked();
      await form.getByRole('button', { name: 'Save project' }).click();
      await expect(form).toBeHidden();

      await page
        .locator('hortinis-project-list')
        .getByRole('button', { name: /Check crop/ })
        .click();
      const row = page
        .locator('hortinis-project-detail')
        .getByRole('button', { name: 'Growing guide Check crop' });
      await row.click();
      await expect(guide.locator('#guide-name')).toHaveText('Check crop');
      await closeGuide(guide);
      await expect(row).toBeFocused();
    });
  });
}

test('closes only the guide on the phone’s Back', async ({ page }) => {
  await page.setViewportSize(phone);
  // Playwright's goBack() skips the browser's CloseWatcher, which a phone's Back asks first.
  // This stands in for it; Back itself needs a check on a real phone.
  await page.addInitScript(() => {
    const open: EventTarget[] = [];
    class FakeCloseWatcher extends EventTarget {
      constructor() {
        super();
        open.push(this);
      }
      destroy(): void {
        const index = open.indexOf(this);
        if (index >= 0) {
          open.splice(index, 1);
        }
      }
    }
    Object.assign(window, {
      CloseWatcher: FakeCloseWatcher,
      phoneBack: () => open.at(-1)?.dispatchEvent(new Event('close')),
    });
  });
  const back = () =>
    page.evaluate(() => (window as unknown as { phoneBack: () => void }).phoneBack());

  await importFixture(page, guideCatalog);
  await startGarden(page);
  const add = await openAddPlanting(page);
  await chooseCrop(page, add, /^Check crop/, 'check crop');
  await add.getByLabel('Variety (optional)').fill('Grandma’s red');
  await add.getByRole('radio', { name: 'Planted', exact: true }).click();
  await add.getByRole('button', { name: 'Growing guide Check crop' }).click();
  const guide = guideDialog(page);
  await guide.getByRole('button', { name: /^Sections, now at/ }).click();
  const sections = page.getByRole('dialog', { name: 'Sections' });
  await expect(sections).toBeVisible();

  await back();
  await expect(sections).toBeHidden();
  await expect(guide).toBeVisible();
  await back();
  await expect(guide).toBeHidden();

  await expect(add.getByLabel('Crop')).toHaveValue('Check crop');
  await expect(add.getByLabel('Variety (optional)')).toHaveValue('Grandma’s red');
  await expect(add.getByRole('radio', { name: 'Planted', exact: true })).toBeChecked();
  await expect(page).toHaveURL(/\/walk\//);
});

test('says why a guide or a section is missing', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(phone);
  await importFixture(page, guideCatalog);
  await startGarden(page);

  // A crop the gardener named has no row in the form; its guide says why it is empty.
  const add = await openAddPlanting(page);
  await chooseCrop(page, add, /as your own crop/, 'Lemon thyme');
  await expect(add.getByRole('button', { name: /^Growing guide/ })).toHaveCount(0);
  await add.getByRole('radio', { name: 'Sown', exact: true }).click();
  await add.getByRole('button', { name: 'Add planting' }).click();
  await expect(add).toBeHidden();
  let guide = await openPlantingGuide(page, 'Lemon thyme');
  await expect(guide).toContainText('“Lemon thyme” is your own crop name');
  await closeGuide(guide);

  // Bare crop has care only: no section button, and one line names the empty sections.
  await addPlanting(page, /^Bare crop/, 'bare');
  guide = await openPlantingGuide(page, 'Bare crop');
  await expect(guide).toContainText(
    'The catalog has nothing for this crop on: watering, feeding, harvest and storage, spacing, site.',
  );
  await expect(guide.getByRole('button', { name: /^Sections/ })).toHaveCount(0);
  await closeGuide(guide);

  // Another release without this crop.
  await importFixture(page, { version: '2.0.0' });
  await page.goto('/walk');
  guide = await openPlantingGuide(page, 'Bare crop');
  await expect(guide).toContainText('Bare crop isn’t in the current catalog');
  await expect(guide).toContainText('You chose it from catalog 1.0.0.');
  await closeGuide(guide);
});

test('says that no catalog is installed', async ({ page }) => {
  await page.setViewportSize(phone);
  await importFixture(page, guideCatalog);
  await startGarden(page);
  await addPlanting(page, /^Check crop/, 'check crop');

  // The catalog's own page cannot remove it, so its records are cleared under the app.
  await page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error('The catalog could not be cleared.'));
      });
    for (const { name } of await indexedDB.databases()) {
      const database = await done(indexedDB.open(name!));
      if (database.objectStoreNames.contains('catalogState')) {
        await done(
          database.transaction('catalogState', 'readwrite').objectStore('catalogState').clear(),
        );
      }
      database.close();
    }
  });
  await page.reload();
  const guide = await openPlantingGuide(page, 'Check crop');
  await expect(guide).toContainText('No plant catalog is installed');
  await closeGuide(guide);
});

test('follows the language and the active catalog, and opens offline', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(phone);
  await importFixture(page, guideCatalog);
  await startGarden(page);
  await addPlanting(page, /^Check crop/, 'check crop');

  await selectLanguage(page, 'Français');
  let guide = await openPlantingGuide(page, 'Culture de contrôle');
  await expect(guide.locator('.description')).toContainText(
    'Une culture témoin à feuilles, cueillie jeune.',
  );
  await expect(section(guide, 'Emplacement').locator('.prohibited')).toHaveText('À éviter');
  await expect(section(guide, 'Emplacement')).toContainText('Sol : terre franche · bien drainé');
  await closeGuide(guide);
  await selectLanguage(page, 'English');

  await importFixture(page, { ...guideCatalog, version: '1.1.0', revisedGuidance: true });
  await page.goto('/walk');
  guide = await openPlantingGuide(page, 'Check crop');
  await expect(guide).toContainText('Catalog 1.1.0');
  await expect(section(guide, 'Watering')).toContainText('Water deeply once a week.');
  await closeGuide(guide);

  await page.goto('/catalog-preview');
  await page.getByRole('button', { name: 'Restore previous preview (1.0.0)' }).click();
  await expect(page.getByRole('status')).toHaveText('Previous catalog preview restored.');
  await page.goto('/walk');
  await waitForOfflineShell(page);
  await context.setOffline(true);
  try {
    await page.reload();
    guide = await openPlantingGuide(page, 'Check crop');
    await expect(guide).toContainText('Catalog 1.0.0');
    await expect(section(guide, 'Watering')).toContainText('Keep moisture steady.');
    await expect(section(guide, 'Site')).toContainText('full sun');
    await expect(guide.locator('.section h3 svg')).toHaveCount(6);
    await closeGuide(guide);
  } finally {
    await context.setOffline(false);
  }
});

for (const language of ['English', 'Français'] as const) {
  test(`fits 320 px in ${language}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await importFixture(page, guideCatalog);
    await startGarden(page);
    await addPlanting(page, /^Check growing type/, 'check growing', 'Check cultivar');
    await selectLanguage(page, language);
    const english = language === 'English';

    await page
      .getByRole('button', { name: english ? 'Add a planting' : 'Ajouter une plantation' })
      .click();
    const add = page.getByRole('dialog');
    await expect(add).toBeFocused();
    await add.getByLabel(english ? 'Crop' : 'Culture').fill(english ? 'check' : 'c');
    // An option reads its name, its language tag, the count, then the description.
    const described = page.getByRole('option', {
      name: english
        ? /^Check crop A leafy check crop, picked young\.$/
        : /^Culture de contrôle Une culture témoin à feuilles, cueillie jeune\.$/,
    });
    await expect(described).toBeVisible();
    await expect(
      page.getByRole('option', {
        name: english
          ? /^Check growing type 1 variety$/
          : /^Check growing type nom anglais 1 variété$/,
      }),
    ).toBeVisible();
    await described.click();
    await expectNoHorizontalScroll(page);

    await add.locator('hortinis-guide-link button').click();
    const guide = guideDialog(page);
    await expect(guide.locator('.description')).toBeVisible();
    const overflow = await guide.evaluate((element) =>
      [element, ...element.querySelectorAll('.scroller, .items, .traits')].some(
        ({ scrollWidth, clientWidth }) => scrollWidth > clientWidth + 1,
      ),
    );
    expect(overflow).toBe(false);
    await expectNoHorizontalScroll(page);
  });
}

test('reads the guides of the 2026.12.22-internal-r12 release', async ({ page }) => {
  test.skip(!december22Preview, 'The December 22 r12 catalog preview directory is required.');
  test.setTimeout(240_000);
  await page.setViewportSize(desktop);
  await page.goto('/catalog-preview');
  await importDirectory(page, resolve(december22Preview!, 'catalog'));
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 120_000,
  });
  await startGarden(page);
  await addPlanting(page, /^Yellow onion/, 'yellow onion', 'Yellow Sweet Spanish');
  await addPlanting(page, /^Outdoor potato/, 'outdoor potato', 'Charlotte');
  await addPlanting(page, /^Tomato/, 'tomato');

  let guide = await openPlantingGuide(page, 'Yellow onion');
  await expect(guide).toContainText('Catalog 2026.12.22-internal-r12');
  await expect(guide.locator('.description')).toContainText(
    'A bulb onion with yellow to golden dry skins.',
  );
  await expect(guide.locator('.description')).toContainText('Crop · Yellow onion');
  expect(await scopes(guide, 'Harvest and storage')).toEqual([
    'Variety · Yellow Sweet Spanish',
    'Crop · Yellow onion',
    'Broader crop · Bulb onion',
  ]);
  await expect(guide).toContainText('°C');
  await expect(guide).not.toContainText('°F');
  await closeGuide(guide);

  guide = await openPlantingGuide(page, 'Outdoor potato');
  await expect(guide.locator('.section h3')).toHaveCount(7);
  await expect(guide.locator('.description')).toContainText('Variety · Charlotte');
  await expect(section(guide, 'Care')).toContainText('Crop rotation · Recommended');
  await expect(section(guide, 'Site').locator('.prohibited').first()).toHaveText('Avoid');
  await expect(section(guide, 'Feeding')).toContainText('about 7 g of product');
  await expect(section(guide, 'Feeding')).not.toContainText(/\boz\b/);
  await expect(section(guide, 'Feeding')).not.toContainText('200dg');
  await expect(section(guide, 'Variety traits')).toContainText('Proportion of large tubers');
  await expect(section(guide, 'Variety traits').locator('.french')).toBeVisible();
  await expect(guide).not.toContainText('°F');
  await closeGuide(guide);

  guide = await openPlantingGuide(page, 'Tomato');
  await expect(guide.locator('.section h3')).toHaveCount(2);
  await expect(section(guide, 'Spacing')).toContainText(
    /Planted\s*In the row:\s*50 cm\s*Between rows:\s*100 cm/,
  );
  await expect(guide).toContainText('The catalog has nothing for this crop on: watering, feeding.');
  await expect(guide).not.toContainText('°F');
  await closeGuide(guide);

  await selectLanguage(page, 'Français');
  for (const name of ['Oignon jaune', 'Pomme de terre', 'Tomate']) {
    guide = await openPlantingGuide(page, name);
    await expect(guide.locator('.section').first()).toBeVisible();
    await expect(guide).not.toContainText('°F');
    await closeGuide(guide);
  }
});
