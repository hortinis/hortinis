import { expect, type Locator, type Page, test } from '@playwright/test';
import { resolve } from 'node:path';
import {
  addSpace,
  createGarden,
  importDirectory,
  importFixture,
  navigation,
  phone,
  spaceName,
  waitForOfflineShell,
} from './helpers';

/**
 * Garden walk milestone 5 acceptance: the garden plan, a crop project that waits for its space
 * to clear, rescheduling and recording it, on a production build with the synthetic catalog's
 * sowing and planting windows. Placing and rescheduling by touch run at a phone viewport,
 * placing and rescheduling by keyboard at desktop width. The scenario starts on Tuesday 5 May 2026,
 * mid-morning local time, and moves the clock by whole days. A last test reads the windows of
 * the 2026.12.1-internal release when its directory is set.
 */

const december1Preview = process.env['HORTINIS_DECEMBER_1_CATALOG_PREVIEW_DIR'];

/** Mid-morning of the scenario's day `offset`, counted from 5 May 2026. */
function day(offset: number, hour = 10): Date {
  return new Date(2026, 4, 5 + offset, hour);
}

/** Adds a planting of the gardener's own crop, sown today, to the visited space. */
async function addPlanting(page: Page, crop: string): Promise<void> {
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const add = page.getByRole('dialog', { name: 'Add a planting' });
  // The dialog focuses itself once open; typing earlier would lose the crop list.
  await expect(add).toBeFocused();
  await add.getByLabel('Crop').fill(crop);
  await page.getByRole('option', { name: `Use “${crop}” as your own crop` }).click();
  await add.getByRole('radio', { name: 'Sown', exact: true }).click();
  await add.getByRole('button', { name: 'Add planting' }).click();
  await expect(add).toBeHidden();
}

function shortcut(page: Page, name: string): Locator {
  return page.getByRole('navigation', { name: 'Shortcuts' }).getByRole('link', { name });
}

async function openPlan(page: Page): Promise<void> {
  await (await navigation(page)).getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeFocused();
}

async function openTasks(page: Page): Promise<void> {
  await shortcut(page, 'Tasks').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
}

async function openWalk(page: Page): Promise<void> {
  await shortcut(page, 'Garden walk').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeFocused();
}

/** Visits a space of the walk from the Spaces sheet. */
async function visitSpace(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Spaces' }).click();
  await page
    .getByRole('dialog', { name: 'Choose a space' })
    .getByRole('button')
    .filter({ has: page.locator('.name').getByText(name, { exact: true }) })
    .click();
  await expect(spaceName(page)).toHaveText(name);
}

/** The walk space card's Planned here section. */
function plannedHere(page: Page): Locator {
  return page.getByRole('region', { name: 'Planned here' });
}

/** The phone Spaces list row of a space. */
function spaceRow(page: Page, name: string): Locator {
  return page.locator('li.row').filter({ hasText: name });
}

/** Types a placement's four measurements, in metres. */
async function typePlacement(
  editor: Locator,
  values: { left?: string; top?: string; width?: string; length?: string },
): Promise<void> {
  const fields = {
    left: 'From left (m)',
    top: 'From top (m)',
    width: 'Width (m)',
    length: 'Length (m)',
  } as const;
  for (const [key, label] of Object.entries(fields)) {
    const value = values[key as keyof typeof values];
    if (value !== undefined) {
      await editor.getByLabel(label).fill(value);
    }
  }
}

/** Drags from one point to another with a single finger, as a phone does. */
async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let step = 1; step <= 5; step++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          x: from.x + ((to.x - from.x) * step) / 5,
          y: from.y + ((to.y - from.y) * step) / 5,
        },
      ],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function centre(locator: Locator): Promise<{ x: number; y: number }> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Chooses a day in the month a date field's calendar opens at, or in the next one, with the
 * mouse or, with `touch`, with a finger.
 */
