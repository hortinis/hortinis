import { expect, type Locator, type Page, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  addSpace,
  createGarden,
  english,
  expectNoHorizontalScroll,
  french,
  importDirectory,
  importFixture,
  installCatalog,
  navigation,
  phone,
  type Words,
  waitForOfflineShell,
  waitForServiceWorker,
} from './helpers';

/**
 * Garden walk milestone 3 acceptance: checks in Log work, the suggestions they lead to, the
 * responses, the sowing checks and their durability, on a production build with the synthetic
 * catalog's garden-check records. Each test starts on 16 June 2026, mid-morning local time,
 * and moves the clock by whole days.
 */

/** Mid-morning of the scenario's day `offset`, counted from 16 June 2026. */
function day(offset: number): Date {
  return new Date(2026, 5, 16 + offset, 10);
}

/** "16 June", or "Tuesday 16 June" with `weekday`, as the app writes the scenario's day `offset`. */
function dayLabel(offset: number, weekday?: 'long'): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday,
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(Date.UTC(2026, 5, 16 + offset));
}

/** Sets the browser's clock to the scenario's day `offset`; the next load reads it. */
async function setDay(page: Page, offset: number): Promise<void> {
  await page.clock.setFixedTime(day(offset));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface PlantingSpec {
  /** The crop name, from the catalog unless `own` is set. */
  crop: string;
  /** What to type to find a catalog crop; the crop name by default. */
  search?: string;
  /** The gardener's own crop name rather than a catalog crop. */
  own?: boolean;
  /** A catalog variety. */
  variety?: string;
  start?: 'Sown' | 'Planted';
}

/** Adds a planting, sown today unless said otherwise, to the visited space. */
async function addPlanting(page: Page, planting: PlantingSpec): Promise<void> {
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const add = page.getByRole('dialog', { name: 'Add a planting' });
  // The dialog focuses itself once open; typing earlier would lose the crop list.
  await expect(add).toBeFocused();
  await add
    .getByLabel('Crop')
    .fill(planting.own ? planting.crop : (planting.search ?? planting.crop));
  await page
    .getByRole('option', {
      name: planting.own
        ? `Use “${planting.crop}” as your own crop`
        : new RegExp(`^${escapeRegExp(planting.crop)}`),
    })
    .click();
  if (planting.variety) {
    await add.getByLabel('Variety (optional)').click();
    await page.getByRole('option', { name: planting.variety, exact: true }).click();
  }
  await add.getByRole('radio', { name: planting.start ?? 'Sown', exact: true }).click();
  await add.getByRole('button', { name: 'Add planting' }).click();
  await expect(add).toBeHidden();
}

/**
 * The phone planting row, which opens Log work. `label` is the crop with its optional
 * " · variety", so "Check crop" does not match "Check growing type".
 */
function plantingRow(page: Page, label: string): Locator {
  return page.getByRole('button', {
    name: new RegExp(`^Log work ${escapeRegExp(label)} (Sown|Planted) `),
  });
}

/** Opens Log work on a planting, answers Soil near the roots, and saves. */
async function logCheck(page: Page, label: string, answer: 'Dry' | 'Moist'): Promise<Locator> {
  await plantingRow(page, label).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Log work' })).toBeVisible();
  await dialog
    .getByRole('listbox', { name: 'Soil near the roots' })
    .getByRole('option', { name: answer })
    .click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  return dialog;
}

/** Records Dry on a planting and waits for its suggestion in Log work. */
async function logDry(page: Page, label: string, crop = label.split(' · ')[0]!): Promise<Locator> {
  const dialog = await logCheck(page, label, 'Dry');
  await expect(dialog.getByRole('heading', { name: `Water ${crop}` })).toBeVisible();
  return dialog;
}

/** Leaves a suggestion unanswered: Escape closes it. */
async function decideLater(page: Page, dialog: Locator): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

function shortcut(page: Page, name: string, words: Words = english): Locator {
  const shortcuts = words === english ? 'Shortcuts' : 'Raccourcis';
  return page.getByRole('navigation', { name: shortcuts }).getByRole('link', { name });
}

async function openTasks(page: Page, words: Words = english): Promise<void> {
  await shortcut(page, words.tasks, words).click();
  await expect(page.getByRole('heading', { level: 1, name: words.tasks })).toBeFocused();
}

async function openWalk(page: Page): Promise<void> {
  await shortcut(page, 'Garden walk').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeFocused();
}

async function openHistory(page: Page): Promise<void> {
  await (await navigation(page)).getByRole('link', { name: 'Activity history' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Activity history' })).toBeFocused();
}

function suggestionsGroup(page: Page, name = 'Suggestions'): Locator {
  return page.getByRole('region', { name, exact: true });
}

/**
 * Checks that Tasks lists no suggestion, once it has read its tasks and suggestions: the
 * heading also shows while it loads, so wait for the empty state, a task group or the
 * reminders panel first.
 */
async function expectNoSuggestions(page: Page): Promise<void> {
  const loaded = page
    .getByRole('heading', { level: 2, name: english.noTasks })
    .or(page.locator('section.group'))
    .or(page.getByRole('button', { name: /^Reminders and dismissed/ }));
  await expect(loaded.first()).toBeVisible();
  await expect(suggestionsGroup(page).getByRole('button')).toHaveCount(0);
}

/** A row under Suggestions on Tasks, by its title. */
function suggestionRow(page: Page, title: string): Locator {
  return suggestionsGroup(page).getByRole('button', {
    name: new RegExp(`^${escapeRegExp(title)}`),
  });
}

function message(page: Page): Locator {
  return page.locator('mat-snack-bar-container');
}

/** Waits for the current message to close, so the next one is the one checked. */
async function messageGone(page: Page): Promise<void> {
  await expect(message(page)).toBeHidden({ timeout: 15_000 });
}

/** Installs the synthetic catalog, then creates a garden with one space and the plantings. */
async function startGarden(page: Page, plantings: PlantingSpec[]): Promise<void> {
  await installCatalog(page, true);
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'East bed');
  for (const planting of plantings) {
    await addPlanting(page, planting);
  }
}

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

test.beforeEach(async ({ page }) => {
  await setDay(page, 0);
  await page.setViewportSize(phone);
});

test('keeps variety guidance, crop guidance and the dated observation apart', async ({ page }) => {
  test.setTimeout(120_000);
  await startGarden(page, [
    { crop: 'Check growing type', search: 'check growing', variety: 'Check cultivar' },
    { crop: 'Check crop', search: 'check crop' },
    { crop: 'Bare crop', search: 'bare' },
    { crop: 'Lemon thyme', own: true },
  ]);

  // A catalog variety with its own guidance, under a growing type whose broader crop has some.
  const dialog = await logDry(page, 'Check growing type · Check cultivar');
  const observation = dialog.locator('.ev--observation');
  await expect(observation).toContainText('Your observation');
  await expect(observation).toContainText('Soil near the roots: Dry');
  await expect(observation).toContainText(
    `Today, ${dayLabel(0)} · Check growing type · Check cultivar`,
  );
  const variety = dialog.locator('.ev--variety');
  await expect(variety).toHaveCount(1);
  await expect(variety).toContainText('Variety guidance · Check cultivar');
  await expect(variety).toContainText('Keep the seedbed moist until emergence.');
  await expect(variety).toContainText('Stage:sowing to emergence');
  await expect(variety).toContainText('Fixture plant database');
  const crop = dialog.locator('.ev--crop');
  await expect(crop).toHaveCount(1);
  await expect(crop).toContainText('Crop guidance · Check crop');
  await expect(crop).toContainText('Keep moisture steady.');
  await expect(crop).toContainText('Setting:Outdoor soil culture');
  await expect(crop).toContainText('Qualification:No local dose');
  await expect(crop.getByRole('link', { name: /seeds\.example/ })).toHaveAttribute(
    'href',
    'https://www.seeds.example/carrot',
  );
  for (const block of [variety, crop]) {
    await expect(block).toContainText('Curator accepted');
    await expect(block).toContainText('Catalog 1.0.0');
  }
  await decideLater(page, dialog);

  // Crop-level guidance only: no variety block and no missing-variety line.
  const cropOnly = await logDry(page, 'Check crop');
  await expect(cropOnly.locator('.ev--crop')).toHaveCount(1);
  await expect(cropOnly.locator('.ev--crop')).toContainText('Keep moisture steady.');
  await expect(cropOnly.locator('.ev--variety')).toHaveCount(0);
  await expect(cropOnly.locator('.missing')).toHaveCount(0);
  await decideLater(page, cropOnly);

  // A catalog crop without guidance, and a crop the gardener named: the observation alone.
  const bare = await logDry(page, 'Bare crop');
  await expect(bare.locator('.ev--observation')).toContainText('Soil near the roots: Dry');
  await expect(bare).toContainText('No watering guidance for Bare crop in the installed catalog.');
  await expect(bare).toContainText('This suggestion rests on your observation alone.');
  await expect(bare.locator('.ev--variety, .ev--crop')).toHaveCount(0);
  await decideLater(page, bare);

  const own = await logDry(page, 'Lemon thyme');
  await expect(own).toContainText(
    '“Lemon thyme” is your own crop name, so the catalog has no guidance for it.',
  );
  await expect(own).toContainText('This suggestion rests on your observation alone.');
  await expect(own.locator('.ev--variety, .ev--crop')).toHaveCount(0);
  await decideLater(page, own);
});

test('responds to Dry: record, add to tasks with Undo and Mark done, remind, dismiss', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startGarden(page, [
    { crop: 'Carrot', own: true },
    { crop: 'Beetroot', own: true },
    { crop: 'Chard', own: true },
    { crop: 'Leek', own: true },
  ]);

  // Record watering now: one Watering entry linked to the check.
  let dialog = await logDry(page, 'Carrot');
  await dialog.getByRole('button', { name: 'Record watering' }).click();
  await expect(dialog.getByRole('heading', { name: 'Record watering' })).toBeVisible();
  await expect(dialog).toContainText('This watering answers the suggestion “Water Carrot”.');
  await dialog.getByRole('textbox', { name: 'Water in litres (optional)' }).fill('3');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText('Watering recorded: Carrot');
  await messageGone(page);

  // Add to tasks, then Undo: no task, and the suggestion is back.
  dialog = await logDry(page, 'Beetroot');
  await dialog.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText('Added to today’s tasks: Water Beetroot');
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await messageGone(page);
  await openTasks(page);
  await expect(suggestionRow(page, 'Water Beetroot')).toContainText('Soil dry today');
  await expect(page.getByRole('checkbox', { name: /Water Beetroot/ })).toHaveCount(0);

  // Add to tasks from Tasks, then Mark done: one Watering entry, linked to the task.
  await suggestionRow(page, 'Water Beetroot').click();
  dialog = page.getByRole('dialog', { name: 'Water Beetroot' });
  await dialog.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(dialog).toBeHidden();
  await messageGone(page);
  const today = page.getByRole('region', { name: 'Today', exact: true });
  await expect(today).toContainText('From a suggestion · Mark done records Watering');
  const checkbox = page.getByRole('checkbox', {
    name: 'Mark done: Water Beetroot. Records Watering.',
  });
  await checkbox.click();
  await expect(message(page)).toContainText('Watering recorded: Beetroot');
  await messageGone(page);

  // Remind me later, then Change date: the reminder comes back on its day.
  await openWalk(page);
  dialog = await logDry(page, 'Chard');
  await dialog.getByRole('button', { name: 'Remind me later' }).click();
  await dialog.getByRole('button', { name: 'In 3 days' }).click();
  await dialog.getByRole('button', { name: 'Set reminder' }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText(`Reminder set for`);
  await expect(message(page)).toContainText(dayLabel(3));
  await messageGone(page);

  // Doesn't apply here: a later Dry suggests nothing until Restore.
  dialog = await logDry(page, 'Leek');
  await dialog.getByRole('button', { name: 'Doesn’t apply here' }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText('No more watering suggestions for Leek.');
  await messageGone(page);
  dialog = await logCheck(page, 'Leek', 'Dry');
  await expect(dialog).toBeHidden();

  await openTasks(page);
  await expectNoSuggestions(page);
  await page.getByRole('button', { name: /^Reminders and dismissed/ }).click();
  const reminder = page.locator('[data-reminder]');
  await expect(reminder).toContainText('Water Chard');
  await expect(reminder).toContainText(`Comes back ${dayLabel(3, 'long')}`);
  await reminder.getByRole('button', { name: 'Change date' }).click();
  const change = page.getByRole('dialog', { name: 'Change reminder date' });
  await change.getByRole('button', { name: 'Tomorrow' }).click();
  await change.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(change).toBeHidden();
  await expect(reminder).toContainText(`Comes back ${dayLabel(1, 'long')}`);
  await messageGone(page);

  const dismissed = page.locator('[data-dismissal]');
  await expect(dismissed).toContainText('Watering suggestions');
  await expect(dismissed).toContainText('Leek');
  await dismissed.getByRole('button', { name: 'Restore' }).click();
  await expect(message(page)).toContainText('Watering suggestions restored for Leek.');
  await expect(dismissed).toHaveCount(0);
  await messageGone(page);

  // The next day, the reminder is due, and Leek can suggest again.
  await setDay(page, 1);
  await page.reload();
  await expect(suggestionRow(page, 'Water Chard')).toContainText(
    `Reminder · soil dry on ${dayLabel(0)}`,
  );
  await openWalk(page);
  dialog = await logDry(page, 'Leek');
  await decideLater(page, dialog);

  // History: one Watering from the suggestion, one from the task, and each check.
  await openHistory(page);
  const entries = page.locator('.entry');
  const watering = entries.filter({ hasText: 'Watering' });
  await expect(watering).toHaveCount(2);
  await expect(watering.filter({ hasText: 'Carrot' })).toContainText('Watering · 3 L');
  await expect(watering.filter({ hasText: 'Carrot' })).toContainText('After the dry-soil check');
  await expect(watering.filter({ hasText: 'Beetroot' })).toContainText('Task: Water Beetroot');
  await expect(entries.filter({ hasText: 'Checked soil near the roots: Dry' })).toHaveCount(6);
});

test('suggests nothing from Moist, no check or a removed planting, and closes on Moist or delete', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await startGarden(page, [
    { crop: 'Carrot', own: true },
    { crop: 'Beetroot', own: true },
    { crop: 'Chard', own: true },
    { crop: 'Leek', own: true },
    { crop: 'Radish', own: true },
  ]);

  // Moist alone, and work without a check, suggest nothing.
  let dialog = await logCheck(page, 'Carrot', 'Moist');
  await expect(dialog).toBeHidden();
  await plantingRow(page, 'Beetroot').click();
  dialog = page.getByRole('dialog', { name: 'Log work' });
  await dialog.getByRole('option', { name: 'Weeding' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await openTasks(page);
  await expectNoSuggestions(page);
  await openWalk(page);
  await expect(page.locator('.mark')).toHaveCount(0);

  // Moist after Dry closes the unanswered suggestion.
  dialog = await logDry(page, 'Chard');
  await decideLater(page, dialog);
  await plantingRow(page, 'Chard').click();
  dialog = page.getByRole('dialog', { name: 'Log work' });
  await dialog
    .getByRole('listbox', { name: 'Soil near the roots' })
    .getByRole('option', { name: 'Moist' })
    .click();
  await expect(dialog).toContainText('Closes the open suggestion “Water Chard”.');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText('Saved. “Water Chard” is no longer suggested.');
  await messageGone(page);

  // A removed planting takes its suggestion with it.
  dialog = await logDry(page, 'Leek');
  await decideLater(page, dialog);
  await page.getByRole('button', { name: 'More for Leek' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  const remove = page.getByRole('dialog', { name: 'Remove Leek?' });
  await remove.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(remove).toBeHidden();
  await messageGone(page);

  dialog = await logDry(page, 'Radish');
  await decideLater(page, dialog);
  await openTasks(page);
  await expect(suggestionsGroup(page).getByRole('button')).toHaveCount(1);
  await expect(suggestionRow(page, 'Water Radish')).toBeVisible();

  // Deleting the Dry entry closes the suggestion; Undo opens it again.
  await openHistory(page);
  const radishDry = page
    .locator('.entry')
    .filter({ hasText: 'Checked soil near the roots: Dry' })
    .filter({ hasText: 'Radish' });
  const more = radishDry.getByRole('button', {
    name: 'More for Checked soil near the roots: Dry',
  });
  await more.click();
  await expect(page.getByRole('menu')).toContainText('Its suggestion closes');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(message(page)).toContainText('Entry deleted.');
  await expect(radishDry).toHaveCount(0);
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(radishDry).toHaveCount(1);
  await messageGone(page);
  await openTasks(page);
  await expect(suggestionRow(page, 'Water Radish')).toBeVisible();

  await openHistory(page);
  await more.click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(radishDry).toHaveCount(0);
  await messageGone(page);
  await openTasks(page);
  await expectNoSuggestions(page);
});

test('a Dry check after a settled suggestion opens a new one', async ({ page }) => {
  await startGarden(page, [{ crop: 'Carrot', own: true }]);
  const dialog = await logDry(page, 'Carrot');
  await dialog.getByRole('button', { name: 'Record watering' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await messageGone(page);
  await openTasks(page);
  await expectNoSuggestions(page);

  await setDay(page, 1);
  await page.goto('/walk');
  const again = await logDry(page, 'Carrot');
  await expect(again.getByRole('status')).toHaveText('Saved: soil near the roots dry, today.');
  await decideLater(page, again);
  await openTasks(page);
  await expect(suggestionRow(page, 'Water Carrot')).toContainText('Soil dry today');
});

test('accepting twice, or from two pages at once, adds one task', async ({ page, context }) => {
  test.setTimeout(120_000);
  await startGarden(page, [
    { crop: 'Carrot', own: true },
    { crop: 'Beetroot', own: true },
  ]);

  // A double tap on Add to tasks.
  const dialog = await logDry(page, 'Carrot');
  await dialog.getByRole('button', { name: 'Add to tasks' }).dblclick();
  await expect(dialog).toBeHidden();
  await messageGone(page);

  // The same suggestion open on two pages, accepted on both at once.
  const beetroot = await logDry(page, 'Beetroot');
  await decideLater(page, beetroot);
  await openTasks(page);
  const other = await context.newPage();
  await other.setViewportSize(phone);
  await other.goto(page.url());
  await expect(other.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  const dialogs = [];
  for (const each of [page, other]) {
    await suggestionRow(each, 'Water Beetroot').click();
    const opened = each.getByRole('dialog', { name: 'Water Beetroot' });
    await expect(opened.getByRole('button', { name: 'Add to tasks' })).toBeEnabled();
    dialogs.push(opened);
  }
  // Plain DOM clicks land on both pages before either sees the other's write.
  await Promise.all(
    dialogs.map((opened) =>
      opened
        .getByRole('button', { name: 'Add to tasks' })
        .evaluate((button: HTMLElement) => button.click()),
    ),
  );
  // One page adds the task; the other sees the suggestion answered, and both close.
  for (const opened of dialogs) {
    await expect(opened).toBeHidden();
  }
  await other.close();

  await page.reload();
  const today = page.getByRole('region', { name: 'Today', exact: true });
  await expect(today.getByRole('checkbox', { name: /^Mark done: Water Carrot/ })).toHaveCount(1);
  await expect(today.getByRole('checkbox', { name: /^Mark done: Water Beetroot/ })).toHaveCount(1);
  await expectNoSuggestions(page);
});

test('asks whether a sowing came up, then when it is ready to harvest', async ({ page }) => {
  test.setTimeout(240_000);
  await startGarden(page, [
    { crop: 'Check crop', search: 'check crop' },
    { crop: 'Check growing type', search: 'check growing' },
    { crop: 'Transplant crop', search: 'transplant', start: 'Planted' },
  ]);
  const emergence = 'Has Check crop come up?';
  const harvest = 'Is Check crop ready to harvest?';

  async function tasksOn(offset: number): Promise<void> {
    await setDay(page, offset);
    await page.goto('/tasks');
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  }

  // Check crop germinates in 3 to 4 days: nothing on day 3, the check on day 4.
  await tasksOn(3);
  await expectNoSuggestions(page);
  await tasksOn(4);
  await expect(suggestionRow(page, emergence)).toContainText(
    `Sown ${dayLabel(0)} · due since ${dayLabel(4)}`,
  );
  // The growing type counts from its broader crop; a planted crop gets no emergence check.
  await expect(suggestionRow(page, 'Has Check growing type come up?')).toBeVisible();
  await expect(suggestionsGroup(page)).not.toContainText('Transplant crop');

  let dialog = page.getByRole('dialog', { name: emergence });
  await suggestionRow(page, emergence).click();
  await expect(dialog.locator('.ev--crop')).toContainText('Germination: 3 to 4 days at 26 °C');
  await expect(dialog.locator('.ev--crop')).toContainText(
    `Due ${dayLabel(4)}: sown ${dayLabel(0)} + 4 days.`,
  );
  await expect(dialog.locator('.ev--crop')).toContainText('Fixture plant database');
  await dialog.getByRole('button', { name: 'Not yet' }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText(`Hortinis asks again on`);
  await expect(message(page)).toContainText(dayLabel(7));
  await messageGone(page);

  // Nothing came up ends both checks of the growing type.
  dialog = page.getByRole('dialog', { name: 'Has Check growing type come up?' });
  await suggestionRow(page, 'Has Check growing type come up?').click();
  await dialog.getByRole('button', { name: 'Nothing came up' }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText('Recorded: nothing came up for Check growing type.');
  await messageGone(page);

  // Not yet asks again 3 days later.
  await tasksOn(6);
  await expectNoSuggestions(page);
  await tasksOn(7);
  await expect(suggestionRow(page, emergence)).toContainText(`Reminder · due since ${dayLabel(4)}`);

  // Came up today: the harvest check counts 4 weeks from that day. A step renames the dialog.
  dialog = page.getByRole('dialog');
  await suggestionRow(page, emergence).click();
  await dialog.getByRole('button', { name: 'Came up', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Came up' })).toBeVisible();
  await expect(dialog).toContainText(`Next: “${harvest}” from ${dayLabel(35)}.`);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText('Check crop came up today. Recorded.');
  await messageGone(page);

  await tasksOn(34);
  await expectNoSuggestions(page);
  await tasksOn(35);
  await expect(suggestionRow(page, harvest)).toContainText(
    `Came up ${dayLabel(7)} · due since ${dayLabel(35)}`,
  );
  await expect(suggestionsGroup(page)).not.toContainText('Check growing type');

  // Not yet, with a date to ask again.
  dialog = page.getByRole('dialog');
  await suggestionRow(page, harvest).click();
  await expect(dialog.locator('.ev--crop')).toContainText(
    `Due ${dayLabel(35)}: came up ${dayLabel(7)} + 4 weeks.`,
  );
  await dialog.getByRole('button', { name: 'Not yet' }).click();
  await dialog.getByRole('button', { name: 'In a week' }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await messageGone(page);

  await tasksOn(41);
  await expectNoSuggestions(page);
  await tasksOn(42);
  await expect(suggestionRow(page, harvest)).toBeVisible();

  // Yes opens Log work with Harvest selected; the recorded harvest ends the check.
  await suggestionRow(page, harvest).click();
  await page
    .getByRole('dialog', { name: harvest })
    .getByRole('button', { name: 'Yes, record harvest' })
    .click();
  const logWork = page.getByRole('dialog', { name: 'Log work' });
  await expect(logWork.getByRole('option', { name: 'Harvest' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(logWork.getByRole('combobox', { name: 'For' })).toHaveText('Check crop');
  await logWork.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(logWork).toBeHidden();
  await tasksOn(43);
  await expectNoSuggestions(page);

  // The planted crop's harvest check counts 65 days from planting.
  await tasksOn(65);
  await expect(suggestionRow(page, 'Is Transplant crop ready to harvest?')).toContainText(
    `Planted ${dayLabel(0)} · due since ${dayLabel(65)}`,
  );
  await expect(suggestionsGroup(page).getByRole('button')).toHaveCount(1);

  await openHistory(page);
  const entry = (title: string) =>
    page.locator('.entry').filter({
      has: page.locator('.entry__title', { hasText: new RegExp(`^\\s*${title}\\s*$`) }),
    });
  await expect(entry('Came up')).toHaveCount(1);
  await expect(entry('Came up')).toContainText('Check crop');
  await expect(entry('Nothing came up')).toContainText('Check growing type');
  await expect(entry('Harvest')).toHaveCount(1);
});

test('keeps a task’s evidence across a language switch, a new snapshot, a rollback and offline', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await waitForServiceWorker(page);
  await startGarden(page, [
    { crop: 'Check growing type', search: 'check growing', variety: 'Check cultivar' },
  ]);
  const title = 'Water Check growing type';
  const label = 'Check growing type · Check cultivar';
  const dialog = await logDry(page, label);
  await dialog.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(dialog).toBeHidden();
  await messageGone(page);

  async function openWhy(task: string, words: Words = english): Promise<Locator> {
    // The task is in East bed; a later suggestion with the same title is in West bed.
    await page
      .getByRole('button', { name: new RegExp(`^${escapeRegExp(task)} .*· East bed`) })
      .click();
    const change = page.getByRole('dialog', {
      name: words === english ? 'Change task' : 'Modifier la tâche',
    });
    await change
      .getByRole('button', { name: words === english ? 'Why this task' : 'Pourquoi cette tâche' })
      .click();
    return change;
  }
  async function closeWhy(change: Locator): Promise<void> {
    await page.keyboard.press('Escape');
    await expect(change).toBeHidden();
  }

  // In French, the saved copy shows the French text where the catalog has it. The task keeps
  // the title it was added with.
  await (await navigation(page)).getByRole('radio', { name: 'Français' }).click();
  await page.keyboard.press('Escape');
  await openTasks(page, french);
  let change = await openWhy(title, french);
  await expect(change.locator('.ev--crop')).toContainText('Gardez une humidité régulière.');
  await expect(change.locator('.ev--variety')).toContainText(
    'Keep the seedbed moist until emergence.',
  );
  await expect(change.locator('.ev--crop')).toContainText('Accepté en relecture');
  await expect(change.locator('.ev--crop')).toContainText('Catalogue 1.0.0');
  await closeWhy(change);
  await (await navigation(page)).getByRole('radio', { name: 'English' }).click();
  await page.keyboard.press('Escape');

  // A second release replaces the snapshot: the task keeps what it showed.
  await importFixture(page, { version: '1.1.0', gardenChecks: true, revisedGuidance: true });
  await openTasks(page);
  change = await openWhy(title);
  await expect(change).toContainText(
    'The installed catalog has changed since. This is the guidance as it was when you added the task.',
  );
  await expect(change.locator('.ev--crop')).toContainText('Keep moisture steady.');
  await expect(change).not.toContainText('Water deeply once a week.');
  for (const block of [change.locator('.ev--crop'), change.locator('.ev--variety')]) {
    await expect(block).toContainText('Curator accepted');
    await expect(block).toContainText('Catalog 1.0.0');
  }
  await closeWhy(change);

  // A new suggestion reads the new release, with its review status.
  await openWalk(page);
  await addSpace(page, 'West bed');
  await addPlanting(page, {
    crop: 'Check growing type',
    search: 'check growing',
    variety: 'Check cultivar',
  });
  const live = await logDry(page, label);
  await expect(live.locator('.ev--crop')).toContainText('Water deeply once a week.');
  await expect(live.locator('.ev--crop')).toContainText('Curator accepted');
  await expect(live.locator('.ev--variety')).toContainText('Not reviewed');
  await expect(live.locator('.ev--variety')).not.toContainText('Curator accepted');
  for (const block of [live.locator('.ev--crop'), live.locator('.ev--variety')]) {
    await expect(block).toContainText('Catalog 1.1.0');
  }
  await decideLater(page, live);

  // Roll back, then reopen offline: the task's evidence and history stay readable.
  await page.goto('/catalog-preview');
  await page.getByRole('button', { name: 'Restore previous preview (1.0.0)' }).click();
  await expect(page.getByRole('status')).toHaveText('Previous catalog preview restored.');
  await openTasks(page);
  await waitForOfflineShell(page);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    change = await openWhy(title);
    await expect(change).toContainText(
      `Saved with the task on ${dayLabel(0)}, from catalog 1.0.0.`,
    );
    await expect(change.locator('.ev--observation')).toContainText('Soil near the roots: Dry');
    await expect(change.locator('.ev--variety')).toContainText(
      'Keep the seedbed moist until emergence.',
    );
    await expect(change.locator('.ev--crop')).toContainText('Keep moisture steady.');
    for (const block of [change.locator('.ev--crop'), change.locator('.ev--variety')]) {
      await expect(block).toContainText('Curator accepted');
      await expect(block).toContainText('Catalog 1.0.0');
    }
    await closeWhy(change);

    // The open suggestion reads the restored snapshot again.
    await suggestionRow(page, title).click();
    const restored = page.getByRole('dialog', { name: title });
    await expect(restored.locator('.ev--crop')).toContainText('Keep moisture steady.');
    await expect(restored.locator('.ev--variety')).toContainText('Curator accepted');
    await expect(restored.locator('.ev--variety')).toContainText('Catalog 1.0.0');
    await decideLater(page, restored);

    await openHistory(page);
    await expect(
      page.locator('.entry').filter({ hasText: 'Checked soil near the roots: Dry' }),
    ).toHaveCount(2);
  } finally {
    await context.setOffline(false);
  }
});

test('fits French at 320 px', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 568 });
  await installCatalog(page, true);
  await (await navigation(page)).getByRole('radio', { name: 'Français' }).click();
  await page.keyboard.press('Escape');
  await shortcut(page, french.walk, french).click();
  await createGarden(
    page,
    page.getByRole('button', { name: french.createGarden }),
    'Potager',
    french,
  );
  await addSpace(page, 'Bac à fraises sous le grand cerisier', french);
  await page.getByRole('button', { name: 'Ajouter une plantation' }).click();
  const add = page.getByRole('dialog', { name: 'Ajouter une plantation' });
  await expect(add).toBeFocused();
  await add.getByLabel('Culture').fill('contrôle');
  await page.getByRole('option', { name: /^Culture de contrôle/ }).click();
  await add.getByRole('radio', { name: 'Semis', exact: true }).click();
  await add.getByRole('button', { name: 'Ajouter la plantation' }).click();
  await expect(add).toBeHidden();
  await expectNoHorizontalScroll(page);

  // Log work with its Check section, then the suggestion and the reminder step.
  await page.getByRole('button', { name: /^Noter un travail Culture de contrôle/ }).click();
  const logWork = page.getByRole('dialog');
  await expect(logWork.getByRole('heading', { name: 'Noter un travail' })).toBeVisible();
  await logWork
    .getByRole('listbox', { name: 'Sol près des racines' })
    .getByRole('option', { name: 'Sec' })
    .click();
  await expectDialogFits(logWork);
  await logWork.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(
    logWork.getByRole('heading', { name: 'Arroser : Culture de contrôle' }),
  ).toBeVisible();
  await expect(logWork.locator('.ev--crop')).toContainText('Gardez une humidité régulière.');
  await expectDialogFits(logWork);
  await logWork.getByRole('button', { name: 'Me le rappeler plus tard' }).click();
  await logWork.getByRole('button', { name: 'Dans une semaine' }).click();
  await expectDialogFits(logWork);
  await logWork.getByRole('button', { name: 'Programmer le rappel' }).click();
  await expect(logWork).toBeHidden();
  await messageGone(page);

  // Four days later: the emergence check under Suggestions, and the reminder below.
  await setDay(page, 4);
  await page.reload();
  await openTasks(page, french);
  await expect(
    suggestionsGroup(page).getByRole('button', { name: /^Culture de contrôle : levée visible/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: /^Rappels et suggestions écartées/ }).click();
  await expect(page.locator('[data-reminder]')).toContainText('Arroser : Culture de contrôle');
  await expectNoHorizontalScroll(page);

  await suggestionsGroup(page)
    .getByRole('button', { name: /^Culture de contrôle : levée visible/ })
    .click();
  const emergence = page.getByRole('dialog');
  await expect(
    emergence.getByRole('heading', { name: 'Culture de contrôle : levée visible ?' }),
  ).toBeVisible();
  await expectDialogFits(emergence);
  await emergence.getByRole('button', { name: 'Levée', exact: true }).click();
  await expect(emergence.getByRole('heading', { name: 'Levée' })).toBeVisible();
  await expectDialogFits(emergence);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(emergence).toBeHidden();
  await expectNoHorizontalScroll(page);
});

test('answers a suggestion in the Tasks side panel on a desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await startGarden(page, [{ crop: 'Check crop', search: 'check crop' }]);

  // The walk's Log work button, then the suggestion dialog with its four responses.
  await page.getByRole('button', { name: 'Log work for Check crop' }).click();
  const logWork = page.getByRole('dialog');
  await logWork
    .getByRole('listbox', { name: 'Soil near the roots' })
    .getByRole('option', { name: 'Dry' })
    .click();
  await logWork.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(logWork.getByRole('heading', { name: 'Water Check crop' })).toBeVisible();
  for (const response of [
    'Record watering',
    'Add to tasks',
    'Remind me later',
    'Doesn’t apply here',
  ]) {
    await expect(logWork.getByRole('button', { name: response })).toBeVisible();
  }
  await decideLater(page, logWork);
  await expect(page.getByRole('button', { name: 'Suggestion: Water Check crop' })).toBeVisible();

  await (await navigation(page)).getByRole('link', { name: 'Tasks' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
  const row = suggestionRow(page, 'Water Check crop');
  await row.click();
  const panel = page.getByRole('complementary', { name: 'Suggestion' });
  await expect(panel.getByRole('heading', { name: 'Water Check crop' })).toBeFocused();
  await expect(panel.locator('.ev--crop')).toContainText('Keep moisture steady.');
  await expectNoHorizontalScroll(page);

  // Escape returns the panel to Add a task and focus to the row.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(row).toBeFocused();

  await row.click();
  await panel.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(page.getByRole('region', { name: 'Today', exact: true })).toContainText(
    'Water Check crop',
  );
  await expectNoSuggestions(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Add a task' })).toBeFocused();
});

test('returns focus after each suggestion dialog closes and after Escape', async ({ page }) => {
  test.setTimeout(150_000);
  await startGarden(page, [
    { crop: 'Carrot', own: true },
    { crop: 'Beetroot', own: true },
    { crop: 'Chard', own: true },
  ]);

  // After Dry, focus is on the suggestion's title; Escape returns it to the planting.
  const carrot = plantingRow(page, 'Carrot');
  let dialog = await logDry(page, 'Carrot');
  await expect(dialog.getByRole('heading', { name: 'Water Carrot' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(carrot).toBeFocused();

  // From the banner: Show, a step and back, then Escape twice back to the planting.
  await carrot.click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Show' }).click();
  await expect(dialog.getByRole('heading', { name: 'Water Carrot' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Remind me later' }).click();
  await expect(dialog.getByRole('heading', { name: 'Remind me later' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('heading', { name: 'Water Carrot' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('combobox', { name: 'For' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(carrot).toBeFocused();

  // After Add to tasks and after Record watering, focus returns to the planting.
  dialog = await logDry(page, 'Beetroot');
  await dialog.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(dialog).toBeHidden();
  await expect(plantingRow(page, 'Beetroot')).toBeFocused();
  await messageGone(page);
  dialog = await logDry(page, 'Chard');
  await dialog.getByRole('button', { name: 'Record watering' }).click();
  await expect(dialog.getByRole('heading', { name: 'Record watering' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(plantingRow(page, 'Chard')).toBeFocused();
  await messageGone(page);

  // On Tasks: Escape returns to the suggestion's row; a response to the page heading.
  await openTasks(page);
  const row = suggestionRow(page, 'Water Carrot');
  await row.click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Water Carrot' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(row).toBeFocused();
  await row.click();
  await dialog.getByRole('button', { name: 'Record watering' }).click();
  await expect(dialog.getByRole('heading', { name: 'Record watering' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('heading', { name: 'Water Carrot' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
  await messageGone(page);

  // Undo of Mark done returns focus to the task's checkbox.
  const checkbox = page.getByRole('checkbox', {
    name: 'Mark done: Water Beetroot. Records Watering.',
  });
  await checkbox.click();
  await expect(message(page)).toContainText('Watering recorded: Beetroot');
  await message(page).getByRole('button', { name: 'Undo' }).click();
  await expect(checkbox).not.toBeChecked();
  await expect(checkbox).toBeFocused();
});

/** The records of one kind in a generated release's catalog directory. */
function releaseRecords<T>(catalog: string, kind: string): T[] {
  return readdirSync(catalog)
    .filter((file) => file.startsWith(`${kind}-`) && file.endsWith('.jsonl.gz'))
    .flatMap((file) =>
      gunzipSync(readFileSync(resolve(catalog, file)))
        .toString('utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as T),
    );
}

type Text = string | { en: string; fr: string };
interface Fact {
  id: string;
  status: string;
  subject: { id: string };
  predicate: string;
  evidenceReferenceIds: string[];
  reviewId: string;
  value: {
    steps?: { guidance: Text }[];
    duration?: { minimum?: number; maximum?: number; unit: string };
    temperature?: { optimum?: number };
    timing?: {
      start: string;
      condition?: unknown;
      duration: { minimum?: number; maximum?: number; unit: string };
    }[];
  };
}

const december1Preview = process.env['HORTINIS_DECEMBER_1_CATALOG_PREVIEW_DIR'];

test('suggests watering and sowing checks from the 2026.12.1-internal release', async ({
  page,
}) => {
  test.skip(!december1Preview, 'The December 1 catalog preview directory is required.');
  test.setTimeout(180_000);
  const catalog = resolve(december1Preview!, 'catalog');

  // The expected values come from the release's own records.
  const cultivars = releaseRecords<{ id: string; plantConceptId: string; denomination: string }>(
    catalog,
    'cultivar',
  );
  const concepts = releaseRecords<{ id: string; parentPlantConceptId?: string }>(
    catalog,
    'plant-concept',
  );
  const names = releaseRecords<{
    subject: { id: string };
    languageTag: string;
    value: string;
    preferred: boolean;
  }>(catalog, 'localized-name');
  const facts = releaseRecords<Fact>(catalog, 'plant-fact').filter(
    ({ status }) => status === 'active',
  );
  const references = releaseRecords<{
    id: string;
    sourceRecordKey: { source: { sourceId: string } };
  }>(catalog, 'evidence-reference');
  const sources = releaseRecords<{ id: string; name: string }>(catalog, 'source');
  const reviews = releaseRecords<{ id: string; status: string }>(catalog, 'review');

  const touchon = cultivars.find(({ denomination }) => denomination === 'Touchon')!;
  const chain = [touchon.plantConceptId];
  for (let id = touchon.plantConceptId; ;) {
    const parent = concepts.find((concept) => concept.id === id)?.parentPlantConceptId;
    if (!parent) {
      break;
    }
    chain.push(parent);
    id = parent;
  }
  const englishName = (subjectId: string) =>
    names.find(
      ({ subject, languageTag, preferred }) =>
        subject.id === subjectId && languageTag.startsWith('en') && preferred,
    )!.value;
  const crop = englishName(touchon.plantConceptId);
  expect(crop).toBe('Cultivated carrot');
  const factOn = (subjectIds: string[], predicate: string) =>
    subjectIds
      .map((id) => facts.find((fact) => fact.subject.id === id && fact.predicate === predicate))
      .find((fact) => fact !== undefined);
  const inEnglish = (text: Text) => (typeof text === 'string' ? text : text.en);
  const sourceLabel = (fact: Fact) => {
    const reference = references.find(({ id }) => id === fact.evidenceReferenceIds[0])!;
    const { name } = sources.find(({ id }) => id === reference.sourceRecordKey.source.sourceId)!;
    const url = /https?:\/\/\S+/.exec(name)?.[0];
    return url ? new URL(url).hostname.replace(/^www\./, '') : name;
  };
  const varietyWatering = factOn([touchon.id], 'watering_guidance')!;
  const cropWatering = factOn(chain, 'watering_guidance')!;
  const germination = factOn(chain, 'germination_profile')!;
  const harvestTime = factOn([touchon.id], 'harvest_guidance')!.value.timing!.find(
    ({ start, condition }) => start === 'sowing' && condition === undefined,
  )!.duration;
  for (const fact of [varietyWatering, cropWatering]) {
    expect(reviews.find(({ id }) => id === fact.reviewId)?.status).toBe('accepted');
  }
  expect(inEnglish(varietyWatering.value.steps![0]!.guidance)).toBe(
    'Keep the seedbed moist until emergence.',
  );
  expect(sourceLabel(varietyWatering)).toBe('biaugerme.com');
  expect(sourceLabel(cropWatering)).toBe('manitoba.ca');
  expect(sourceLabel(germination)).toBe('GROW Edible Plant Database');
  const germinationDays =
    germination.value.duration!.maximum ?? germination.value.duration!.minimum!;
  expect([germinationDays, germination.value.temperature?.optimum]).toEqual([4, 26]);
  expect([harvestTime.minimum, harvestTime.maximum, harvestTime.unit]).toEqual([120, 150, 'd']);
  const basil = names.find(
    ({ value, languageTag }) => value === 'Sweet basil' && languageTag.startsWith('en'),
  )!;
  const basilChain = [basil.subject.id];
  const basilParent = concepts.find(({ id }) => id === basil.subject.id)?.parentPlantConceptId;
  if (basilParent) {
    basilChain.push(basilParent);
  }
  expect(factOn(basilChain, 'watering_guidance')).toBeUndefined();

  // Import the release, then sow Touchon and record Dry.
  await page.goto('/catalog-preview');
  await importDirectory(page, catalog, [
    resolve(december1Preview!, 'image-pack', 'image-pack.json'),
  ]);
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 30_000,
  });
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'East bed');
  await addPlanting(page, { crop, search: 'carrot', variety: 'Touchon' });

  const dialog = await logDry(page, `${crop} · Touchon`, crop);
  const variety = dialog.locator('.ev--variety');
  await expect(variety).toContainText('Variety guidance · Touchon');
  await expect(variety).toContainText('Keep the seedbed moist until emergence.');
  await expect(variety.getByRole('link', { name: /^biaugerme\.com/ })).toBeVisible();
  const cropBlock = dialog.locator('.ev--crop');
  await expect(cropBlock).toContainText(inEnglish(cropWatering.value.steps![0]!.guidance));
  await expect(cropBlock.getByRole('link', { name: /^manitoba\.ca/ })).toBeVisible();
  for (const block of [variety, cropBlock]) {
    await expect(block).toContainText('Curator accepted');
    await expect(block).toContainText('Catalog 2026.12.1-internal');
  }
  await decideLater(page, dialog);

  // Sweet basil has no watering guidance.
  await addPlanting(page, { crop: 'Sweet basil', search: 'sweet basil' });
  const basilDialog = await logDry(page, 'Sweet basil');
  await expect(basilDialog).toContainText(
    'No watering guidance for Sweet basil in the installed catalog.',
  );
  await decideLater(page, basilDialog);

  // The emergence check is due 4 days after sowing, from the GROW germination time.
  const emergence = `Has ${crop} come up?`;
  await setDay(page, 4);
  await page.goto('/tasks');
  await expect(suggestionRow(page, emergence)).toContainText(
    `Sown ${dayLabel(0)} · due since ${dayLabel(4)}`,
  );
  await suggestionRow(page, emergence).click();
  const check = page.getByRole('dialog');
  const germinationBlock = check.locator('section.ev').filter({ hasText: 'Germination:' });
  await expect(germinationBlock).toContainText('Germination: 4 days at 26 °C');
  await expect(germinationBlock).toContainText('GROW Edible Plant Database');
  await expect(germinationBlock).toContainText(`Due ${dayLabel(4)}: sown ${dayLabel(0)} + 4 days.`);

  // Came up: Touchon's harvest time counts 120 days from sowing.
  await check.getByRole('button', { name: 'Came up', exact: true }).click();
  await expect(check).toContainText(`Next: “Is ${crop} ready to harvest?” from ${dayLabel(120)}.`);
  await expect(check.locator('.ev--variety')).toContainText(
    `From ${dayLabel(120)}: sown ${dayLabel(0)} + 120 days.`,
  );
  await check.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(check).toBeHidden();
});
