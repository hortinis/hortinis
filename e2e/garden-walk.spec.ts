import { expect, type Page, test } from '@playwright/test';
import {
  addSpace,
  createGarden,
  english,
  expectLabelsToFit,
  expectNoHorizontalScroll,
  french,
  navigation,
  phone,
  spaceName,
  waitForServiceWorker,
} from './helpers';

test('walks two spaces in two gardens on a phone and resumes them offline', async ({
  page,
  context,
}) => {
  // Caching the app shell for offline use can take 30 seconds or more.
  test.setTimeout(90_000);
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
    'Plan',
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
    // Orchard's address has the same form, so wait for the new garden and its closed drawer.
    await expect(page.getByRole('button', { name: 'Garden: Allotment' }).first()).toBeVisible();
    await expect(page).toHaveURL(/\/walk\/[^/]+$/);

    nav = await navigation(page);
    await nav.getByRole('link', { name: 'Tasks' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
    await expect(page.getByRole('heading', { name: 'No tasks or suggestions yet' })).toBeVisible();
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

test.describe('while the drawer closes at 360 px', () => {
  const menu = (page: Page) => page.getByRole('button', { name: 'Menu' });
  const drawer = (page: Page) => page.locator('mat-sidenav');
  const closeButton = (page: Page) => drawer(page).getByRole('button', { name: 'Close' });
  const outside: readonly [number, number] = [345, 300];
  const overBar: readonly [number, number] = [345, phone.height - 40];

  /** Slows the drawer's animation, so that the taps that follow fall within it. */
  async function slowDown(page: Page) {
    return page.addStyleTag({
      content: '.mat-drawer, .mat-drawer-backdrop { transition-duration: 3s !important; }',
    });
  }

  async function openDrawer(page: Page): Promise<void> {
    await menu(page).click();
    await expect(closeButton(page)).toBeFocused();
  }

  /** Whether the drawer is closed or closing, and still moves. */
  const closing = (page: Page) =>
    drawer(page).evaluate(
      (element) =>
        !element.classList.contains('mat-drawer-opened') && element.getAnimations().length > 0,
    );

  /** Taps outside while the slowed drawer is more than half open. */
  async function interruptOpening(page: Page): Promise<void> {
    await menu(page).click();
    await page.waitForFunction(
      () => document.querySelector('mat-sidenav')!.getBoundingClientRect().right > 180,
    );
    await page.mouse.click(...outside);
    await expect(drawer(page)).not.toHaveClass(/mat-drawer-opened/);
  }

  /** Taps the place of Menu once the closing drawer no longer covers it. */
  async function tapMenu(page: Page): Promise<void> {
    const { x, y, width, height } = (await menu(page).boundingBox())!;
    const place = [x + width / 2, y + height / 2] as const;
    await page.waitForFunction(
      ([left, top]) => !document.elementFromPoint(left, top)?.closest('mat-sidenav'),
      place,
    );
    expect(await closing(page)).toBe(true);
    await page.mouse.click(...place);
    await expect(drawer(page)).toHaveClass(/mat-drawer-opened/);
    await expect(closeButton(page)).toBeFocused();
  }

  /** The taps that reach the page or the bottom bar. */
  async function tapsThrough(page: Page) {
    return page.evaluateHandle(() => {
      const seen: string[] = [];
      document
        .querySelector('mat-sidenav-content')!
        .addEventListener('click', () => seen.push('tap'), true);
      return seen;
    });
  }

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto('/');
    await expect(menu(page)).toBeVisible();
  });

  for (const [name, place] of [
    ['the page', outside],
    ['the bottom bar', overBar],
  ] as const) {
    test(`keeps a second tap outside from ${name}`, async ({ page }) => {
      await openDrawer(page);
      await slowDown(page);
      const taps = await tapsThrough(page);

      await page.mouse.click(...place);
      await expect(drawer(page)).not.toHaveClass(/mat-drawer-opened/);
      await page.mouse.click(...place);
      expect(await closing(page)).toBe(true);
      expect(await taps.jsonValue()).toEqual([]);

      await expect.poll(() => closing(page)).toBe(false);
      await page.mouse.click(...place);
      expect(await taps.jsonValue()).toEqual(['tap']);
    });
  }

  test('keeps a second tap from the page when the drawer had not finished opening', async ({
    page,
  }) => {
    await slowDown(page);
    await interruptOpening(page);
    const taps = await tapsThrough(page);

    await page.mouse.click(...outside);
    expect(await closing(page)).toBe(true);
    expect(await taps.jsonValue()).toEqual([]);
  });

  test('opens from Menu when the drawer had not finished opening', async ({ page }) => {
    await slowDown(page);
    await interruptOpening(page);
    await tapMenu(page);
  });

  for (const [name, close] of [
    ['Close', (page: Page) => closeButton(page).click()],
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['a tap outside', (page: Page) => page.mouse.click(...outside)],
  ] as const) {
    test(`opens again from Menu, then ${name} returns focus to Menu`, async ({ page }) => {
      await openDrawer(page);
      const slow = await slowDown(page);
      await closeButton(page).click();
      await tapMenu(page);
      await expect(drawer(page)).toHaveCSS('transform', 'none');

      await slow.evaluate((style) => (style as HTMLStyleElement).remove());
      await close(page);
      await expect(drawer(page)).not.toHaveClass(/mat-drawer-(opened|animating)/);
      await expect(menu(page)).toBeFocused();
    });
  }
});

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
  // The drawer takes focus, and with it Escape, once it has finished opening.
  await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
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
