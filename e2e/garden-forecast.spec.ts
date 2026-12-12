import { expect, type Locator, type Page, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  addSpace,
  createGarden,
  importDirectory,
  importFixture,
  navigation,
  phone,
  waitForOfflineShell,
} from './helpers';

/**
 * Garden walk milestone 4 acceptance: a manual forecast, its frost and heat alerts and the
 * precaution tasks they offer, on a production build at a phone viewport with the synthetic
 * catalog's forecast records, in which Tomato and Basil are frost-sensitive. Each test starts on
 * Tuesday 5 May 2026, mid-morning local time, and moves the clock by whole days.
 */

/** Mid-morning of the scenario's day `offset`, counted from 5 May 2026. */
function day(offset: number, hour = 10, minute = 0): Date {
  return new Date(2026, 4, 5 + offset, hour, minute);
}

/** "Wed 6 May", as the forecast and Tasks write the scenario's day `offset`. */
function shortDay(offset: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(Date.UTC(2026, 4, 5 + offset));
}

/** "Wednesday 6 May", as the forecast view's heading writes the scenario's day `offset`. */
function longDay(offset: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(Date.UTC(2026, 4, 5 + offset));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Adds a planting sown today to the visited space: a catalog crop, or the gardener's own. */
async function addPlanting(
  page: Page,
  crop: string,
  options: { own?: boolean; search?: string } = {},
): Promise<void> {
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const add = page.getByRole('dialog', { name: 'Add a planting' });
  // The dialog focuses itself once open; typing earlier would lose the crop list.
  await expect(add).toBeFocused();
  await add.getByLabel('Crop').fill(options.search ?? crop);
  await page
    .getByRole('option', {
      name: options.own ? `Use “${crop}” as your own crop` : new RegExp(`^${escapeRegExp(crop)}`),
    })
    .first()
    .click();
  await add.getByRole('radio', { name: 'Sown', exact: true }).click();
  await add.getByRole('button', { name: 'Add planting' }).click();
  await expect(add).toBeHidden();
}

/** The forecast line on the walk or Tasks. */
function forecastLine(page: Page): Locator {
  return page.locator('hortinis-forecast-line button');
}

async function openForecast(page: Page): Promise<Locator> {
  await forecastLine(page).click();
  const view = page.getByRole('dialog', { name: 'Forecast', exact: true });
  await expect(view).toBeVisible();
  return view;
}

async function closeForecast(page: Page, view: Locator): Promise<void> {
  await view.getByRole('button', { name: 'Close' }).first().click();
  await expect(view).toBeHidden();
}

/** Chooses the day and types the low and high in the open forecast form, then saves. */
async function saveForecast(form: Locator, offset: number, low: string, high: string) {
  await form.getByRole('radio', { name: shortDay(offset) }).click();
  await form.getByLabel('Low °C').fill(low);
  await form.getByLabel('High °C').fill(high);
  await form.getByRole('button', { name: 'Save forecast' }).click();
  await expect(form).toBeHidden();
}

function shortcut(page: Page, name: string): Locator {
  return page.getByRole('navigation', { name: 'Shortcuts' }).getByRole('link', { name });
}

async function openTasks(page: Page): Promise<void> {
  await shortcut(page, 'Tasks').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
}

async function openWalk(page: Page): Promise<void> {
  await shortcut(page, 'Garden walk').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garden walk' })).toBeFocused();
}

/** A task row on Tasks, by its title. */
function taskRow(page: Page, title: string): Locator {
  return page.getByRole('button', { name: new RegExp(`^${escapeRegExp(title)}`) });
}

/** Opens a task's Change task dialog and its Why this task. */
async function openWhy(page: Page, title: string): Promise<Locator> {
  await taskRow(page, title).click();
  const change = page.getByRole('dialog', { name: 'Change task' });
  await change.getByRole('button', { name: 'Why this task' }).click();
  return change;
}

async function closeDialog(page: Page, dialog: Locator): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(day(0));
  await page.setViewportSize(phone);
});

