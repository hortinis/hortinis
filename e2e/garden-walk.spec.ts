import { expect, type Locator, type Page, test } from '@playwright/test';

const phone = { width: 360, height: 760 };

const english = {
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
  noTasks: 'No tasks yet',
};
type Words = typeof english;
const french: Words = {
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
  noTasks: 'Aucune tâche pour l’instant',
};

async function createGarden(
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

async function addSpace(page: Page, name: string, words: Words = english): Promise<void> {
  await page.getByRole('button', { name: words.addSpace }).last().click();
  const dialog = page.getByRole('dialog', { name: words.addSpace });
  await dialog.getByRole('textbox', { name: words.spaceName }).fill(name);
  await dialog.getByRole('button', { name: words.add, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(spaceName(page)).toHaveText(name);
}

function spaceName(page: Page): Locator {
  return page.locator('.space__name');
}

/** Opens the phone drawer, or uses the sidebar on desktop. */
async function navigation(page: Page): Promise<Locator> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible()) {
    await menu.click();
  }
  return page.locator('mat-sidenav');
}

async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.waitForFunction(async () => {
    const name = (await caches.keys()).find((key) => key.includes(':assets:app:cache'));
    if (!name) {
      return false;
    }
    const paths = (await (await caches.open(name)).keys()).map(
      (request) => new URL(request.url).pathname,
    );
    return paths.includes('/index.html') && paths.includes('/icons/navigation/walk.svg');
  });
}

/** Checks that each label's text lines stay inside its button or link. */
async function expectLabelsToFit(labels: Locator[]): Promise<void> {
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

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('main, .page')].some(
      (element) => element.scrollWidth > element.clientWidth + 1,
    ),
  );
  expect(overflow, 'no horizontal scroll').toBe(false);
}

test('walks two spaces in two gardens on a phone and resumes them offline', async ({
  page,
  context,
}) => {
  await page.setViewportSize(phone);
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Create your first garden' })).toBeVisible();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Kitchen garden');
  await expect(page.getByRole('heading', { name: 'Set up a space' })).toBeVisible();
  await addSpace(page, 'Greenhouse');
  await expect(page.getByText('Space 1 of 1')).toBeVisible();
  await addSpace(page, 'Raised bed');
  await expect(page.getByText('Space 2 of 2')).toBeVisible();

  // Visit a space by name.
  await page.getByRole('button', { name: 'Spaces' }).click();
  const sheet = page.getByRole('dialog', { name: 'Choose a space' });
  await expect(sheet.getByText('Kitchen garden · 2 spaces')).toBeVisible();
  await sheet.getByRole('button', { name: /Greenhouse/ }).click();
  await expect(spaceName(page)).toHaveText('Greenhouse');
  await expect(spaceName(page)).toBeFocused();

  // Visit the other one with Next space; Back returns to the previous space.
  await page.getByRole('button', { name: 'Next space: Raised bed' }).click();
  await expect(spaceName(page)).toHaveText('Raised bed');
  await expect(spaceName(page)).toBeFocused();
  await page.goBack();
  await expect(spaceName(page)).toHaveText('Greenhouse');
  await page.goForward();
  await expect(spaceName(page)).toHaveText('Raised bed');

  // A second garden from the garden name above the heading becomes current.
  await page.getByRole('button', { name: 'Garden: Kitchen garden' }).click();
  await createGarden(page, page.getByRole('menuitem', { name: 'Create a garden' }), 'Allotment');
  await expect(page.getByRole('heading', { name: 'Set up a space' })).toBeVisible();
  await addSpace(page, 'Herb spiral');

  // Switch back from the drawer and land on the remembered space.
  const drawer = await navigation(page);
  await drawer.getByRole('button', { name: /Allotment/ }).click();
  await page.getByRole('menuitem', { name: 'Kitchen garden' }).click();
  await expect(spaceName(page)).toHaveText('Raised bed');
  await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();

  await waitForServiceWorker(page);
  await context.setOffline(true);
  try {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Garden: Kitchen garden' })).toBeVisible();
    await expect(spaceName(page)).toHaveText('Raised bed');

    await page.getByRole('button', { name: 'Garden: Kitchen garden' }).click();
    await page.getByRole('menuitem', { name: 'Allotment' }).click();
    await expect(spaceName(page)).toHaveText('Herb spiral');

    await page.reload();
    await expect(page.getByRole('button', { name: 'Garden: Allotment' })).toBeVisible();
    await expect(spaceName(page)).toHaveText('Herb spiral');
  } finally {
    await context.setOffline(false);
  }
});

