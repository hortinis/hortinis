import { expect, type Locator, type Page, test } from '@playwright/test';
import { previewFixture } from '../test/catalog-preview-fixture';
import {
  addSpace,
  calendarOpened,
  createGarden,
  expectNoHorizontalScroll,
  french,
  message,
  messageGone,
  navigation,
  phone,
  spaceName,
  waitForServiceWorker,
} from './helpers';

/** Creates a garden with the given spaces; the walk ends on the last one. */
async function startGarden(page: Page, spaces: string[]): Promise<void> {
  await page.setViewportSize(phone);
  await page.goto('/');
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Kitchen garden');
  for (const space of spaces) {
    await addSpace(page, space);
  }
}

async function visitSpace(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Spaces' }).click();
  // Match the whole name, so "Bed" does not also pick "Bed 2".
  await page
    .getByRole('dialog', { name: 'Choose a space' })
    .getByRole('button')
    .filter({ has: page.locator('.name').getByText(name, { exact: true }) })
    .click();
  await expect(spaceName(page)).toHaveText(name);
}

/** Adds an own-crop planting, planted today, to the visited space. */
async function addPlanting(page: Page, crop: string): Promise<void> {
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a planting' });
  await fillPlanting(dialog, crop);
  await dialog.getByRole('button', { name: 'Add planting' }).click();
  await expect(dialog).toBeHidden();
}

async function fillPlanting(form: Locator, crop: string, planted = 'Planted'): Promise<void> {
  await form.getByLabel(/^(Crop|Culture)$/).fill(crop);
  await form.getByRole('radio', { name: planted, exact: true }).click();
}

/**
 * The phone planting row, which opens Log work for that planting. Its name is "Log work",
 * the crop, an optional " · variety" and the start ("Planted 7 December"), so "Basil" does
 * not match "Basil Thai" and "Pepper (sweet)" stays literal.
 */