test('turns a manual forecast into precaution tasks once, and keeps them after it expires', async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  await importFixture(page, { version: '1.0.0', gardenForecast: true });
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');

  // A sensitive, a hardy and a not-known planting in Front bed; a sensitive and the
  // gardener's own crop in Back bed.
  await addSpace(page, 'Front bed');
  await addPlanting(page, 'Tomato');
  await addPlanting(page, 'Hardy crop', { search: 'hardy' });
  await addPlanting(page, 'Silent crop', { search: 'silent' });
  await addSpace(page, 'Back bed');
  await addPlanting(page, 'Basil');
  await addPlanting(page, 'Lemon thyme', { own: true });

  // A new garden has no forecast; the line opens the form.
  await expect(forecastLine(page)).toContainText('No forecast');
  await expect(forecastLine(page)).toContainText('Enter forecast');
  await forecastLine(page).click();
  const form = page.getByRole('dialog', { name: 'Enter your forecast' });
  await expect(form).toBeVisible();
  // Days from today through today + 7.
  await expect(form.getByRole('radio')).toHaveCount(8);
  await expect(form.getByRole('radio').first()).toHaveAccessibleName(/^Today /);
  await expect(form.getByRole('radio').last()).toContainText(shortDay(7).slice(4));

  // The example: a frost for tomorrow on the garden's own plantings, labeled, with Add task
  // disabled, and nothing saved.
  await form.getByRole('button', { name: 'See an example' }).click();
  const example = page.getByRole('dialog', { name: 'Example forecast' });
  await expect(example).toContainText(
    'Example only, applied to your own plantings. Nothing is saved and no task can be added.',
  );
  await expect(example).toContainText(longDay(1));
  await expect(example).toContainText('Low −2 °C · High 14 °C');
  await expect(example).toContainText('Not your forecast · made up by Hortinis');
  await expect(example.getByRole('region', { name: /^Frost/ })).toContainText('Example');
  await expect(example.getByRole('region', { name: /^Heat/ })).toHaveCount(0);
  const exampleAdds = example.getByRole('button', { name: 'Add task' });
  await expect(exampleAdds).toHaveCount(4);
  for (const button of await exampleAdds.all()) {
    await expect(button).toBeDisabled();
  }
  await example.getByRole('button', { name: 'Enter my forecast' }).click();
  await expect(example).toBeHidden();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toBeHidden();
  await expect(forecastLine(page)).toContainText('No forecast');

  // A forecast for day 2 at exactly 0 °C and 32 °C: both alerts.
  await forecastLine(page).click();
  await saveForecast(form, 2, '0', '32');
  const view = page.getByRole('dialog', { name: 'Forecast', exact: true });
  await expect(view).toContainText(longDay(2));
  await expect(view).toContainText('Low 0 °C · High 32 °C');
  await expect(view).toContainText(`Entered by you on ${shortDay(0)}`);

  // Frost, as in the forecast table: the sensitive crops with the fixture's evidence, the
  // others not known, the hardy one apart, and the task due the day before.
  const frost = view.getByRole('region', { name: 'Frost', exact: true });
  await expect(frost).toContainText('Low 0 °C: at or below 0 °C, Hortinis’s frost threshold.');
  await expect(frost).toContainText('Hortinis doesn’t know which plantings are under cover.');
  await expect(frost).toContainText(`Add task adds “Protect from frost”, due ${shortDay(1)}.`);
  await expect(frost.locator('h4.group')).toHaveText([
    'Frost-sensitive 2',
    'Frost sensitivity not known 2',
  ]);
  await expect(frost.locator('.row__planting')).toHaveText([
    'Tomato',
    'Basil',
    'Silent crop',
    'Lemon thyme',
  ]);
  await expect(frost.locator('.row__space')).toHaveText([
    'Front bed',
    'Back bed',
    'Front bed',
    'Back bed',
  ]);
  for (const crop of ['Tomato', 'Basil']) {
    const evidence = frost
      .locator('li.row')
      .filter({ hasText: crop })
      .locator('hortinis-frost-evidence');
    await expect(evidence).toContainText(`Crop · ${crop}`);
    await expect(evidence).toContainText('Frost-sensitive');
    await expect(evidence.getByRole('link', { name: /^frost\.example/ })).toBeVisible();
    await expect(evidence).toContainText('Curator accepted');
    await expect(evidence).toContainText('Catalog 1.0.0');
  }
  await expect(frost.locator('li.row').filter({ hasText: 'Silent crop' })).toContainText(
    'The catalog doesn’t say whether Silent crop is frost-sensitive.',
  );
  await expect(frost.locator('li.row').filter({ hasText: 'Lemon thyme' })).toContainText(
    '“Lemon thyme” is your own crop name, so the catalog can’t say.',
  );
  await expect(frost.locator('.hardy')).toHaveText('Hardy according to the catalog: Hardy crop');

  // Heat: every planting, by space, due on the forecast date.
  const heat = view.getByRole('region', { name: 'Heat', exact: true });
  await expect(heat).toContainText('High 32 °C: at or above 32 °C, Hortinis’s heat threshold.');
  await expect(heat).toContainText(
    `Add task adds “Check soil near the roots”, due ${shortDay(2)}.`,
  );
  await expect(heat.locator('h5.space')).toHaveText(['Front bed 3', 'Back bed 2']);
  await expect(heat.locator('.row__planting')).toHaveText([
    'Tomato',
    'Hardy crop',
    'Silent crop',
    'Basil',
    'Lemon thyme',
  ]);
  await expect(heat.locator('hortinis-frost-evidence')).toHaveCount(0);

  // Add task on one frost row, tapped twice, and one heat row: one task each.
  const tomatoFrost = frost.getByRole('button', { name: 'Add task: Protect from frost: Tomato' });
  await tomatoFrost.dblclick();
  await expect(frost.locator('li.row').filter({ hasText: 'Tomato' })).toContainText(
    `Task added · due ${shortDay(1)}`,
  );
  await expect(tomatoFrost).toHaveCount(0);
  const basilHeat = heat.getByRole('button', {
    name: 'Add task: Check soil near the roots: Basil',
  });
  await basilHeat.click();
  await expect(heat.locator('li.row').filter({ hasText: 'Basil' })).toContainText(
    `Task added · due ${shortDay(2)}`,
  );
  await closeForecast(page, view);
  await expect(forecastLine(page)).toContainText('Frost and heat ' + shortDay(2));
  await expect(forecastLine(page)).toContainText('0 °C to 32 °C · 5 plantings · 2 tasks added');

  // Reopening the view creates nothing more.
  const reopened = await openForecast(page);
  await expect(reopened.locator('.added')).toHaveCount(2);
  await closeForecast(page, reopened);

  // Tasks shows each task once, due as in the table, from the forecast, with its Why.
  await openTasks(page);
  await expect(page.locator('li.task')).toHaveCount(2);
  const frostTask = 'Protect from frost: Tomato';
  const heatTask = 'Check soil near the roots: Basil';
  await expect(taskRow(page, frostTask)).toContainText(shortDay(1));
  await expect(taskRow(page, frostTask)).toContainText('From the forecast');
  await expect(taskRow(page, heatTask)).toContainText(shortDay(2));
  await expect(taskRow(page, heatTask)).toContainText('From the forecast');
  let why = await openWhy(page, frostTask);
  await expect(why.locator('.block--forecast')).toContainText(
    `${longDay(2)} · Low 0 °C · High 32 °C`,
  );
  await expect(why.locator('hortinis-frost-evidence')).toContainText('Frost-sensitive');
  await closeDialog(page, why);
  why = await openWhy(page, heatTask);
  await expect(why).toContainText(
    'The heat alert uses no catalog evidence: it rests on your forecast and Hortinis’s threshold.',
  );
  await closeDialog(page, why);
  await expect(forecastLine(page)).toContainText('2 tasks added');

  // Deleting a task brings Add task back for its row.
  await taskRow(page, heatTask).click();
  const change = page.getByRole('dialog', { name: 'Change task' });
  await change.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(change).toBeHidden();
  await expect(page.locator('li.task')).toHaveCount(1);
  const shown = await openForecast(page);
  await expect(
    shown.getByRole('button', { name: 'Add task: Check soil near the roots: Basil' }),
  ).toBeVisible();
  await expect(forecastLine(page)).toContainText('1 task added');

  // Moving the forecast to day 3: the frost task stays, and its row says so with Add task.
  await shown.getByRole('button', { name: 'Edit forecast' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit forecast' });
  await expect(edit).toContainText(
    `Replaces your forecast for ${shortDay(2)}. Tasks already added stay.`,
  );
  await saveForecast(edit, 3, '0', '32');
  await expect(shown).toContainText(longDay(3));
  const moved = shown.getByRole('region', { name: 'Frost', exact: true });
  const tomatoRow = moved.locator('li.row').filter({ hasText: 'Tomato' });
  await expect(tomatoRow).toContainText('A frost task from your earlier forecast is open');
  await expect(
    tomatoRow.getByRole('button', { name: 'Add task: Protect from frost: Tomato' }),
  ).toBeVisible();
  await expect(shown.locator('.added')).toHaveCount(0);
  await closeForecast(page, shown);
  await expect(taskRow(page, frostTask)).toBeVisible();

  // Another garden has its own forecast: none.
  await openWalk(page);
  await page.getByRole('button', { name: 'Garden: Allotment' }).first().click();
  await createGarden(page, page.getByRole('menuitem', { name: 'Create a garden' }), 'Orchard');
  await expect(page.getByRole('button', { name: 'Garden: Orchard' }).first()).toBeVisible();
  await expect(forecastLine(page)).toContainText('No forecast');
  await page.getByRole('button', { name: 'Garden: Orchard' }).first().click();
  await page.getByRole('menuitem', { name: 'Allotment' }).click();
  await expect(forecastLine(page)).toContainText('Frost and heat ' + shortDay(3));

  // After midnight past the forecast date, offline: the forecast needs updating, no Add task,
  // and the task and its Why this task stay readable.
  await openTasks(page);
  await waitForOfflineShell(page);
  await page.clock.setFixedTime(day(4, 0, 1));
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    await expect(forecastLine(page)).toContainText('Forecast needs updating');
    await expect(forecastLine(page)).toContainText(`${shortDay(3)} has passed`);
    const expired = await openForecast(page);
    await expect(expired).toContainText(
      `Your forecast was for ${longDay(3)}, which has passed, so Hortinis shows no alerts for it.`,
    );
    await expect(expired.getByRole('button', { name: /^Add task/ })).toHaveCount(0);
    await expect(expired.getByRole('region')).toHaveCount(0);
    await closeForecast(page, expired);

    await expect(page.locator('li.task')).toHaveCount(1);
    why = await openWhy(page, frostTask);
    await expect(why.locator('.block--forecast')).toContainText(
      `${longDay(2)} · Low 0 °C · High 32 °C`,
    );
    await expect(why).toContainText(
      'You have entered a new forecast since. This is the forecast as it was when you added the task.',
    );
    const evidence = why.locator('hortinis-frost-evidence');
    await expect(evidence).toContainText('Frost-sensitive');
    await expect(evidence).toContainText('Catalog 1.0.0');
    await closeDialog(page, why);
  } finally {
    await context.setOffline(false);
  }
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

const december1Preview = process.env['HORTINIS_DECEMBER_1_CATALOG_PREVIEW_DIR'];

test('reads frost sensitivity from the 2026.12.1-internal release', async ({ page }) => {
  test.skip(!december1Preview, 'The December 1 catalog preview directory is required.');
  test.setTimeout(180_000);
  const catalog = resolve(december1Preview!, 'catalog');

  // The expected values come from the release's own records.
  const names = releaseRecords<{
    subject: { id: string };
    languageTag: string;
    value: string;
    preferred: boolean;
  }>(catalog, 'localized-name');
  const concepts = releaseRecords<{ id: string; parentPlantConceptId?: string }>(
    catalog,
    'plant-concept',
  );
  const facts = releaseRecords<{
    status: string;
    subject: { id: string };
    predicate: string;
    value: string;
    reviewId: string;
    evidenceReferenceIds: string[];
  }>(catalog, 'plant-fact').filter(
    ({ status, predicate }) => status === 'active' && predicate === 'frost_sensitivity',
  );
  const references = releaseRecords<{
    id: string;
    sourceRecordKey: { source: { sourceId: string } };
  }>(catalog, 'evidence-reference');
  const sources = releaseRecords<{ id: string; name: string }>(catalog, 'source');
  const reviews = releaseRecords<{ id: string; status: string }>(catalog, 'review');
  const subject = (value: string, language: string) =>
    names.find((name) => name.value === value && name.languageTag.startsWith(language))!.subject.id;
  const frostOn = (id: string) => {
    const chain = [id];
    for (
      let parent = concepts.find((concept) => concept.id === id)?.parentPlantConceptId;
      parent;
    ) {
      chain.push(parent);
      parent = concepts.find((concept) => concept.id === parent)?.parentPlantConceptId;
    }
    return chain
      .map((link) => facts.find((fact) => fact.subject.id === link))
      .find((fact) => fact !== undefined);
  };
  const courgette = frostOn(subject('Courgette', 'en'))!;
  expect(courgette.value).toBe('sensitive');
  expect(reviews.find(({ id }) => id === courgette.reviewId)?.status).toBe('accepted');
  const reference = references.find(({ id }) => id === courgette.evidenceReferenceIds[0])!;
  const source = sources.find(({ id }) => id === reference.sourceRecordKey.source.sourceId)!;
  expect(source.name).toBe('GROW Edible Plant Database');
  expect(frostOn(subject('Leek', 'en'))?.value).toBe('hardy');
  // The release names tomato in French only, so the English app shows "Tomate".
  expect(names.some(({ value }) => value === 'Tomato')).toBe(false);
  expect(frostOn(subject('Tomate', 'fr'))).toBeUndefined();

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
  await addPlanting(page, 'Courgette');
  await addPlanting(page, 'Leek');
  await addPlanting(page, 'Tomate');

  await forecastLine(page).click();
  await saveForecast(page.getByRole('dialog', { name: 'Enter your forecast' }), 2, '−1', '10');
  const view = page.getByRole('dialog', { name: 'Forecast', exact: true });
  const frost = view.getByRole('region', { name: 'Frost', exact: true });
  await expect(frost.locator('h4.group')).toHaveText([
    'Frost-sensitive 1',
    'Frost sensitivity not known 1',
  ]);
  const evidence = frost
    .locator('li.row')
    .filter({ hasText: 'Courgette' })
    .locator('hortinis-frost-evidence');
  await expect(evidence).toContainText('Crop · Courgette');
  await expect(evidence).toContainText('Frost-sensitive');
  await expect(evidence).toContainText('GROW Edible Plant Database');
  await expect(evidence).toContainText('Curator accepted');
  await expect(evidence).toContainText('Catalog 2026.12.1-internal');
  await expect(frost.locator('li.row').filter({ hasText: 'Tomate' })).toContainText(
    'The catalog doesn’t say whether Tomate is frost-sensitive.',
  );
  await expect(frost.locator('.hardy')).toHaveText('Hardy according to the catalog: Leek');
  await expect(view.getByRole('region', { name: 'Heat', exact: true })).toHaveCount(0);
});