test('leaves the walk with one Back after creating the first garden and space', async ({
  page,
}) => {
  await page.setViewportSize(phone);
  await page.goto('/gardens');
  await page.getByRole('link', { name: 'Garden walk' }).click();
  await expect(page.getByRole('heading', { name: 'Create your first garden' })).toBeVisible();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Orchard');
  await expect(page.getByRole('heading', { name: 'Set up a space' })).toBeVisible();
  await addSpace(page, 'Apple row');

  await page.goBack();
  await expect(page).toHaveURL(/\/gardens$/);
});

test('switches between the phone bar and the sidebar at 760 px', async ({ page }) => {
  await page.setViewportSize({ width: 759, height: 700 });
  await page.goto('/');
  const sidenav = page.locator('mat-sidenav');

  const bar = page.getByRole('navigation', { name: 'Shortcuts' });
  await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
  await expect(bar.getByRole('link')).toHaveText(['Garden walk', 'Tasks']);
  await expect(sidenav.getByRole('link', { name: 'Gardens' })).toBeHidden();

  await page.setViewportSize({ width: 760, height: 700 });
  await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
  await expect(bar).toBeHidden();
  await expect(sidenav.getByRole('link')).toHaveText([
    'Garden walk',
    'Tasks',
    'Activity history',
    'Gardens',
    'Internal catalog preview',
  ]);
  await expect(sidenav.getByRole('button', { name: 'Close' })).toBeHidden();
});