function plantingRow(page: Page, crop: string): Locator {
  return page.getByRole('button', {
    name: new RegExp(`^Log work ${escapeRegExp(crop)}( · .+)? (Planted|Sown) `),
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Adds a task due today from the Tasks page on a phone. */
async function addTaskDueToday(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: 'Add a task' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a task' });
  await dialog.getByRole('textbox', { name: 'Task' }).fill(title);
  await dialog.getByRole('button', { name: 'Choose a date' }).click();
  await calendarOpened(page);
  await page.locator('.mat-calendar-body-cell[aria-current="date"]').click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();
}

function bar(page: Page, name = 'Shortcuts'): Locator {
  return page.getByRole('navigation', { name });
}

async function openHistory(page: Page): Promise<void> {
  await (await navigation(page)).getByRole('link', { name: 'Activity history' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Activity history' })).toBeFocused();
}

/**
 * Rows of an IndexedDB store, read without Dexie. `hortinis` is the default
 * `HORTINIS_DATABASE_NAME`. A missing store fails at once instead of waiting for the timeout.
 */
async function storedRows(page: Page, store: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    async (name) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const open = indexedDB.open('hortinis');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const database = open.result;
          const fail = (error: unknown) => {
            database.close();
            reject(error instanceof Error ? error : new Error(String(error)));
          };
          try {
            const request = database.transaction(name).objectStore(name).getAll();
            request.onerror = () => fail(request.error);
            request.onsuccess = () => {
              database.close();
              resolve(request.result as Record<string, unknown>[]);
            };
          } catch (error) {
            fail(error);
          }
        };
      }),
    store,
  );
}

/** The space ID at the end of the walk URL. */
function visitedSpaceId(page: Page): string {
  return new URL(page.url()).pathname.split('/')[3]!;
}

test('records watering on the right Basil after returning from Tasks, and keeps it offline', async ({
  page,
  context,
}) => {
  // Caching the app shell for offline use can take 30 seconds or more.
  test.setTimeout(90_000);
  // 1. A garden, two spaces, a Basil in each, and enough due tasks to scroll.
  await startGarden(page, ['Herb spiral', 'Patio container']);
  const patio = visitedSpaceId(page);
  await addPlanting(page, 'Basil');
  await visitSpace(page, 'Herb spiral');
  await addPlanting(page, 'Basil');

  await bar(page).getByRole('link', { name: 'Tasks' }).click();
  for (let task = 1; task <= 10; task++) {
    await addTaskDueToday(page, `Check the beds, round ${task}`);
  }
  await expect(page.getByRole('checkbox')).toHaveCount(10);

  // 2. Visit the second space, open Tasks from the bar and scroll past its heading.
  await bar(page).getByRole('link', { name: 'Garden walk' }).click();
  await visitSpace(page, 'Patio container');
  await bar(page).getByRole('link', { name: 'Tasks' }).click();
  const tasksHeading = page.getByRole('heading', { level: 1, name: 'Tasks' });
  await expect(tasksHeading).toBeFocused();
  await page.getByRole('checkbox').last().scrollIntoViewIfNeeded();
  await expect(tasksHeading).not.toBeInViewport();
  await expect(bar(page).getByRole('link', { name: 'Garden walk' })).toBeInViewport();

  // 3. Garden walk returns to the second space; water its Basil without choosing the space.
  await bar(page).getByRole('link', { name: 'Garden walk' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeFocused();
  await expect(spaceName(page)).toHaveText('Patio container');
  await plantingRow(page, 'Basil').click();
  const logWork = page.getByRole('dialog', { name: 'Log work' });
  await expect(logWork.getByText('In Patio container')).toBeVisible();
  await expect(logWork.getByRole('combobox', { name: 'For' })).toHaveText('Basil');
  await logWork.getByRole('option', { name: 'Watering' }).click();
  await logWork.getByRole('textbox', { name: 'Water in litres (optional)' }).fill('2');
  await expect(logWork.getByText('You are logging')).toBeVisible();
  await logWork.getByRole('button', { name: 'Save' }).click();
  await expect(logWork).toBeHidden();
  await expect(plantingRow(page, 'Basil')).toBeFocused();

  // 4. Exactly one watering entry, on the second space's Basil.
  await openHistory(page);
  const entries = page.locator('.entry');
  await expect(entries).toHaveCount(3);
  const watering = entries.filter({ hasText: 'Watering' });
  await expect(watering).toHaveCount(1);
  await expect(watering).toContainText('Watering · 2 L');
  await expect(watering).toContainText('Basil · Patio container');

  const plantings = await storedRows(page, 'planting');
  expect(plantings).toHaveLength(2);
  const patioBasil = plantings.find(({ spaceId }) => spaceId === patio)!;
  const otherBasil = plantings.find(({ spaceId }) => spaceId !== patio)!;
  const waterings = (await storedRows(page, 'activity')).filter(({ kind }) => kind === 'watering');
  expect(waterings).toHaveLength(1);
  expect(waterings[0]).toMatchObject({ plantingId: patioBasil['id'], litres: 2 });
  expect(waterings[0]).not.toHaveProperty('spaceId');
  expect(waterings.some(({ plantingId }) => plantingId === otherBasil['id'])).toBe(false);

  // 5. Offline, the entry and the walk on the second space survive a reload.
  await waitForServiceWorker(page);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Activity history' })).toBeVisible();
    await expect(entries.filter({ hasText: 'Watering · 2 L' })).toHaveCount(1);
    await bar(page).getByRole('link', { name: 'Garden walk' }).click();
    await expect(spaceName(page)).toHaveText('Patio container');
    await page.reload();
    await expect(spaceName(page)).toHaveText('Patio container');
    await expect(plantingRow(page, 'Basil')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test('logs weeding for a whole space with Log work here', async ({ page }) => {
  await startGarden(page, ['Raised bed']);
  await addPlanting(page, 'Lettuce');

  const logWorkHere = page.getByRole('button', { name: 'Log work here' });
  await logWorkHere.click();
  const logWork = page.getByRole('dialog', { name: 'Log work' });
  await expect(logWork.getByRole('combobox', { name: 'For' })).toHaveText('Whole space');
  await logWork.getByRole('option', { name: 'Weeding' }).click();
  await logWork.getByRole('button', { name: 'Save' }).click();
  await expect(logWork).toBeHidden();
  await expect(logWorkHere).toBeFocused();

  await openHistory(page);
  const weeding = page.locator('.entry').filter({ hasText: 'Weeding' });
  await expect(weeding).toHaveCount(1);
  await expect(weeding.locator('.entry__target')).toHaveText('Raised bed');
  const [activity] = (await storedRows(page, 'activity')).filter(({ kind }) => kind === 'weeding');
  expect(activity).toHaveProperty('spaceId');
  expect(activity).not.toHaveProperty('plantingId');
});

test('adds a planting from Log work and keeps the pending entry, or cancels the step', async ({
  page,
}) => {
  await startGarden(page, ['Raised bed']);
  await addPlanting(page, 'Basil');

  await page.getByRole('button', { name: 'Log work here' }).click();
  const dialog = page.getByRole('dialog');
  const forField = dialog.getByRole('combobox', { name: 'For' });
  const feeding = dialog.getByRole('option', { name: 'Feeding' });
  const note = dialog.getByRole('textbox', { name: 'Note (optional)' });
  await feeding.click();
  await note.fill('Comfrey tea');
  const stepTitle = dialog.getByRole('heading', { name: 'Add a planting' });

  async function openStep(): Promise<void> {
    await forField.click();
    await page.getByRole('option', { name: 'Add a planting…' }).click();
    await expect(stepTitle).toBeVisible();
    await expect(dialog).toContainText('Your work entry (Feeding) is kept.');
  }
  async function expectPendingEntry(target: string): Promise<void> {
    await expect(dialog.getByRole('heading', { name: 'Log work' })).toBeVisible();
    await expect(forField).toHaveText(target);
    await expect(feeding).toHaveAttribute('aria-selected', 'true');
    await expect(note).toHaveValue('Comfrey tea');
  }

  // Cancel, Back and Escape each return to Log work as it was, writing nothing.
  await openStep();
  await dialog.getByLabel('Crop').fill('Chard');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expectPendingEntry('Whole space');
  await openStep();
  await dialog.getByRole('button', { name: 'Back to Log work' }).click();
  await expectPendingEntry('Whole space');
  await openStep();
  await page.keyboard.press('Escape');
  await expectPendingEntry('Whole space');
  expect(await storedRows(page, 'planting')).toHaveLength(1);

  // Adding the planting selects it and keeps every pending field.
  await openStep();
  await fillPlanting(dialog, 'Chard');
  await dialog.getByRole('button', { name: 'Add planting' }).click();
  await expectPendingEntry('Chard');
  await expect(dialog.getByText('New planting, added to this space.')).toBeVisible();
  await expect(forField).toBeFocused();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(plantingRow(page, 'Chard')).toBeVisible();

  await openHistory(page);
  const entries = page.locator('.entry');
  await expect(entries.filter({ hasText: 'Feeding' })).toContainText('Chard · Raised bed');
  await expect(entries.filter({ hasText: 'Feeding' })).toContainText('Comfrey tea');
  await expect(entries.filter({ hasText: 'Planted' })).toHaveCount(2);
});

test('picks a crop and a variety from the synthetic catalog', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/catalog-preview');
  await page.getByLabel('Catalog preview files').setInputFiles(
    [...previewFixture({ version: '1.0.0' })].map(([name, buffer]) => ({
      name,
      buffer,
      mimeType: name.endsWith('.gz') ? 'application/gzip' : 'application/json',
    })),
  );
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.');

  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'Greenhouse');
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a planting' });
  await expect(dialog.getByText('Search the catalog or type your own name.')).toBeVisible();
  await dialog.getByLabel('Crop').fill('fixture');
  await page.getByRole('option', { name: /Fixture plant/ }).click();
  await expect(dialog.getByLabel('Crop')).toHaveValue('Fixture plant');
  await dialog.getByLabel('Variety (optional)').click();
  await page.getByRole('option', { name: 'Fixture cultivar' }).click();
  await dialog.getByRole('radio', { name: 'Sown', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add planting' }).click();
  await expect(dialog).toBeHidden();

  await expect(plantingRow(page, 'Fixture plant')).toContainText(
    'Fixture plant · Fixture cultivar',
  );
  const [planting] = await storedRows(page, 'planting');
  expect(planting).toMatchObject({
    crop: { source: 'catalog', subjectId: 'plant', release: '1.0.0' },
    variety: { source: 'catalog', subjectId: 'cultivar' },
  });
});

test('undoes Mark done, and deleting the Done entry reopens the task', async ({ page }) => {
  await page.clock.install();
  await startGarden(page, ['Raised bed']);
  await bar(page).getByRole('link', { name: 'Tasks' }).click();
  await addTaskDueToday(page, 'Stake tomatoes');
  await addTaskDueToday(page, 'Net the brassicas');

  const checkbox = page.getByRole('checkbox', { name: 'Mark done: Stake tomatoes' });
  // The change handler resets the checkbox and the next render ticks it again, before the
  // write is awaited; `check()` reads the state at once and can see it unticked, so click and
  // wait. The Done message is what confirms the write.
  async function markDone(): Promise<void> {
    await checkbox.click();
    await expect(checkbox).toBeChecked();
    await expect(message(page)).toContainText('Done: Stake tomatoes');
  }
  await markDone();
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(checkbox).not.toBeChecked();
  await expect(checkbox).toBeFocused();
  expect((await storedRows(page, 'activity')).filter(({ kind }) => kind === 'task-done')).toEqual(
    [],
  );

  // Once its message closes, the completed task leaves the list; its entry stays in history.
  await markDone();
  await messageGone(page);
  await expect(checkbox).toHaveCount(0);

  await openHistory(page);
  const done = page.locator('.entry').filter({ hasText: 'Done: Stake tomatoes' });
  await done.getByRole('button', { name: 'More for Done: Stake tomatoes' }).click();
  await expect(page.getByRole('menu')).toContainText('Its task opens again.');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(message(page)).toContainText('Entry deleted. The task is open again.');
  await expect(done).toHaveCount(0);

  await messageGone(page);
  await bar(page).getByRole('link', { name: 'Tasks' }).click();
  const today = page.getByRole('region', { name: 'Today' });
  await expect(today.getByRole('checkbox')).toHaveCount(2);
  await expect(checkbox).not.toBeChecked();
});

test.describe('across local midnight', () => {
  test.use({ timezoneId: 'Europe/Paris' });

  /**
   * Starts the clock on the morning of 7 December, so setup has hours of real time before
   * midnight; `crossMidnight` then makes the crossing itself depend only on the test.
   */
  async function installMorningClock(page: Page): Promise<void> {
    await page.clock.install({ time: new Date('2026-12-07T08:00:00+01:00') });
  }

  /** Jumps to just before midnight, runs past it, then lets time flow again. */
  async function crossMidnight(page: Page): Promise<void> {
    await page.clock.pauseAt(new Date('2026-12-07T23:59:50+01:00'));
    await page.clock.runFor('00:20');
    await page.clock.resume();
  }

  test('moves Today to Overdue and Coming up to Today while Tasks stays open', async ({ page }) => {
    await installMorningClock(page);
    await startGarden(page, ['Raised bed']);
    await bar(page).getByRole('link', { name: 'Tasks' }).click();
    await addTaskDueToday(page, 'Water the seedlings');
    await page.getByRole('button', { name: 'Add a task' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a task' });
    await dialog.getByRole('textbox', { name: 'Task' }).fill('Sow radishes');
    await dialog.getByRole('button', { name: 'Choose a date' }).click();
    await calendarOpened(page);
    // 8 December follows the 7th in the same calendar row.
    await page
      .locator('td:has(.mat-calendar-body-cell[aria-current="date"]) + td .mat-calendar-body-cell')
      .click();
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden();

    const group = (name: string) => page.getByRole('region', { name, exact: true });
    await expect(group('Today')).toContainText('Water the seedlings');
    await expect(group('Coming up')).toContainText('Sow radishes');
    await expect(group('Overdue')).toHaveCount(0);

    await crossMidnight(page);
    await expect(group('Overdue')).toContainText('Water the seedlings');
    await expect(group('Today')).toContainText('Sow radishes');
    await expect(group('Coming up')).toHaveCount(0);
  });

  test('moves an entry from Today to Yesterday while Activity history stays open', async ({
    page,
  }) => {
    await installMorningClock(page);
    await startGarden(page, ['Raised bed']);
    await page.getByRole('button', { name: 'Log work here' }).click();
    const logWork = page.getByRole('dialog', { name: 'Log work' });
    await logWork.getByRole('option', { name: 'Weeding' }).click();
    await logWork.getByRole('button', { name: 'Save' }).click();
    await expect(logWork).toBeHidden();

    await openHistory(page);
    const day = page.locator('.day').filter({ hasText: 'Weeding' }).getByRole('heading');
    await expect(day).toHaveText(/^Today · /);

    await crossMidnight(page);
    await expect(day).toHaveText(/^Yesterday · /);
  });
});

test('returns focus after route changes and after closing each dialog with Escape', async ({
  page,
}) => {
  await startGarden(page, ['Raised bed']);
  await addPlanting(page, 'Basil');

  // Log work, from a planting and from the space; the step closes before the dialog.
  const row = plantingRow(page, 'Basil');
  await row.click();
  await expect(page.getByRole('dialog', { name: 'Log work' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toBeFocused();

  const logWorkHere = page.getByRole('button', { name: 'Log work here' });
  await logWorkHere.click();
  const forField = page.getByRole('combobox', { name: 'For' });
  await forField.click();
  await page.getByRole('option', { name: 'Add a planting…' }).click();
  await expect(page.getByRole('heading', { name: 'Add a planting' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(forField).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(logWorkHere).toBeFocused();

  // Add a planting, Change planting and the Remove confirmation.
  const addButton = page.getByRole('button', { name: 'Add a planting' });
  await addButton.click();
  await expect(page.getByRole('dialog', { name: 'Add a planting' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(addButton).toBeFocused();

  const more = page.getByRole('button', { name: 'More for Basil' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Change' }).click();
  await expect(page.getByRole('dialog', { name: 'Change planting' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(more).toBeFocused();

  // With more than its Planted entry, removing the planting asks first.
  await row.click();
  await page.getByRole('option', { name: 'Weeding' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await more.click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(page.getByRole('dialog', { name: 'Remove Basil?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(more).toBeFocused();

  // Add task and Change task on Tasks.
  await bar(page).getByRole('link', { name: 'Tasks' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
  const addTask = page.getByRole('button', { name: 'Add a task' });
  await addTask.click();
  await expect(page.getByRole('dialog', { name: 'Add a task' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(addTask).toBeFocused();
  await addTaskDueToday(page, 'Stake tomatoes');
  const task = page.getByRole('button', { name: /^Stake tomatoes/ });
  await task.click();
  await expect(page.getByRole('dialog', { name: 'Change task' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(task).toBeFocused();

  // Change the planting from Activity history.
  await openHistory(page);
  const entryMore = page.getByRole('button', { name: 'More for Planted' });
  await entryMore.click();
  await page.getByRole('menuitem', { name: 'Change the planting' }).click();
  await expect(page.getByRole('dialog', { name: 'Change planting' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(entryMore).toBeFocused();

  await bar(page).getByRole('link', { name: 'Garden walk' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeFocused();
});

/** Checks that nothing in an open dialog scrolls sideways. */
async function expectDialogFits(dialog: Locator): Promise<void> {
  const overflow = await dialog.evaluate((element) =>
    [element, ...element.querySelectorAll('*')].some(
      (child) =>
        ['auto', 'scroll'].includes(getComputedStyle(child).overflowX) &&
        child.scrollWidth > child.clientWidth + 1,
    ),
  );
  expect(overflow, 'no horizontal scroll in the dialog').toBe(false);
}

test('records watering in French at 320 px without horizontal scroll', async ({ page }) => {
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
  await addSpace(page, 'Bac à fraises sous le grand cerisier', french);

  await page.getByRole('button', { name: 'Ajouter une plantation' }).click();
  const add = page.getByRole('dialog', { name: 'Ajouter une plantation' });
  await fillPlanting(add, 'Basilic à grandes feuilles', 'Plantation');
  await expectDialogFits(add);
  await add.getByRole('button', { name: 'Ajouter la plantation' }).click();
  await expect(add).toBeHidden();
  await expectNoHorizontalScroll(page);

  await page.getByRole('button', { name: /^Noter un travail Basilic/ }).click();
  const logWork = page.getByRole('dialog', { name: 'Noter un travail' });
  await logWork.getByRole('option', { name: 'Arrosage' }).click();
  await logWork.getByRole('textbox', { name: 'Eau en litres (facultatif)' }).fill('1,5');
  await expect(logWork.getByText('Vous notez')).toBeVisible();
  await expectDialogFits(logWork);
  await logWork.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(logWork).toBeHidden();

  await bar(page, 'Raccourcis').getByRole('link', { name: french.tasks }).click();
  await expect(page.getByRole('heading', { level: 1, name: french.tasks })).toBeFocused();
  await expectNoHorizontalScroll(page);

  await (await navigation(page)).getByRole('link', { name: french.history }).click();
  await expect(page.getByRole('heading', { level: 1, name: french.history })).toBeFocused();
  const watering = page.locator('.entry').filter({ hasText: 'Arrosage' });
  await expect(watering).toContainText('Arrosage · 1,5 L');
  await expect(watering).toContainText(
    'Basilic à grandes feuilles · Bac à fraises sous le grand cerisier',
  );
  await expectNoHorizontalScroll(page);

  await bar(page, 'Raccourcis').getByRole('link', { name: french.walk }).click();
  await expect(spaceName(page)).toHaveText('Bac à fraises sous le grand cerisier');
  await expectNoHorizontalScroll(page);
});
