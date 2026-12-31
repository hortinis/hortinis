import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { resolve } from 'node:path';
import {
  addSpace,
  createGarden,
  expectNoClippedText,
  expectNoHorizontalScroll,
  importDirectory,
  importFixture,
  messageGone,
  navigation,
  openPlan,
  phone,
  selectLanguage,
  tabTo,
  waitForOfflineShell,
} from './helpers';

/**
 * Garden walk milestone 8 acceptance: several crops chosen at once, a season draft Hortinis fills
 * in with its reasons, a corrected frost date, a second run, its Undo and the seedlings task, on a
 * production build with the synthetic planning catalog. The scenario starts on Tuesday 19 January
 * 2027. A last test checks the dates of the 2026.12.22-internal-r13 release when its directory is
 * set.
 */

const december22Preview = process.env['HORTINIS_DECEMBER_22_R13_CATALOG_PREVIEW_DIR'];
const desktop = { width: 1366, height: 900 };

// Nothing here may reach Open-Meteo: a lookup the test does not answer fails in the browser.
test.use({
  launchOptions: {
    args: [
      '--host-resolver-rules=MAP hortinis.localhost 127.0.0.1, MAP *.open-meteo.com ~NOTFOUND',
    ],
  },
});

/** Texts without the word joiners that keep a range on one line. */
async function texts(locator: Locator): Promise<string[]> {
  return (await locator.allTextContents()).map((text) =>
    text.replace(/⁠/g, '').replace(/\s+/g, ' ').trim(),
  );
}

async function expectTexts(locator: Locator, expected: string[]): Promise<void> {
  await expect.poll(() => texts(locator)).toEqual(expected);
}

interface Bed {
  name: string;
  width: string;
  length: string;
  sun?: 'Full sun' | 'Partial shade';
}

const beds: Bed[] = [
  { name: 'West bed', width: '4', length: '2', sun: 'Full sun' },
  { name: 'North bed', width: '3', length: '2', sun: 'Partial shade' },
];

/**
 * A garden of 10 × 6 m with its beds on the plan and their sun, on the Plan page. The page must
 * have loaded at phone size.
 */