for (const viewport of [phone, { width: 1366, height: 900 }]) {
  test(`keeps Tasks and Activity history open when switching garden at ${viewport.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Orchard');
    let nav = await navigation(page);
    await nav.getByRole('button', { name: /Orchard/ }).click();
    await createGarden(page, page.getByRole('menuitem', { name: 'Create a garden' }), 'Allotment');
    await expect(page).toHaveURL(/\/walk\/[^/]+$/);

    nav = await navigation(page);
    await nav.getByRole('link', { name: 'Tasks' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'No tasks yet' })).toBeVisible();
    const allotment = page.url();

    nav = await navigation(page);
    await expect(nav.getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page');
    await nav.getByRole('button', { name: /Allotment/ }).click();
    await page.getByRole('menuitem', { name: /Orchard/ }).click();
    await expect(page).not.toHaveURL(allotment);
    await expect(page).toHaveURL(/\/tasks\/[^/]+$/);
    await expect(page.getByRole('button', { name: 'Garden: Orchard' }).first()).toBeVisible();

    nav = await navigation(page);
    await nav.getByRole('link', { name: 'Activity history' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity history' })).toBeFocused();
    await expect(page).toHaveURL(/\/history\/[^/]+$/);
    await expect(page.getByRole('heading', { name: 'No work recorded yet' })).toBeVisible();
  });
}

/** Box of the first element matching `selector`. */
async function box(page: Page, selector: string): Promise<DOMRect> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => element.getBoundingClientRect());
}

test('keeps whole words and a reachable sidebar on a short, narrow desktop', async ({ page }) => {
  // A notched phone held sideways: the desktop shell with 59 px insets on both sides.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { top: 0, left: 59, right: 59, bottom: 21 },
  });
  await page.setViewportSize({ width: 852, height: 393 });
  await page.goto('/');
  await createGarden(
    page,
    page.getByRole('button', { name: 'Create a garden' }).last(),
    'Allotment',
  );
  await addSpace(page, 'Greenhouse');
  await addSpace(page, 'Raised bed by the shed');
  await page.getByRole('option', { name: /Greenhouse/ }).click();
  await expect(spaceName(page)).toHaveText('Greenhouse');

  // Each name is a single line of text: one distinct line top across its text boxes.
  for (const name of [spaceName(page), page.locator('.option__name', { hasText: 'Greenhouse' })]) {
    const lines = await name.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
    });
    expect(lines, `${await name.textContent()} should stay on one line`).toBe(1);
  }

  // Too narrow for two columns: the spaces list is below the space card, and the Next space
  // button stays inside the card.
  const card = await box(page, '.space');
  const list = await box(page, '.list');
  const next = await box(page, '.next');
  expect(list.top).toBeGreaterThanOrEqual(card.bottom);
  expect(list.left).toBeCloseTo(card.left, 0);
  expect(next.left).toBeGreaterThanOrEqual(card.left);
  expect(next.right).toBeLessThanOrEqual(card.right);
  expect(next.bottom).toBeLessThanOrEqual(card.bottom);

  const sidebar = page.locator('mat-sidenav');
  const french = sidebar.getByRole('radio', { name: 'Français' });
  await french.scrollIntoViewIfNeeded();
  await expect(french).toBeInViewport();
  await french.click();
  await expect(french).toBeChecked();
  await expect(page.getByRole('heading', { level: 1, name: 'Tour du jardin' })).toBeVisible();
});

test('keeps the spaces list beside the space card on an 800 px desktop', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto('/');
  await createGarden(
    page,
    page.getByRole('button', { name: 'Create a garden' }).last(),
    'Allotment',
  );
  await addSpace(page, 'Greenhouse');
  await addSpace(page, 'Raised bed');

  const card = await box(page, '.space');
  const list = await box(page, '.list');
  expect(list.right).toBeLessThanOrEqual(card.left);
  expect(list.top).toBeCloseTo(card.top, 0);
});

test('deletes an empty garden at once and a garden in use after confirming, in French at 320 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await (await navigation(page)).getByRole('radio', { name: 'Français' }).click();
  await page.keyboard.press('Escape');
  await createGarden(
    page,
    page.getByRole('button', { name: french.createGarden }),
    'Potager des Quatre-Saisons',
    french,
  );
  await addSpace(page, 'Serre', french);
  await (await navigation(page)).getByRole('link', { name: 'Jardins' }).click();
  const heading = page.getByRole('heading', { level: 1, name: 'Jardins' });
  await expect(heading).toBeFocused();
  await createGarden(
    page,
    page.getByRole('button', { name: french.createGarden }),
    'Verger',
    french,
  );
  const gardens = page.getByRole('listitem');
  await expect(gardens).toHaveText(['Potager des Quatre-Saisons', 'Verger']);

  // An empty garden goes at once.
  await page.getByRole('button', { name: 'Supprimer Verger' }).click();
  await expect(gardens).toHaveText(['Potager des Quatre-Saisons']);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(heading).toBeFocused();

  // A garden with a space asks first; Cancel keeps it.
  const deletePotager = page.getByRole('button', { name: 'Supprimer Potager des Quatre-Saisons' });
  await deletePotager.click();
  const dialog = page.getByRole('alertdialog', {
    name: 'Supprimer Potager des Quatre-Saisons ?',
  });
  await expect(dialog).toContainText('Tout ce qu’il contient n’apparaîtra plus non plus.');
  const cancel = dialog.getByRole('button', { name: 'Annuler' });
  const confirm = dialog.getByRole('button', { name: 'Supprimer', exact: true });
  await expect(cancel).toBeFocused();
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(deletePotager).toBeFocused();
  await expect(gardens).toHaveText(['Potager des Quatre-Saisons']);

  await deletePotager.click();
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(gardens).toHaveCount(0);
  await expect(heading).toBeFocused();
  await expectNoHorizontalScroll(page);
});

test('leaves a usable shell after a resize with the drawer open', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 700 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();

  await page.setViewportSize({ width: 1000, height: 700 });
  const sidenav = page.locator('mat-sidenav');
  await expect(page.locator('.mat-drawer-backdrop.mat-drawer-shown')).toHaveCount(0);
  await expect(sidenav.getByRole('link', { name: 'Garden walk' })).toBeFocused();
  await sidenav.getByRole('link', { name: 'Gardens' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gardens' })).toBeFocused();

  await page.setViewportSize({ width: 600, height: 700 });
  await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
  await expect(sidenav.getByRole('link', { name: 'Gardens' })).toBeHidden();
  await expect(page.locator('.mat-drawer-backdrop.mat-drawer-shown')).toHaveCount(0);
});

test('dismisses the drawer with Escape and focuses route headings', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Menu' });

  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();

  await menu.click();
  const drawer = page.locator('mat-sidenav');
  await expect(drawer.getByRole('link', { name: 'Garden walk' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await drawer.getByRole('link', { name: 'Gardens' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gardens' })).toBeFocused();
  await expect(drawer.getByRole('link', { name: 'Gardens' })).toBeHidden();

  await page.getByRole('link', { name: 'Garden walk' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeFocused();
});

for (const viewport of [phone, { width: 1366, height: 900 }]) {
  test(`creates a garden and opens the catalog preview from the navigation at ${viewport.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');

    let nav = await navigation(page);
    await nav.getByRole('button', { name: /No garden yet/ }).click();
    await createGarden(page, page.getByRole('menuitem', { name: 'Create a garden' }), 'Orchard');
    await expect(page.getByRole('heading', { name: 'Set up a space' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Garden: Orchard' })).toBeVisible();

    nav = await navigation(page);
    await nav.getByRole('link', { name: 'Internal catalog preview' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Internal catalog preview' }),
    ).toBeFocused();

    nav = await navigation(page);
    await nav.getByRole('button', { name: /Orchard/ }).click();
    await page.getByRole('menuitem', { name: 'Manage gardens' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Gardens' })).toBeVisible();
    await expect(page.getByRole('listitem').getByText('Orchard')).toBeVisible();
  });
}

for (const [language, words] of [
  ['English', english],
  ['Français', french],
] as const) {
  test(`fits labels at 320 px without horizontal scroll in ${language}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    if (language === 'Français') {
      await (await navigation(page)).getByRole('radio', { name: 'Français' }).click();
      await page.keyboard.press('Escape');
    }
    await createGarden(
      page,
      page.getByRole('button', { name: words.createGarden }),
      'Potager des Quatre-Saisons',
      words,
    );
    await addSpace(page, 'Serre', words);
    await addSpace(page, 'Bac à fraises sous le grand cerisier du fond', words);
    await page.getByRole('button', { name: new RegExp(words.nextSpace) }).click();
    await expect(spaceName(page)).toHaveText('Serre');

    const bar = page.locator('.bar');
    await expectLabelsToFit([
      bar.getByText(words.menu, { exact: true }),
      bar.getByText(words.walk, { exact: true }),
      bar.getByText(words.tasks, { exact: true }),
      page.locator('.spaces-button .mdc-button__label'),
      page.locator('.next__label'),
    ]);
    await expect(page.locator('.next')).toHaveAccessibleName(
      `${words.nextSpaceTo}Bac à fraises sous le grand cerisier du fond`,
    );
    await expectNoHorizontalScroll(page);

    const drawer = await navigation(page);
    await expectLabelsToFit(await drawer.locator('.destinations a [matListItemTitle]').all());
    await expectNoHorizontalScroll(page);
    await drawer.getByRole('link', { name: words.history }).click();
    await expect(page.getByRole('heading', { level: 1, name: words.history })).toBeVisible();
    await expectNoHorizontalScroll(page);

    await bar.getByRole('link', { name: words.tasks }).click();
    await expect(page.getByRole('heading', { name: words.noTasks })).toBeVisible();
    await expectLabelsToFit([page.getByRole('button', { name: words.addTask })]);
    await expectNoHorizontalScroll(page);
  });
}
