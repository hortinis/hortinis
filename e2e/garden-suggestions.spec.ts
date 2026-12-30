import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  addSpace,
  createGarden,
  installCatalog,
  message,
  messageGone,
  navigation,
  phone,
  waitForServiceWorker,
} from './helpers';

/** Days of the scenario, at mid-morning local time. */
const firstDay = new Date(2026, 5, 16, 10);
const nextDay = new Date(2026, 5, 17, 10);

const crop = 'Check growing type';
const title = `Water ${crop}`;

/** The phone planting row, which opens Log work for the planting. */
function plantingRow(page: Page): Locator {
  return page.getByRole('button', { name: new RegExp(`^Log work ${crop} · Check cultivar `) });
}

/** Opens Log work on the planting, answers Soil near the roots, and saves. */
async function logCheck(page: Page, answer: 'Dry' | 'Moist', activity?: string): Promise<Locator> {
  await plantingRow(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Log work' })).toBeVisible();
  if (activity) {
    await dialog.getByRole('option', { name: activity }).click();
  }
  await dialog
    .getByRole('listbox', { name: 'Soil near the roots' })
    .getByRole('option', { name: answer })
    .click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  return dialog;
}

async function openTasks(page: Page): Promise<void> {
  await messageGone(page);
  await page
    .getByRole('navigation', { name: 'Shortcuts' })
    .getByRole('link', { name: 'Tasks' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
}

test('a dry check suggests watering, explained, and the task records it once', async ({
  page,
  context,
}) => {
  // Imports a catalog and walks two days of checks and responses.
  test.setTimeout(120_000);
  await page.clock.setFixedTime(firstDay);
  await page.setViewportSize(phone);
  await page.goto('/');
  await waitForServiceWorker(page);
  await installCatalog(page, true);

  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'East bed');
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const add = page.getByRole('dialog', { name: 'Add a planting' });
  // The dialog focuses itself once open; typing earlier would lose the crop list.
  await expect(add).toBeFocused();
  await add.getByLabel('Crop').fill('check growing');
  await page.getByRole('option', { name: new RegExp(crop) }).click();
  await add.getByLabel('Variety (optional)').click();
  await page.getByRole('option', { name: 'Check cultivar' }).click();
  await add.getByRole('radio', { name: 'Sown', exact: true }).click();
  await add.getByRole('button', { name: 'Add planting' }).click();
  await expect(add).toBeHidden();

  // Dry: the dialog continues with the suggestion, its three kinds of evidence apart.
  const dialog = await logCheck(page, 'Dry');
  await expect(dialog.getByRole('heading', { name: title })).toBeVisible();
  await expect(dialog.getByRole('status')).toHaveText('Saved: soil near the roots dry, today.');
  const observation = dialog.locator('.ev--observation');
  const variety = dialog.locator('.ev--variety');
  const cropGuidance = dialog.locator('.ev--crop');
  await expect(observation).toContainText('Soil near the roots: Dry');
  await expect(variety).toHaveCount(1);
  await expect(variety).toContainText('Variety guidance · Check cultivar');
  await expect(variety).toContainText('Keep the seedbed moist until emergence.');
  await expect(variety).not.toContainText('Keep moisture steady.');
  await expect(cropGuidance).toHaveCount(1);
  await expect(cropGuidance).toContainText('Crop guidance · Check crop');
  await expect(cropGuidance).toContainText('Keep moisture steady.');
  await expect(cropGuidance.getByRole('link', { name: /seeds\.example/ })).toHaveAttribute(
    'target',
    '_blank',
  );

  // Add to tasks: a task due today, then Mark done records one Watering entry.
  await dialog.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(dialog).toBeHidden();
  await expect(message(page)).toContainText(`Added to today’s tasks: ${title}`);
  await expect(
    page.getByRole('checkbox', { name: `Mark done: ${title}. Records Watering.` }),
  ).toBeVisible();
  await openTasks(page);
  const today = page.locator('section', { has: page.getByRole('heading', { name: 'Today' }) });
  await expect(today).toContainText(title);
  await expect(today).toContainText('From a suggestion · Mark done records Watering');
  const checkbox = page.getByRole('checkbox', { name: `Mark done: ${title}. Records Watering.` });
  await checkbox.click();
  await expect(message(page)).toContainText(`Watering recorded: ${crop}`);
  // A second tap while the message shows would undo it; the write itself happened once.
  await messageGone(page);
  await (await navigation(page)).getByRole('link', { name: 'Activity history' }).click();
  const entries = page.locator('.entry');
  await expect(entries.filter({ hasText: 'Watering' })).toHaveCount(1);
  await expect(entries.filter({ hasText: 'Watering' })).toContainText(`Task: ${title}`);
  await expect(entries.filter({ hasText: 'Checked soil near the roots: Dry' })).toHaveCount(1);

  // The next day, a later Dry opens a new suggestion; this time it is added to tasks.
  await page.clock.setFixedTime(nextDay);
  await page.goto('/walk');
  const second = await logCheck(page, 'Dry');
  await expect(second.getByRole('heading', { name: title })).toBeVisible();
  await second.getByRole('button', { name: 'Add to tasks' }).click();
  await expect(second).toBeHidden();

  // Moist, and work without a check, suggest nothing.
  const moist = await logCheck(page, 'Moist');
  await expect(moist).toBeHidden();
  await plantingRow(page).click();
  const weeding = page.getByRole('dialog');
  await weeding.getByRole('option', { name: 'Weeding' }).click();
  await weeding.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(weeding).toBeHidden();
  await expect(page.locator('.mark')).toHaveCount(0);
  await openTasks(page);
  await expect(page.getByRole('heading', { name: 'Suggestions' })).toHaveCount(0);

  // Offline after a reload, the task keeps the evidence saved with it.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  await page.getByRole('button', { name: title }).click();
  const change = page.getByRole('dialog', { name: 'Change task' });
  await change.getByRole('button', { name: 'Why this task' }).click();
  await expect(change).toContainText('Saved with the task on 17 June, from catalog 1.0.0.');
  await expect(change.locator('.ev--variety')).toContainText(
    'Keep the seedbed moist until emergence.',
  );
  await expect(change.locator('.ev--crop')).toContainText('Keep moisture steady.');
});