async function chooseDay(
  page: Page,
  field: Locator,
  dayOfMonth: number,
  { nextMonth = false, touch = false } = {},
): Promise<void> {
  const press = (target: Locator) => (touch ? target.tap() : target.click());
  await press(field);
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

test.use({ hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(day(0));
  await page.setViewportSize(phone);
});

test('draws spaces, plans a crop that waits, then records it into the walk offline', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  await importFixture(page, { version: '1.0.0', gardenPlan: true });
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'Bed 1');
  await addPlanting(page, 'Lettuce');
  await addSpace(page, 'Bed 2');
  await page.getByRole('button', { name: 'Spaces' }).click();
  await addSpace(page, 'Bed 3');

  // The Plan page asks for the garden size first.
  await openPlan(page);
  await expect(page.getByRole('heading', { name: 'How big is the garden?' })).toBeVisible();
  await page.getByLabel('Width (m)').fill('12.5');
  await page.getByLabel('Length (m)').fill('8');
  await page.getByRole('button', { name: 'Save size' }).click();
  await expect(page.locator('.plan-top__size')).toHaveText('12.5 × 8 m');
  await expect(page.getByText('No space on the plan yet')).toBeVisible();

  // Bed 1 by its measurements.
  await spaceRow(page, 'Bed 1').getByRole('button', { name: 'Put on plan' }).click();
  let editor = page.getByRole('dialog', { name: 'Place Bed 1' });
  await typePlacement(editor, { left: '0', top: '0', width: '3', length: '1.5' });
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(spaceRow(page, 'Bed 1')).toContainText('Bed 1 3 × 1.5 m');

  // Bed 2 drops in a free spot; an overlap and an outside placement are refused.
  await spaceRow(page, 'Bed 2').getByRole('button', { name: 'Put on plan' }).click();
  editor = page.getByRole('dialog', { name: 'Place Bed 2' });
  await typePlacement(editor, { left: '1', top: '1' });
  await expect(editor.getByRole('alert')).toHaveText('Overlaps Bed 1. Move it or make it smaller.');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeVisible();
  await typePlacement(editor, { left: '11', top: '3' });
  await expect(editor.getByRole('alert')).toHaveText(
    'Goes past the right edge of the garden (12.5 m). Move it left or make it narrower.',
  );
  await typePlacement(editor, { left: '5' });
  await expect(editor.getByRole('alert')).toHaveCount(0);

  // Then it moves by dragging the shape and grows by its corner handle, with one finger.
  const shape = editor.locator('g.space--edited');
  const moveFrom = await centre(shape);
  await touchDrag(page, moveFrom, { x: moveFrom.x + 40, y: moveFrom.y + 30 });
  await expect(editor.getByLabel('From left (m)')).not.toHaveValue('5');
  await expect(editor.getByLabel('From top (m)')).not.toHaveValue('3');
  await expect(editor.getByLabel('Width (m)')).toHaveValue('2');
  const resizeFrom = await centre(editor.locator('g.corner'));
  await touchDrag(page, resizeFrom, { x: resizeFrom.x + 20, y: resizeFrom.y + 20 });
  await expect(editor.getByLabel('Width (m)')).not.toHaveValue('2');
  await expect(editor.getByLabel('Length (m)')).not.toHaveValue('1');
  const placed = {
    left: await editor.getByLabel('From left (m)').inputValue(),
    width: await editor.getByLabel('Width (m)').inputValue(),
    length: await editor.getByLabel('Length (m)').inputValue(),
  };
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(spaceRow(page, 'Bed 2')).toContainText(`Bed 2 ${placed.width} × ${placed.length} m`);
  expect(Number(placed.left)).toBeGreaterThan(5);

  // Bed 3 stays off the plan, and still opens on the walk.
  await expect(page.locator('.undrawn-bar')).toContainText('1 space isn’t on the plan: Bed 3');
  await expect(spaceRow(page, 'Bed 3')).toContainText('Not on the plan');
  await expect(page.getByRole('button', { name: /^Space 1: Bed 1/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Space 2: Bed 2/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Space 3/ })).toHaveCount(0);
  await spaceRow(page, 'Bed 3').locator('.row__open').click();
  await page.getByRole('button', { name: 'Open in the walk' }).click();
  await expect(spaceName(page)).toHaveText('Bed 3');

  // Plan a crop in Bed 1 from 20 to 31 May, at a point, waiting for its Lettuce to clear.
  await openPlan(page);
  await page.getByRole('button', { name: 'Plan a crop' }).click();
  const form = page.getByRole('dialog', { name: 'Plan a crop' });
  // Typing before the form takes focus would lose the crop list.
  await expect(form.getByRole('heading', { name: 'Plan a crop' })).toBeFocused();
  await form.getByLabel('Crop').fill('Plan crop');
  await page
    .getByRole('option', { name: /^Plan crop/ })
    .first()
    .click();
  await form.getByRole('combobox', { name: 'Space' }).click();
  await page.getByRole('option', { name: 'Bed 1', exact: true }).click();
  await form.getByRole('radio', { name: 'Sow' }).click();
  const formWindows = form.getByRole('region', { name: /^Sowing and planting windows/ });
  await expect(formWindows).toContainText('Sow indoors or under cover');
  await chooseDay(page, form.getByLabel('Start', { exact: true }), 20);
  await chooseDay(page, form.getByLabel('End', { exact: true }), 31);
  await form.getByRole('switch', { name: 'Wait until this space is clear' }).click();
  await expect(form).toContainText('Bed 1 has Lettuce now. The project waits until you clear it.');
  await form.getByRole('button', { name: 'Choose point' }).click();
  const point = page.getByRole('dialog', { name: 'Point in Bed 1' });
  await point.getByLabel('From left (m)').fill('1');
  await point.getByLabel('From top (m)').fill('0.5');
  await point.getByRole('button', { name: 'Use this point' }).click();
  await expect(point).toBeHidden();
  await expect(form).toContainText('1 m from left, 0.5 m from top');
  await form.getByRole('button', { name: 'Save project' }).click();
  await expect(form).toBeHidden();

  await page
    .locator('hortinis-project-list')
    .getByRole('button', { name: /Plan crop/ })
    .click();
  const project = page.getByRole('dialog', { name: 'Crop project' });
  await project.getByRole('button', { name: /^Sowing and planting windows/ }).click();
  await expect(project).toContainText('Waiting for: Lettuce');
  await expect(project.locator('.facts__window')).toHaveText('20–31 May');
  const windows = project.locator('.window');
  await expect(windows).toHaveCount(5);
  await expect(windows.first()).toContainText('Sow indoors or under cover15 March to 16 April');
  await expect(windows.first()).toContainText('France (Bordeaux) · Indoors or under cover');
  await expect(windows.first()).toContainText('Crop · Plan crop');
  await expect(windows.first()).toContainText('GROW Edible Plant Database');
  await expect(windows.first()).toContainText('Curator accepted');
  await expect(windows.first()).toContainText('Catalog 1.0.0');
  await expect(windows.last()).toContainText('Broader crop · Plan family');

  // Reschedule to 25 May – 5 June with a finger: the first window stays on the project.
  await project.getByRole('button', { name: 'Reschedule' }).tap();
  const reschedule = page.getByRole('dialog', { name: 'Reschedule' });
  await expect(reschedule).toContainText('Now: 20–31 May');
  await chooseDay(page, reschedule.getByLabel('Start', { exact: true }), 25, { touch: true });
  await chooseDay(page, reschedule.getByLabel('End', { exact: true }), 5, {
    nextMonth: true,
    touch: true,
  });
  await reschedule.getByRole('button', { name: 'Reschedule' }).tap();
  await expect(reschedule).toBeHidden();
  await expect(project.locator('.facts__window')).toHaveText(/^25 May\s–\s5 June$/);
  await expect(project.locator('.moved')).toHaveText(['Moved from 20–31 May on Tue 5 May']);
  await page.keyboard.press('Escape');
  await expect(project).toBeHidden();

  // Before its window, Tasks lists it under Coming up, and the walk does not show it yet.
  await openTasks(page);
  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('Plan crop');
  await expect(page.getByRole('region', { name: 'Today' })).toHaveCount(0);
  await openWalk(page);
  await visitSpace(page, 'Bed 1');
  // The space card has loaded once its Lettuce shows.
  await expect(page.getByRole('button', { name: 'More for Lettuce' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Planned here' })).toHaveCount(0);

  // On 26 May its window is open: Today on Tasks, Planned here on the walk, still waiting.
  await page.clock.setFixedTime(day(21));
  await page.reload();
  await expect(spaceName(page)).toHaveText('Bed 1');
  await expect(plannedHere(page)).toContainText('Plan crop');
  await expect(plannedHere(page)).toContainText('Waiting for: Lettuce');
  await openTasks(page);
  await expect(page.getByRole('region', { name: 'Today' })).toContainText('Plan crop');
  await expect(page.getByRole('region', { name: 'Coming up' })).toHaveCount(0);

  // Clearing the Lettuce takes it off the walk, keeps its history and makes the project ready.
  await openWalk(page);
  await page.getByRole('button', { name: 'More for Lettuce' }).click();
  await page.getByRole('menuitem', { name: /^Clear…/ }).click();
  const clear = page.getByRole('dialog', { name: 'Clear Lettuce' });
  await clear.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(clear).toBeHidden();
  await expect(page.locator('simple-snack-bar, .mat-mdc-snack-bar-label').first()).toContainText(
    'Lettuce cleared. Plan crop is ready.',
  );
  await expect(page.getByRole('button', { name: 'More for Lettuce' })).toHaveCount(0);
  await expect(plannedHere(page)).not.toContainText('Waiting');
  await (await navigation(page)).getByRole('link', { name: 'Activity history' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Activity history' })).toBeFocused();
  const history = page.getByRole('main');
  await expect(history).toContainText('Today · Tuesday 26 May Cleared Lettuce · Bed 1');
  await expect(history).toContainText('Tuesday 5 May Sown Lettuce · Bed 1');

  // On 28 May the sowing done the day before is recorded from the walk, with a double tap.
  await page.clock.setFixedTime(day(23));
  await openWalk(page);
  await page.reload();
  await expect(spaceName(page)).toHaveText('Bed 1');
  await expect(plannedHere(page)).toContainText('Ready');
  await plannedHere(page)
    .getByRole('button', { name: /Record sowing/ })
    .click();
  const record = page.getByRole('dialog', { name: 'Record sowing' });
  await record.getByRole('button', { name: 'Yesterday' }).click();
  await expect(record).toContainText('Adds Plan crop to Bed 1, sown Wed 27 May.');
  await record.getByRole('button', { name: 'Record sowing' }).dblclick();
  await expect(record).toBeHidden();
  // One planting, sown on the actual day, and the project leaves Planned here.
  await expect(page.locator('.planting')).toHaveText([/^Log work Plan crop Sown 27 May\s*$/]);
  await expect(plannedHere(page)).toHaveCount(0);

  // The project is Done: planned and actual days apart, and no Delete.
  await openPlan(page);
  // Done is its only group.
  await expect(page.locator('hortinis-project-list')).toHaveText(/^\s*Done 1\s+Plan crop\b/);
  await page
    .locator('hortinis-project-list')
    .getByRole('button', { name: /Plan crop/ })
    .click();
  await expect(project.locator('.facts__window')).toHaveText(/^25 May\s–\s5 June$/);
  await expect(project.locator('.facts')).toContainText('SownWed 27 May');
  await expect(project.getByRole('button', { name: 'More for this crop project' })).toHaveCount(0);
  await expect(project.getByRole('button', { name: 'Open the planting' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(project).toBeHidden();

  // Offline, the reloaded walk still has the planting.
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.goto('/walk');
  await expect(spaceName(page)).toHaveText('Bed 1');
  await expect(page.locator('.planting')).toHaveText([/^Log work Plan crop Sown 27 May\s*$/]);
});

/** Presses Tab, or Shift + Tab, until the locator has focus, as a keyboard user would. */
async function tabTo(page: Page, target: Locator, key = 'Tab'): Promise<void> {
  for (let press = 0; press < 40; press++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

/**
 * Opens a focused date field's calendar with Enter, moves forward with the right arrow to the
 * day named, such as "25 May 2026", and chooses it with Enter.
 */
async function chooseDayByKeys(page: Page, target: string): Promise<void> {
  await page.keyboard.press('Enter');
  const active = page.locator('mat-calendar .mat-calendar-body-active');
  await expect(active).toBeFocused();
  for (let press = 0; press < 40; press++) {
    const label = await active.getAttribute('aria-label');
    if (label === target) {
      break;
    }
    await page.keyboard.press('ArrowRight');
    // Each move renders before the next key counts.
    await expect(active).not.toHaveAttribute('aria-label', label!);
    await expect(active).toBeFocused();
  }
  await expect(active).toHaveAttribute('aria-label', target);
  await page.keyboard.press('Enter');
  await expect(page.locator('mat-calendar')).toBeHidden();
}

test('places a space and reschedules a crop project by keyboard alone on a desktop', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await importFixture(page, { version: '1.0.0', gardenPlan: true });
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'North bed');
  await openPlan(page);
  await page.getByLabel('Width (m)').fill('10');
  await page.getByLabel('Length (m)').fill('6');
  await page.getByRole('button', { name: 'Save size' }).click();
  await expect(page.locator('.plan-top__size')).toHaveText('10 × 6 m');

  // A project to reschedule, from 20 to 31 May.
  await page.getByRole('button', { name: 'Plan a crop' }).click();
  const form = page.getByRole('dialog', { name: 'Plan a crop' });
  await expect(form.getByRole('heading', { name: 'Plan a crop' })).toBeFocused();
  await form.getByLabel('Crop').fill('Plan crop');
  await page
    .getByRole('option', { name: /^Plan crop/ })
    .first()
    .click();
  await form.getByRole('combobox', { name: 'Space' }).click();
  await page.getByRole('option', { name: 'North bed', exact: true }).click();
  await chooseDay(page, form.getByLabel('Start', { exact: true }), 20);
  await chooseDay(page, form.getByLabel('End', { exact: true }), 31);
  await form.getByRole('button', { name: 'Save project' }).click();
  await expect(form).toBeHidden();

  // From here on, only the keyboard, from the saved project's row. Edit plan, then Put on plan
  // for North bed: it drops at the top-left corner, 2 × 1 m. Arrows move it 0.1 m, Shift +
  // arrows 1 m, Alt + arrows resize it, and Enter saves.
  await expect(
    page.locator('hortinis-project-list').getByRole('button', { name: /Plan crop/ }),
  ).toBeFocused();
  await tabTo(page, page.getByRole('button', { name: 'Edit plan' }), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await tabTo(page, page.locator('.undrawn__row').getByRole('button', { name: 'Put on plan' }));
  await page.keyboard.press('Enter');
  const panel = page.locator('.selected');
  await expect(panel.locator('.selected__name')).toHaveText('North bed');
  // The keys go to the space on the plan, before the panel.
  await tabTo(page, page.locator('.edit g[data-space]'), 'Shift+Tab');
  for (let press = 0; press < 3; press++) {
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(panel.getByLabel('From left (m)')).toHaveValue('0.3');
  await expect(panel.getByLabel('From top (m)')).toHaveValue('1');
  await expect(panel.getByLabel('Width (m)')).toHaveValue('2.1');
  await expect(panel.getByLabel('Length (m)')).toHaveValue('1');
  await page.keyboard.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('North bed is on the plan.')).toBeVisible();
  // Focus stays on the saved space, so Escape leaves Edit plan.
  await expect(page.locator('.edit g[data-space]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Edit plan' })).toBeFocused();
  await expect(page.locator('tr', { hasText: 'North bed' })).toContainText('2.1 × 1 m');

  // Open the project from the side panel and reschedule it to 25 May – 5 June.
  await tabTo(
    page,
    page.locator('hortinis-project-list').getByRole('button', { name: /Plan crop/ }),
  );
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('button', { name: 'Reschedule' }));
  await page.keyboard.press('Enter');
  const reschedule = page.getByRole('dialog', { name: 'Reschedule' });
  await expect(reschedule.getByRole('heading', { name: 'Reschedule' })).toBeFocused();
  await tabTo(page, reschedule.getByLabel('Start', { exact: true }));
  await chooseDayByKeys(page, '25 May 2026');
  await tabTo(page, reschedule.getByLabel('End', { exact: true }));
  await chooseDayByKeys(page, '5 June 2026');
  await tabTo(page, reschedule.getByRole('button', { name: 'Reschedule' }));
  await page.keyboard.press('Enter');
  await expect(reschedule).toBeHidden();
  const detail = page.locator('hortinis-project-detail');
  await expect(detail.locator('.facts__window')).toHaveText(/^25 May\s–\s5 June$/);
  await expect(detail.locator('.moved')).toHaveText(['Moved from 20–31 May on Tue 5 May']);
});

test('shows the real catalog windows of a French bean and a cucumber as written', async ({
  page,
}) => {
  test.skip(!december1Preview, 'The December 1 catalog preview directory is required.');
  test.setTimeout(180_000);
  await page.goto('/catalog-preview');
  await importDirectory(page, resolve(december1Preview!, 'catalog'));
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 30_000,
  });
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'Bed 1');
  await openPlan(page);

  for (const [crop, window] of [
    ['French bean', 'Sow or plant outdoors15 April to 16 June'],
    ['Cucumber', 'Sow or plant outdoors15 August to 30 August'],
  ] as const) {
    await page.getByRole('button', { name: 'Plan a crop' }).click();
    const form = page.getByRole('dialog', { name: 'Plan a crop' });
    await expect(form.getByRole('heading', { name: 'Plan a crop' })).toBeFocused();
    await form.getByLabel('Crop').fill(crop);
    await page
      .getByRole('option', { name: new RegExp(`^${crop}`) })
      .first()
      .click();
    await form.getByRole('combobox', { name: 'Space' }).click();
    await page.getByRole('option', { name: 'Bed 1', exact: true }).click();

    // Every window shows its region, scope, source, review status and release, as written.
    const windows = form.locator('.window');
    await expect(windows.filter({ hasText: window })).toHaveCount(1);
    for (const item of await windows.all()) {
      await expect(item.locator('.window__place')).toHaveText(/\S/);
      await expect(item.locator('.window__scope')).toHaveText(/^\s*(Variety|Crop|Broader crop) · /);
      await expect(item.locator('.source__link, .source__name')).toHaveText(/\S/);
      await expect(item.locator('.source')).toContainText(/Curator accepted|Not reviewed/);
      await expect(item.locator('.source')).toContainText('Catalog 2026.12.1-internal');
    }

    await form.getByRole('checkbox', { name: 'No date yet' }).check();
    await form.getByRole('button', { name: 'Save project' }).click();
    await expect(form).toBeHidden();
  }
  await expect(page.locator('hortinis-project-list')).toContainText('French bean');
  await expect(page.locator('hortinis-project-list')).toContainText('Cucumber');
});