async function startGarden(page: Page, spaces: Bed[]): Promise<void> {
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  for (const { name } of spaces) {
    await addSpace(page, name);
  }
  await openPlan(page);
  await page.getByLabel('Width (m)').fill('10');
  await page.getByLabel('Length (m)').fill('6');
  await page.getByRole('button', { name: 'Save size' }).click();
  for (const { name, width, length } of spaces) {
    const row = page.getByRole('listitem').filter({ hasText: name });
    await row.getByRole('button', { name: 'Put on plan' }).click();
    const editor = page.getByRole('dialog', { name: `Place ${name}` });
    await editor.getByLabel('Width (m)').fill(width);
    await editor.getByLabel('Length (m)').fill(length);
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor).toBeHidden();
  }
  await page.getByRole('button', { name: 'Sun of all spaces' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sun of your spaces' });
  for (const { name, sun } of spaces) {
    const choice = dialog
      .getByRole('radiogroup', { name: `Sun: ${name}` })
      .getByRole('radio', { name: sun });
    await choice.click();
    await expect(choice).toBeChecked();
  }
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
}

const towns = 'https://geocoding-api.open-meteo.com/v1/search?name=M%C3%A9rignac&count=10';
const temperatures =
  'https://archive-api.open-meteo.com/v1/archive?latitude=44.8&longitude=-0.6' +
  '&start_date=1991-01-01&end_date=2020-12-31&daily=temperature_2m_min&timezone=auto';

/**
 * Answers both Open-Meteo addresses, with a last frost on 6 March each year, and lists each request
 * sent. It answers for the context: a page's own routes miss what its service worker requests.
 */
async function answerLookup(context: BrowserContext): Promise<string[]> {
  const time: string[] = [];
  for (let day = Date.UTC(1991, 0, 1); day <= Date.UTC(2020, 11, 31); day += 86_400_000) {
    time.push(new Date(day).toISOString().slice(0, 10));
  }
  const town = { name: 'Mérignac', admin1: 'Nouvelle-Aquitaine', country: 'France' };
  const answers: Record<string, unknown> = {
    'geocoding-api.open-meteo.com': {
      results: [{ ...town, latitude: 44.83248, longitude: -0.63381 }],
    },
    'archive-api.open-meteo.com': {
      daily: { time, temperature_2m_min: time.map((day) => (day.slice(5) <= '03-06' ? -1 : 5)) },
    },
  };
  const sent: string[] = [];
  await context.route(/open-meteo\.com/, async (route) => {
    const url = route.request().url();
    sent.push(url);
    await route.fulfill({
      json: answers[new URL(url).hostname],
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  return sent;
}

/** Enters the day and month in the open frost dialog. */
async function enterFrost(page: Page, day: string, month: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Last spring frost' });
  await dialog.getByRole('combobox', { name: 'Day' }).click();
  await page.getByRole('option', { name: day, exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Month' }).click();
  await page.getByRole('option', { name: month, exact: true }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** The reason under a value of the open crop, opened. That of an empty space opens by itself. */
async function why(page: Page, line: 'space' | 'start' | 'dates'): Promise<Locator> {
  const head = page.locator(`#season-${line}-line`);
  if (line !== 'space') {
    await head.click();
  }
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  return page.locator('hortinis-value-reason').filter({ has: head });
}

function projects(page: Page): Locator {
  return page.locator('hortinis-project-list .row__open');
}

test('fills a season in on a phone, keeps what the gardener chose and creates it', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const sent = await answerLookup(context);
  await page.clock.setFixedTime(new Date(2027, 0, 19, 10));
  await page.setViewportSize(phone);
  await importFixture(page, { gardenPlanning: true });
  await startGarden(page, beds);

  // The frost date from a town, with the service worker in control. Each tap sends one request.
  await waitForOfflineShell(page);
  await page.getByRole('button', { name: 'Set: Last spring frost' }).click();
  await page.getByRole('button', { name: 'Look it up from a town' }).click();
  await expect(page.getByRole('heading', { name: 'What is sent' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Town' }).fill('Mérignac');
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('radio', { name: /^Mérignac/ })).toBeChecked();
  expect(sent).toEqual([`${towns}&language=en`]);
  await page.getByRole('button', { name: 'Get the frost date' }).click();
  await expect(page.locator('.result__date')).toHaveText('6 March');
  expect(sent).toEqual([`${towns}&language=en`, temperatures]);
  await expect(page.getByRole('dialog')).toContainText('This is an average, not a safe date.');
  await page.getByRole('button', { name: 'Use this date' }).click();
  await expect(page.locator('.frost__text')).toContainText('Last frost 6 March');

  // Three crops and a green manure at once, all empty.
  await page.getByRole('button', { name: /^Draft a season/ }).click();
  await page.getByRole('button', { name: 'Choose crops' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose crops' });
  for (const crop of ['Planning tomato', 'Planning bean', 'Planning lettuce']) {
    await picker.getByRole('checkbox', { name: crop }).check();
  }
  await picker.getByRole('tab', { name: 'Green manures · 2' }).click();
  await picker.getByRole('checkbox', { name: 'Planning rye' }).check();
  await picker.getByRole('button', { name: 'Add 4 crops' }).click();
  await expect(picker).toBeHidden();
  const rows = page.locator('hortinis-season-list .text');
  await expectTexts(rows, [
    'Planning tomato No amount Still needed: space, Sow or Plant, dates',
    'Planning bean No amount Still needed: space, Sow or Plant, dates',
    'Planning lettuce No amount Still needed: space, Sow or Plant, dates',
    'Planning rye Green manure Sow Still needed: space, dates',
  ]);
  await messageGone(page);

  // One amount and one space of the gardener's, then a first run.
  const open = (crop: string) => page.locator('.open', { hasText: crop }).click();
  const done = () => page.getByRole('button', { name: 'Done' }).click();
  await open('Planning tomato');
  await page.getByRole('textbox', { name: 'Seeds or plants' }).fill('40');
  await done();
  await open('Planning bean');
  await page.getByRole('combobox', { name: 'Space' }).click();
  await page.getByRole('option', { name: 'West bed', exact: true }).click();
  await done();
  const outcome = page.locator('.outcome');
  await page.getByRole('button', { name: 'Fill in the draft' }).click();
  await expect(outcome).toBeFocused();
  await expect(outcome).toContainText('3 of 4 crops are ready to review');
  await expect(outcome).toContainText('12 empty values filled in. 1 crop still needs you.');
  const rye =
    'Planning rye Green manure Sow · 3 September – 15 November · West bed 8 m² ' +
    'Filled in: space, dates, area';
  await expectTexts(rows, [
    'Planning tomato Plant · 15–29 May 40 plants about 20 m² Filled in: Sow or Plant, dates ' +
      'Still needed: space No sunny space has 20 m² free from 15 May.',
    'Planning bean Sow · 15 April – 29 May · West bed 8 m² about 200 plants ' +
      'Filled in: Sow or Plant, dates, area',
    'Planning lettuce Plant · 13 February – 13 March · North bed 6 m² about 80 plants ' +
      'Filled in: space, Sow or Plant, dates, area',
    rye,
  ]);

  // Why these dates, and the space the gardener chose. The filled area becomes theirs.
  await open('Planning bean');
  await expect(page.locator('#season-space-line')).toContainText('You entered');
  const dates = await why(page, 'dates');
  await expect(dates.getByRole('img', { name: /^Counted from your last frost/ })).toBeVisible();
  for (const text of [
    '7 to 84 days after 6 March.',
    'planning.example',
    'Crop · Bordeaux, France',
    'Curator accepted',
    'Catalog 1.0.0',
    'Using the days both agree on is Hortinis’s own rule.',
  ]) {
    await expect(dates).toContainText(text);
  }
  await page.getByLabel('Area (m²)', { exact: true }).fill('3');
  await expect(page.locator('#season-amount-line')).toContainText('You entered');
  await done();

  // The tomatoes fit nowhere, and go in West bed anyway.
  await open('Planning tomato');
  const space = await why(page, 'space');
  await expect(space).toContainText('No sunny space has 20 m² free from 15 May.');
  await expectTexts(space.locator('dd'), [
    'At most 5 m² free, needs 20 m²',
    'Partial shade, needs full sun. At most 6 m² free, needs 20 m²',
  ]);
  await space.getByRole('button', { name: 'Choose a space anyway' }).click();
  const anyway = page.getByRole('dialog', { name: 'Choose a space' });
  await anyway.getByRole('button', { name: /^West bed/ }).click();
  await expect(anyway).toBeHidden();
  await done();

  // A corrected frost date changes nothing until the gardener fills in again.
  await page.getByRole('button', { name: 'More for Season draft' }).click();
  await page.getByRole('menuitem', { name: 'Last spring frost' }).click();
  await enterFrost(page, '10', 'April');
  const notice = page.locator('.outcome--frost');
  await expect(notice).toContainText('Your last frost date is now 10 April');
  await expect(notice).toContainText('3 crops have dates filled in with 6 March.');
  const problem = 'West bed: at most 5 m² free, needs 20 m².';
  const before = [
    'Planning tomato Plant · 15–29 May · West bed 40 plants about 20 m² ' +
      `Dates from the old frost date ${problem}`,
    'Planning bean Sow · 15 April – 29 May · West bed 3 m² about 75 plants ' +
      'Dates from the old frost date',
    'Planning lettuce Plant · 13 February – 13 March · North bed 6 m² about 80 plants ' +
      'Dates from the old frost date',
    rye,
  ];
  await expectTexts(rows, before);

  // The 40 plants, the 3 m² and both choices of West bed stay in the second run.
  await notice.getByRole('button', { name: 'Fill in again' }).click();
  await expect(notice).toBeHidden();
  await expect(outcome).toContainText('6 values changed in 4 crops.');
  const after = [
    'Planning tomato Plant · 15 May – 15 June · West bed 40 plants about 20 m² ' +
      `Filled in: Sow or Plant, dates Changed just now: dates ${problem}`,
    'Planning bean Sow · 17 April – 16 June · West bed 3 m² about 75 plants ' +
      'Filled in: Sow or Plant, dates Changed just now: dates',
    'Planning lettuce Plant · 20 March – 17 April · North bed 6 m² about 80 plants ' +
      'Filled in: space, Sow or Plant, dates, area Changed just now: dates',
    'Planning rye Green manure Sow · 1 September – 15 November · North bed 6 m² ' +
      'Filled in: space, dates, area Changed just now: space, dates, area 8 m² → 6 m²',
  ];
  await expectTexts(rows, after);
  await page.getByRole('button', { name: 'Undo filling in' }).click();
  await expect(notice).toBeVisible();
  await expectTexts(rows, before);
  await messageGone(page);

  // Leave, reload offline, resume and fill in again.
  await page.getByRole('button', { name: 'Back: Plan' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  const resume = page.getByRole('button', { name: /^Season draft/ });
  await expect(resume).toContainText('4 crops');
  await resume.click();
  await expectTexts(rows, before);
  await page.getByRole('button', { name: 'Fill in the draft' }).click();
  await expectTexts(rows, after);

  // Own seedlings add one task with the projects, which Undo takes back.
  await open('Planning tomato');
  await page.getByRole('switch', { name: 'I grow my own seedlings' }).click();
  const task = 'Sow Planning tomato indoors';
  const due = 'Due 1 March · until 13 March';
  await expect(page.locator('[data-field="seedlings"]')).toContainText(due);
  await done();
  const create = async () => {
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeFocused();
    await expect(page.locator('.sum')).toHaveText('4 crop projects from 4 crops · 1 task');
    await expectTexts(page.locator('.tasks li'), [`${task} ${due}`]);
    await page.getByRole('button', { name: 'Create 4 crop projects' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
    await expect(page.getByText('4 crop projects and 1 task created.')).toBeVisible();
    await expectTexts(projects(page), [
      'Planning lettuce Plant · 20 March – 17 April · North bed · 6 m² Starts Sat 20 Mar',
      'Planning bean Sow · 17 April – 16 June · West bed · 3 m² Starts Sat 17 Apr',
      'Planning tomato Plant · 15 May – 15 June · West bed · 40 plants Starts Sat 15 May',
      'Planning rye Sow · 1 September – 15 November · North bed · 6 m² Starts Wed 1 Sept',
    ]);
  };
  const tasks = async (expected: number) => {
    await messageGone(page);
    await (await navigation(page)).getByRole('link', { name: 'Tasks' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeFocused();
    const found = page.locator('.task').filter({ hasText: task });
    await expect(found).toHaveCount(expected);
    return found;
  };
  await create();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('4 crop projects and 1 task removed.')).toBeVisible();
  await expect(projects(page)).toHaveCount(0);
  await tasks(0);
  await openPlan(page);
  await resume.click();
  await create();
  await expect(await tasks(1)).toContainText('until 13 March');
  expect(sent).toHaveLength(2);
});

test('fills a season in by keyboard on a desktop', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date(2027, 0, 19, 10));
  await page.setViewportSize(phone);
  await importFixture(page, { gardenPlanning: true });
  await startGarden(page, beds);
  await page.setViewportSize(desktop);

  // From here on, only the keyboard.
  const press = async (target: Locator, key = 'Enter', direction = 'Tab') => {
    await tabTo(page, target, direction);
    await page.keyboard.press(key);
  };
  await press(page.getByRole('button', { name: /^Draft a season/ }));
  await expect(page.locator('#season-add')).toBeFocused();
  await press(page.getByRole('button', { name: 'Choose crops' }));
  const picker = page.getByRole('dialog', { name: 'Choose crops' });
  const search = picker.getByRole('textbox', { name: 'Search crops' });
  await expect(search).toBeFocused();
  for (const crop of ['Planning tomato', 'Planning onion']) {
    await page.keyboard.type(crop);
    await press(picker.getByRole('checkbox', { name: crop }), 'Space');
    await press(picker.getByRole('button', { name: 'Clear the search' }), 'Enter', 'Shift+Tab');
    await expect(search).toBeFocused();
    // Focus moves before the text goes, so typing at once would add to it.
    await expect(search).toHaveValue('');
  }
  await tabTo(page, picker.getByRole('tab', { name: 'Crops' }));
  await page.keyboard.press('ArrowRight');
  await expect(picker.getByRole('tab', { name: 'Green manures' })).toBeFocused();
  await press(picker.getByRole('checkbox', { name: 'Planning rye' }), 'Space');
  await press(picker.getByRole('button', { name: 'Add 3 crops' }));
  await expect(picker).toBeHidden();
  const rows = page.locator('tr[data-row]');
  await expect(rows).toHaveCount(3);

  // The first run says what is missing, and takes the frost date on the way.
  await press(page.getByRole('button', { name: 'Fill in the draft' }), 'Enter', 'Shift+Tab');
  const sheet = page.getByRole('dialog', { name: 'Fill in the draft' });
  await press(sheet.getByRole('button', { name: 'Set: Last spring frost' }));
  const frost = page.getByRole('dialog', { name: 'Last spring frost' });
  for (const [field, first, value, down] of [
    ['Day', '1', '6', 5],
    ['Month', 'January', 'March', 2],
  ] as const) {
    await press(frost.getByRole('combobox', { name: field }));
    const active = page.locator('.mat-mdc-option-active');
    await expect(active).toHaveText(first);
    for (let index = 0; index < down; index++) {
      await page.keyboard.press('ArrowDown');
    }
    await expect(active).toHaveText(value);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toBeHidden();
  }
  await press(frost.getByRole('button', { name: 'Save', exact: true }));
  await expect(frost).toBeHidden();
  await press(sheet.getByRole('button', { name: 'Fill in', exact: true }));
  const outcome = page.locator('.outcome');
  await expect(outcome).toBeFocused();
  await expect(outcome).toContainText('2 of 3 crops are ready to review');
  await expect(rows.nth(0)).toContainText('15–29 May');
  await expect(rows.nth(1)).toContainText('Sown or planted: yours to choose');
  await expect(rows.nth(2)).toContainText('1 September – 15 November');

  // The onion is sown or planted by default, so the gardener chooses.
  const name = (index: number) => rows.nth(index).locator('.name');
  await tabTo(page, name(0));
  await page.keyboard.press('ArrowDown');
  await expect(name(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Space' })).toBeFocused();
  await press(page.getByRole('radio', { name: 'Sow', exact: true }), 'ArrowRight');
  await expect(page.getByRole('radio', { name: 'Plant', exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(name(1)).toBeFocused();
  await press(page.getByRole('button', { name: 'Fill in the draft' }), 'Enter', 'Shift+Tab');
  await expect(outcome).toBeFocused();
  await expect(outcome).toContainText('4 values changed in 2 crops.');
  await expect(rows.nth(0)).toContainText('Changed just now: area 8 m² → 4 m²');
  await expect(rows.nth(1)).toContainText('1–13 March');
  await press(page.getByRole('button', { name: 'Undo filling in' }));
  await expect(outcome).toHaveCount(0);
  await expect(rows.nth(0)).not.toContainText('4 m²');
  await expect(rows.nth(1)).not.toContainText('1–13 March');
  await press(page.getByRole('button', { name: 'Fill in the draft' }), 'Enter', 'Shift+Tab');
  await expect(outcome).toBeFocused();
  await press(page.getByRole('button', { name: 'Review and create' }), 'Enter', 'Shift+Tab');
  await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeFocused();
  await press(page.getByRole('button', { name: 'Create 3 crop projects' }));
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await expectTexts(projects(page), [
    'Planning onion Plant · 1–13 March · West bed · 4 m² Starts Mon 1 Mar',
    'Planning tomato Plant · 15–29 May · West bed · 4 m² Starts Sat 15 May',
    'Planning rye Sow · 1 September – 15 November · North bed · 6 m² Starts Wed 1 Sept',
  ]);
});

test('fits the frost, picker, draft, reasons and review in French at 320 px', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await answerLookup(context);
  await page.clock.setFixedTime(new Date(2027, 0, 19, 10));
  await page.setViewportSize(phone);
  await importFixture(page, { gardenPlanning: true });
  await startGarden(page, beds);
  await page.setViewportSize({ width: 320, height: 640 });
  await selectLanguage(page, 'Français');
  const fits = async (root: Locator) => {
    await expectNoHorizontalScroll(page);
    await expectNoClippedText(root);
  };
  const season = page.locator('hortinis-season');

  await page.getByRole('button', { name: 'Indiquer : Dernière gelée de printemps' }).click();
  const frost = page.getByRole('dialog');
  await expect(frost).toBeVisible();
  await fits(frost);
  await page.getByRole('button', { name: 'Chercher d’après une ville' }).click();
  await page.getByRole('textbox', { name: 'Ville' }).fill('Mérignac');
  await fits(frost);
  await page.getByRole('button', { name: 'Rechercher' }).click();
  await expect(page.getByRole('radio', { name: /^Mérignac/ })).toBeChecked();
  await fits(frost);
  await page.getByRole('button', { name: 'Obtenir la date' }).click();
  await expect(page.locator('.result__date')).toHaveText('6 mars');
  await fits(frost);
  await page.getByRole('button', { name: 'Utiliser cette date' }).click();
  await expect(frost).toBeHidden();
  await fits(page.locator('hortinis-plan'));

  await page.getByRole('button', { name: /^Préparer une saison/ }).click();
  await page.getByRole('button', { name: 'Choisir des cultures' }).click();
  const picker = page.getByRole('dialog', { name: 'Choisir des cultures' });
  await picker.getByRole('checkbox', { name: 'Tomate planifiée' }).check();
  await picker.getByRole('checkbox', { name: 'Oignon planifié' }).check();
  await fits(picker);
  await picker.getByRole('tab', { name: 'Engrais verts' }).click();
  await picker.getByRole('checkbox', { name: 'Seigle planifié' }).check();
  await fits(picker);
  await picker.getByRole('button', { name: 'Ajouter 3 cultures' }).click();
  await expect(picker).toBeHidden();
  const rows = page.locator('hortinis-season-list .text');
  await expect(rows).toHaveCount(3);
  await messageGone(page);
  await page.locator('.open', { hasText: 'Tomate planifiée' }).click();
  await page.locator('[data-field="amount"] input[inputmode="numeric"]').fill('40');
  await page.getByRole('button', { name: 'Terminé' }).click();
  await page.getByRole('button', { name: 'Remplir le brouillon' }).click();
  await expect(page.locator('.outcome')).toBeFocused();
  await expect(rows.first()).toContainText('Rempli : Semer ou Planter, dates');
  await fits(season);

  await page.locator('.open', { hasText: 'Tomate planifiée' }).click();
  await expect(await why(page, 'space')).toContainText('North bed Mi-ombre');
  await expect(await why(page, 'start')).toContainText('Méthode habituelle au catalogue');
  await expect(await why(page, 'dates')).toContainText('7 à 84 jours après le 6 mars.');
  await fits(season);
  await page.getByRole('button', { name: 'Choisir un espace quand même' }).click();
  const anyway = page.getByRole('dialog');
  await expect(anyway.getByRole('button', { name: /^West bed/ })).toBeVisible();
  await fits(anyway);
  await anyway.getByRole('button', { name: /^West bed/ }).click();
  await expect(anyway).toBeHidden();
  await page.getByRole('switch', { name: 'Je fais mes propres plants' }).click();
  await expect(page.locator('[data-field="seedlings"]')).toContainText('Tomate planifiée');
  await fits(season);
  await page.getByRole('button', { name: 'Terminé' }).click();
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expect(page.locator('.tasks')).toBeVisible();
  await expect(page.locator('.project')).toHaveCount(2);
  await fits(season);
});

test('fills in the dates of 2026.12.22-internal-r13', async ({ page }) => {
  test.skip(!december22Preview, 'The December 22 r13 catalog preview directory is required.');
  test.setTimeout(240_000);
  await page.clock.setFixedTime(new Date(2027, 0, 19, 10));
  await page.setViewportSize(phone);
  await page.goto('/catalog-preview');
  await importDirectory(page, resolve(december22Preview!, 'catalog'));
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 120_000,
  });
  await startGarden(page, [
    { name: 'Tomato bed', width: '2', length: '2', sun: 'Full sun' },
    { name: 'Rye bed', width: '4', length: '2', sun: 'Full sun' },
  ]);
  await page.getByRole('button', { name: 'Set: Last spring frost' }).click();
  await enterFrost(page, '6', 'March');
  await page.setViewportSize(desktop);
  await page.getByRole('button', { name: /^Draft a season/ }).click();

  await page.getByRole('button', { name: 'Choose crops' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose crops' });
  await picker.getByRole('tab', { name: 'Green manures · 4' }).click();
  await expectTexts(picker.locator('.crops .name'), [
    'Crimson clover cover crop',
    'Hairy vetch cover crop',
    'Phacelia cover crop',
    'Winter rye cover crop',
  ]);
  await picker.getByRole('checkbox', { name: 'Phacelia cover crop' }).check();
  await picker.getByRole('checkbox', { name: 'Winter rye cover crop' }).check();
  await picker.getByRole('button', { name: 'Add 2 crops' }).click();
  await expect(picker).toBeHidden();

  const rows = page.locator('tr[data-row]');
  const name = page.locator('#season-crop-name');
  const select = async (crop: string) => {
    await rows.filter({ hasText: crop }).first().locator('.name').click();
    await expect(name).toHaveText(crop);
  };
  const chooseSpace = async (space: string) => {
    await page.getByRole('combobox', { name: 'Space' }).click();
    await page.getByRole('option', { name: space, exact: true }).click();
  };
  const whole = async () => {
    await page.getByRole('radio', { name: 'Area', exact: true }).click();
    await page.locator('hortinis-season-amount .fill').click();
  };
  let count = 2;
  const add = async (crop: string, space?: string) => {
    await page.locator('#season-add').fill(crop);
    await page.locator('#season-add').press('Enter');
    await expect(rows).toHaveCount(++count);
    await expect(rows.last()).toHaveClass(/selected/);
    await expect(name).toHaveText(crop);
    if (space) {
      await chooseSpace(space);
    }
  };
  for (const green of ['Phacelia cover crop', 'Winter rye cover crop']) {
    await select(green);
    await chooseSpace('Rye bed');
  }
  await add('French bean', 'Rye bed');
  await whole();
  await add('Tomato', 'Tomato bed');
  await whole();
  await add('Cultivated carrot', 'Tomato bed');
  await add('Leek', 'Tomato bed');
  await add('Courgette');
  await page.getByRole('textbox', { name: 'Seeds or plants' }).fill('4');
  await add('French bean', 'Tomato bed');
  await page.getByRole('button', { name: 'Fill in the draft' }).click();
  await expect(page.locator('.outcome')).toBeVisible();
  await page.getByRole('switch', { name: /^Repeat/ }).click();

  const expectDates = async (crop: Locator, dates: string) =>
    expect.poll(async () => (await texts(crop.locator('td').nth(1)))[0]).toContain(dates);
  const row = (crop: string) => rows.filter({ hasText: crop });
  await expectDates(row('Tomato bed').filter({ hasText: /^\s*Tomato/ }), '15–29 May Plant');
  await expectDates(row('Cultivated carrot'), '15–27 March Sow');
  await expectDates(row('Leek'), '15–20 March Plant');
  await expectDates(row('Courgette'), '15 April – 30 May Plant');
  await expectDates(row('French bean').first(), '15 April – 29 May Sow');
  await expectDates(row('Winter rye cover crop'), '3 September – 15 November Sow');
  await select('Courgette');
  // The tomatoes planted until 29 May keep their bed until 12 December.
  const space = await why(page, 'space');
  await expectTexts(space.locator('dd'), [
    'Full until about 12 December',
    'Full until about 2 September',
  ]);
  await expect(space).toContainText('up to 120 days to harvest, up to 11 weeks of picking');

  // Peppers follow in the rye's bed on 1 June 2028, and two sowings of beans share their dates.
  await add('Sweet pepper', 'Rye bed');
  await page.getByRole('radio', { name: 'Plant', exact: true }).click();
  await whole();
  for (const label of ['Start', 'End']) {
    await page.getByRole('textbox', { name: label, exact: true }).click();
    const calendar = page.locator('mat-calendar');
    if (label === 'Start') {
      await calendar.getByRole('button', { name: 'Choose month and year' }).click();
      await calendar.getByRole('button', { name: '2028' }).click();
      await calendar.locator('.mat-calendar-body-cell', { hasText: 'JUN' }).click();
    }
    await calendar.locator('.mat-calendar-body-cell').first().click();
    await expect(calendar).toBeHidden();
  }
  await page.getByRole('button', { name: 'Fill in the draft' }).click();
  await expect(page.locator('.outcome')).toContainText('again');
  await expect(row('French bean').last()).toContainText('2 sowings, 3 weeks apart');
  await row('French bean').last().locator('.name').click();
  await expectTexts(page.locator('.repeats li'), [
    'Sowing 1 of 2 15 April – 5 May',
    'Sowing 2 of 2 6–26 May',
  ]);
  await select('Winter rye cover crop');
  await expectTexts(page.locator('[data-field="between"] dd'), [
    'French bean Finished by about 2 September',
    'Sow 3 September – 6 October Dig in before heading, by 30 April 2028 ' +
      'Must be free again by 31 May 2028 Includes 3–4 weeks of waiting after digging in.',
    'Sweet pepper Planned from 1 June 2028',
  ]);
  await select('Phacelia cover crop');
  await expect(page.locator('#season-dates-line')).toContainText(
    'No space is empty long enough at the right time.',
  );
});
