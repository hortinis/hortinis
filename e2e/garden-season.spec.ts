import { expect, type Locator, type Page, test } from '@playwright/test';
import { resolve } from 'node:path';
import {
  addSpace,
  chooseDay,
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
 * Garden walk milestone 7 acceptance: a season draft with its estimates, the crop projects it
 * creates, then recording fewer seeds than planned and planning the rest, on a production build
 * with the synthetic catalog's yields and spacings. The scenario starts on Tuesday 19 January
 * 2027. A last test checks the estimates of the 2026.12.22-internal-r13 release when its
 * directory is set.
 */

const december22Preview = process.env['HORTINIS_DECEMBER_22_R13_CATALOG_PREVIEW_DIR'];
const desktop = { width: 1366, height: 900 };

/** A garden with Bed 1 (3 × 1.5 m) on its plan, left on the Plan page. */
async function startGarden(page: Page): Promise<void> {
  await (await navigation(page)).getByRole('link', { name: 'Garden walk' }).click();
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }), 'Allotment');
  await addSpace(page, 'Bed 1');
  await openPlan(page);
  await page.getByLabel('Width (m)').fill('10');
  await page.getByLabel('Length (m)').fill('6');
  await page.getByRole('button', { name: 'Save size' }).click();
  await expect(page.locator('.plan-top__size')).toHaveText('10 × 6 m');
}

async function placeBed(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Put on plan' }).click();
  const editor = page.getByRole('dialog', { name: 'Place Bed 1' });
  await editor.getByLabel('Width (m)').fill('3');
  await editor.getByLabel('Length (m)').fill('1.5');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeHidden();
}

/** Texts without the word joiners that keep a range on one line. */
async function texts(locator: Locator): Promise<string[]> {
  return (await locator.allTextContents()).map((text) =>
    text.replace(/⁠/g, '').replace(/\s+/g, ' ').trim(),
  );
}

/** Waits until each text is the one expected, or matches its pattern. */
async function expectTexts(locator: Locator, expected: (string | RegExp)[]): Promise<void> {
  await expect
    .poll(() => texts(locator))
    .toEqual(
      expected.map((text) => (typeof text === 'string' ? text : expect.stringMatching(text))),
    );
}

/** The seeds or plants, area and harvest lines of the open crop. */
function results(page: Page): Locator {
  return page.locator('hortinis-season-amount .line');
}

/** Phone: adds a crop to sow from its own screen, which it leaves open. */
async function addCrop(page: Page, name: string, variety?: string): Promise<void> {
  await messageGone(page);
  await page.getByRole('button', { name: /^Add (one crop by name|another)$/ }).click();
  const crop = page.getByRole('combobox', { name: 'Crop', exact: true });
  await expect(crop).toBeFocused();
  await crop.fill(name);
  await page
    .getByRole('option', { name: new RegExp(`^(${name}|Use “${name}” as your own crop)`) })
    .first()
    .click();
  if (variety) {
    await page.getByLabel('Variety (optional)').fill(variety);
    await page
      .getByRole('option', { name: new RegExp(`^${variety}`) })
      .first()
      .click();
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    variety ? `${name} · ${variety}` : name,
  );
  // A new crop has no method until the gardener chooses one.
  await page.getByRole('radio', { name: 'Sow', exact: true }).click();
}

async function chooseBed(page: Page): Promise<void> {
  await page.getByRole('combobox', { name: 'Space' }).click();
  await page.getByRole('option', { name: 'Bed 1', exact: true }).click();
}

async function enter(page: Page, kind: string, field: string, value: string): Promise<void> {
  await page.getByRole('radio', { name: kind, exact: true }).click();
  await page.getByLabel(field, { exact: true }).fill(value);
}

/** Opens the spacings, takes the one whose text starts as given and uses it. */
async function useSpacing(page: Page, crop: string, text: string): Promise<void> {
  await page.locator('#season-spacing-button').click();
  const dialog = page.getByRole('dialog', { name: `Spacing for ${crop}` });
  await dialog.locator('.card', { hasText: text }).getByRole('radio').check();
  await dialog.getByRole('button', { name: 'Use this spacing' }).click();
  await expect(dialog).toBeHidden();
}

function projects(page: Page): Locator {
  return page.locator('hortinis-project-list .row__open');
}

test('drafts a season on a phone, creates it once, then plans what was not sown', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  await page.clock.setFixedTime(new Date(2027, 0, 19, 10));
  await page.setViewportSize(phone);
  await importFixture(page, { gardenSeason: true });
  await startGarden(page);
  await placeBed(page);
  await page.getByRole('button', { name: /^Draft a season/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Season draft' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'What do you want to grow?' })).toBeVisible();

  // By harvest, with the catalog's default spacing.
  await addCrop(page, 'Season crop');
  await chooseBed(page);
  await enter(page, 'Harvest', 'Harvest wanted (kg)', '10');
  const byDefault = [
    'Plants About 83–133 Estimate Plants left growing, not seeds to sow.',
    'Area About 1.3–2 m² Estimate Yield from Bordeaux, France Bed 1 is 4.5 m²',
    'Harvest 10 kg You entered',
  ];
  await expectTexts(results(page), byDefault);
  const spacing = page.locator('.spacing__text');
  await expectTexts(spacing, [
    'Spacing 5 cm apart, rows 30 cm The catalog’s default spacing when sown',
  ]);

  // Where the figures come from.
  await page.getByRole('button', { name: 'How this is estimated' }).click();
  const how = page.locator('hortinis-project-estimate');
  await expectTexts(how.locator('.step'), [
    'Area: 10 kg ÷ 5–8 kg/m² = 1.3–2 m²',
    'Plants: 1.3–2 m² × 67 plants/m² = 83–133',
  ]);
  await expect(how).toContainText('Root, total fresh weight before grading');
  await expect(how).toContainText('Growing system: In-ground market garden');
  await expectTexts(how.locator('.scope'), ['Crop · Season crop', 'Crop · Season crop']);
  for (const source of await how.locator('.source').all()) {
    await expect(source).toContainText('season.example');
    await expect(source).toContainText('Curator accepted');
    await expect(source).toContainText('Catalog 1.0.0');
  }

  // Compare the spacings for this harvest, choose another, then go back to the default.
  await page.locator('#season-spacing-button').click();
  const spacings = page.getByRole('dialog', { name: 'Spacing for Season crop' });
  const cards = spacings.locator('.card__text');
  await expect(cards).toHaveCount(6);
  expect((await texts(cards)).slice(0, 2)).toEqual([
    '5 cm apart, rows 30 cm Catalog default 67 plants per m² For 10 kg wanted: about 83–133 plants',
    '5–7.5 cm apart, rows 15–30 cm 44–133 plants per m² For 10 kg wanted: about 56–267 plants',
  ]);
  await expect(spacings.getByRole('radio').first()).toBeChecked();
  await cards.nth(1).click();
  await spacings.getByRole('button', { name: 'Use this spacing' }).click();
  await expect(spacings).toBeHidden();
  await expect(page.locator('#season-spacing-button')).toBeFocused();
  await expectTexts(results(page), [
    'Plants About 56–267 Estimate Plants left growing, not seeds to sow.',
    byDefault[1]!,
    byDefault[2]!,
  ]);
  await expect(spacing).not.toContainText('default');
  await useSpacing(page, 'Season crop', 'Catalog default');
  await expectTexts(results(page), byDefault);
  await expect(spacing).toContainText('The catalog’s default spacing when sown');

  // The catalog's dates, sown twice, three weeks apart.
  await page.getByRole('button', { name: /^Sowing and planting windows/ }).click();
  await page.getByRole('button', { name: /^Use these dates/ }).click();
  await expect(page.locator('.window__use')).toContainText('Used: 15 Mar – 16 May 2027');
  await page.getByRole('switch', { name: 'Repeat this sowing' }).click();
  await page.getByRole('combobox', { name: 'Weeks apart' }).click();
  await page.getByRole('option', { name: '3', exact: true }).click();
  await expectTexts(page.locator('.repeats li'), [
    'Sowing 1 of 2 15 March – 16 May',
    'Sowing 2 of 2 5 April – 6 June',
  ]);

  // By area, for a variety with its own yield and the broader crop's default spacing.
  await addCrop(page, 'Season crop', 'Season cultivar');
  await chooseBed(page);
  await page.getByRole('radio', { name: 'Plant', exact: true }).click();
  await page.getByRole('checkbox', { name: 'No date yet' }).check();
  await enter(page, 'Area', 'Area (m²)', '2');
  await expectTexts(results(page), [
    'Plants About 32 Estimate',
    'Area 2 m² You entered Bed 1 is 4.5 m²',
    'Harvest About 10.4 kg Estimate Yield from Bordeaux, France',
  ]);
  await page.getByRole('button', { name: 'How this is estimated' }).click();
  await expectTexts(how.locator('.scope'), [
    'Variety · Season cultivar',
    'Broader crop · Season family',
  ]);
  await expect(how).toContainText('The source does not state how the yield was weighed.');

  // By number, with no default spacing for sowing and several yields.
  await addCrop(page, 'Twin crop');
  await chooseBed(page);
  await enter(page, 'Seeds', 'Seeds', '60');
  await expectTexts(results(page), [
    'Seeds 60 You entered',
    'Area Choose a spacing to estimate this Bed 1 is 4.5 m²',
    'Harvest The catalog has several yields for Twin crop, so none is used.',
  ]);
  await useSpacing(page, 'Twin crop', '15 cm apart, rows 30 cm');
  await expect
    .poll(async () => (await texts(results(page)))[1])
    .toBe('Area About 2.7 m² Estimate If every seed becomes a plant Bed 1 is 4.5 m²');
  await chooseDay(page, page.getByLabel('Start', { exact: true }), 25);
  await chooseDay(page, page.getByLabel('End', { exact: true }), 31);

  // The gardener's own crop takes a number only.
  await addCrop(page, 'Purple bean');
  await chooseBed(page);
  await page.getByRole('radio', { name: 'Plant', exact: true }).click();
  await page.getByRole('checkbox', { name: 'No date yet' }).check();
  await expect(page.locator('hortinis-season-amount')).toContainText('“Purple bean” is your own');
  await expect(page.getByRole('radio', { name: 'Harvest', exact: true })).toHaveCount(0);
  await page.getByLabel('Plants', { exact: true }).fill('12');

  // A yield from a growth chamber is not used.
  await addCrop(page, 'Chamber crop');
  await chooseBed(page);
  await page.getByRole('checkbox', { name: 'No date yet' }).check();
  await enter(page, 'Harvest', 'Harvest wanted (kg)', '5');
  await expectTexts(results(page), [
    'Plants Not estimated',
    'Area The catalog’s harvest figure comes from a growth chamber or soilless culture, so it isn’t used. Bed 1 is 4.5 m²',
    'Harvest 5 kg You entered Your harvest is kept as a goal.',
  ]);

  // Unfinished, and without anything in the catalog.
  await addCrop(page, 'Silent season crop');
  await enter(page, 'Area', 'Area (m²)', '3');
  await expectTexts(results(page), [
    'Plants No spacing in the catalog for Silent season crop',
    'Area 3 m² You entered',
    'Harvest No yield in the catalog for Silent season crop',
  ]);
  await page.getByRole('button', { name: 'Done' }).click();
  const list = [
    'Season crop Yours to plan Sow · 15 March – 16 May · Bed 1 2 sowings, 3 weeks apart 10 kg wanted about 1.3–2 m²',
    'Season crop · Season cultivar Yours to plan Plant · No date yet · Bed 1 2 m² about 32 plants',
    'Twin crop Yours to plan Sow · 25–31 January · Bed 1 60 seeds about 2.7 m²',
    'Purple bean own name Plant · No date yet · Bed 1 12 plants',
    'Chamber crop Yours to plan Sow · No date yet · Bed 1 5 kg wanted',
    'Silent season crop Yours to plan Sow 3 m² Still needed: space, dates',
  ];
  const rows = page.locator('hortinis-season-list .text');
  await expectTexts(rows, list);
  await expect(page.getByText('Saved on this device')).toBeVisible();

  // Leave, reload offline and resume.
  await page.getByRole('button', { name: 'Back: Plan' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.reload();
  const resume = page.getByRole('button', { name: /^Season draft/ });
  await expect(resume).toContainText('6 crops · changed Tue 19 Jan');
  await resume.click();
  await expectTexts(rows, list);

  // Create the ready crops with a double tap: each project once, the unfinished crop kept.
  const review = async () => {
    await page.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeFocused();
    await expect(page.locator('.sum')).toHaveText('6 crop projects ready · 1 crop to finish');
    await expect(page.locator('.unfinished')).toContainText('Silent season crop');
    await page.getByRole('button', { name: 'Create the 6 ready' }).dblclick();
    await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
    await expect(projects(page)).toHaveCount(6);
    await expect(resume).toContainText('1 crop · changed');
  };
  await review();
  await expect(resume).toBeFocused();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('6 crop projects removed.')).toBeVisible();
  await messageGone(page);
  await expect(projects(page)).toHaveCount(0);
  await expect(resume).toContainText('6 crops');
  await resume.click();
  await expectTexts(rows, list);
  await review();
  const created = await texts(projects(page));
  for (const project of [
    /^Season crop .*Sowing 1 of 2/,
    /^Season crop .*Sowing 2 of 2/,
    /^Season crop · Season cultivar .*2 m²/,
    /^Twin crop .*60 seeds/,
    /^Purple bean .*12 plants/,
    /^Chamber crop .*5 kg/,
  ]) {
    expect(
      created.filter((text) => project.test(text)),
      String(project),
    ).toHaveLength(1);
  }
  await context.setOffline(false);

  // A week later, 40 of the 60 seeds are sown from the walk, and the rest is planned.
  await page.clock.setFixedTime(new Date(2027, 0, 26, 10));
  await page.goto('/walk');
  const planned = page.getByRole('region', { name: 'Planned here' });
  await expect(planned).toContainText('Twin crop');
  await planned.getByRole('button', { name: /Record sowing/ }).click();
  const record = page.getByRole('dialog', { name: 'Record sowing' });
  const sown = record.getByLabel('Seeds sown (optional)');
  await expect(sown).toHaveValue('60');
  await sown.fill('40');
  await expect(record).toContainText('20 fewer than the 60 planned.');
  await record.getByRole('button', { name: 'Record sowing' }).click();
  await expect(record).toBeHidden();
  await page.getByRole('button', { name: 'Plan the remaining 20' }).click();
  const form = page.getByRole('dialog', { name: 'Plan a crop' });
  await expect(form.getByRole('heading', { name: 'Plan a crop' })).toBeFocused();
  await expect(form.getByLabel('Crop', { exact: true })).toHaveValue('Twin crop');
  await expect(form.getByLabel('Seeds to sow (optional)')).toHaveValue('20');
  await form.getByRole('button', { name: 'Save project' }).click();
  await expect(form).toBeHidden();

  // One planting of 40 seeds, and the rest still planned here.
  await expect(planned).toContainText('Twin crop Sow · 25–31 January · 20 seeds');
  await page.getByRole('button', { name: 'More for Twin crop' }).click();
  await page.getByRole('menuitem', { name: /^Change/ }).click();
  const change = page.getByRole('dialog', { name: /^Change/ });
  await expect(change.getByLabel(/^Seeds/)).toHaveValue('40');
  await page.keyboard.press('Escape');
  await expect(change).toBeHidden();

  await messageGone(page);
  await openPlan(page);
  const twins = projects(page).filter({ hasText: 'Twin crop' });
  await expect(twins).toHaveCount(2);
  await expect(twins.first()).toContainText('20 seeds');
  await expect(twins.last()).toContainText('40 of 60 seeds sown');
  await twins.last().click();
  const done = page.getByRole('dialog', { name: 'Crop project' });
  await expect(done.locator('.facts')).toContainText('Planned amount60 seeds');
  await expect(done.locator('.facts')).toContainText('Seeds sown40');
  await expect(done.getByRole('button', { name: /^Plan the remaining/ })).toHaveCount(0);
});

test('drafts and creates a season by keyboard on a desktop', async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date(2027, 0, 19, 10));
  await page.setViewportSize(desktop);
  await importFixture(page, { gardenSeason: true });
  await startGarden(page);

  // From here on, only the keyboard.
  await tabTo(page, page.getByRole('button', { name: /^Draft a season/ }));
  await page.keyboard.press('Enter');
  const line = page.locator('#season-add');
  await expect(line).toBeFocused();
  const rows = page.locator('tr[data-row]');
  for (const [index, name] of ['Season crop', 'Purple bean', 'Twin crop'].entries()) {
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(index + 1);
    await expect(line).toBeFocused();
    await expect(line).toHaveValue('');
  }
  await expect(rows.locator('.name')).toHaveText(['Season crop', 'Purple bean', 'Twin crop']);

  // Up to the first crop; Enter goes to the first thing missing, in the panel.
  const name = (index: number) => rows.nth(index).locator('.name');
  await tabTo(page, name(2), 'Shift+Tab');
  await page.keyboard.press('ArrowUp');
  await expect(name(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(name(0)).toBeFocused();
  const space = page.getByRole('combobox', { name: 'Space' });
  const noDate = page.getByRole('checkbox', { name: 'No date yet' });
  const finish = async (index: number) => {
    await page.keyboard.press('Enter');
    await expect(space).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('option', { name: 'Bed 1', exact: true })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(space).toContainText('Bed 1');
    await tabTo(page, page.getByRole('radio', { name: 'Sow', exact: true }));
    await page.keyboard.press('Space');
    await tabTo(page, noDate);
    await page.keyboard.press('Space');
    await expect(noDate).toBeChecked();
    await expect(rows.nth(index)).toContainText('No date yet');
  };
  await finish(0);
  await tabTo(page, page.getByRole('radio', { name: 'Seeds', exact: true }));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Harvest', exact: true })).toBeChecked();
  await tabTo(page, page.getByLabel('Harvest wanted (kg)'));
  await page.keyboard.type('10');
  await expect
    .poll(async () => (await texts(rows.nth(0).locator('td > [aria-hidden]'))).join(' | '))
    .toBe('≈ 83–133 | ≈ 1.3–2 m² | 10 kg');
  await page.keyboard.press('Escape');
  await expect(name(0)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await finish(1);
  await page.keyboard.press('Escape');
  await expect(name(1)).toBeFocused();

  // Twin crop stays unfinished: the review offers the two others.
  await tabTo(page, page.getByRole('button', { name: 'Review and create' }), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeFocused();
  await expect(page.locator('.unfinished')).toContainText('Twin crop');
  await tabTo(page, page.getByRole('button', { name: 'Create the 2 ready' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await expect(projects(page)).toHaveCount(2);
  await expect(projects(page).filter({ hasText: 'Season crop' })).toContainText('10 kg');
  await expect(projects(page).filter({ hasText: 'Purple bean' })).toHaveCount(1);
  const resume = page.getByRole('button', { name: /^Season draft/ });
  await expect(resume).toContainText('1 crop');
  await expect(resume).toBeFocused();
});

test('adds a suggested crop with the mouse and with the keyboard on a desktop', async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await importFixture(page, { gardenSeason: true });
  await startGarden(page);
  await page.getByRole('button', { name: /^Draft a season/ }).click();
  const line = page.locator('#season-add');
  const rows = page.locator('tr[data-row]');
  const heading = page.locator('#season-crop-name');
  await expect(line).toBeFocused();
  await line.fill('Purple bean');
  await line.press('Enter');
  await expect(heading).toHaveText('Purple bean');

  await line.pressSequentially('Season');
  await page.getByRole('option', { name: 'Season crop', exact: true }).click();
  await expect(rows.locator('.name')).toHaveText(['Purple bean', 'Season crop']);
  await expect(heading).toHaveText('Season crop');
  await expect(line).toHaveValue('');
  await expect(line).toBeFocused();

  await page.keyboard.type('Twin');
  await expect(page.getByRole('option', { name: 'Twin crop' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(rows.locator('.name')).toHaveText(['Purple bean', 'Season crop', 'Twin crop']);
  await expect(heading).toHaveText('Twin crop');
  await expect(line).toHaveValue('');
  await expect(line).toBeFocused();
});

test('fits the list, the amount and the review in French at 320 px', async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date(2027, 0, 19, 10));
  await page.setViewportSize({ width: 320, height: 640 });
  await importFixture(page, { gardenSeason: true });
  await startGarden(page);
  await placeBed(page);
  await selectLanguage(page, 'Français');
  const fits = async () => {
    await expectNoHorizontalScroll(page);
    await expectNoClippedText(page.locator('hortinis-season'));
  };

  await page.getByRole('button', { name: /^Préparer une saison/ }).click();
  await page.getByRole('button', { name: 'Ajouter une culture par son nom' }).click();
  const crop = page.getByRole('combobox', { name: 'Culture', exact: true });
  await expect(crop).toBeFocused();
  await crop.fill('Culture de saison');
  await page
    .getByRole('option', { name: /^Culture de saison/ })
    .first()
    .click();
  await page.getByRole('radio', { name: 'Semer', exact: true }).click();
  await page.getByRole('combobox', { name: 'Espace' }).click();
  await page.getByRole('option', { name: 'Bed 1', exact: true }).click();
  await page.locator('hortinis-catalog-windows .toggle').click();
  await page.locator('.window__use').click();
  await page.getByRole('switch').click();
  await page.getByRole('radio', { name: 'Récolte', exact: true }).click();
  await page.getByLabel('Récolte voulue (kg)').fill('2,5');
  await expectTexts(results(page), [
    'Plants Environ 21–33 Estimation Plants laissés en place, pas graines à semer.',
    /^Surface Environ 0,3–0,5 m² Estimation Rendement : /,
    'Récolte 2,5 kg Votre saisie',
  ]);
  await page.getByRole('button', { name: 'D’où vient cette estimation' }).click();
  await expect(page.locator('hortinis-project-estimate .step')).toHaveCount(2);
  await fits();

  // An unfinished crop with a long name.
  await page.getByRole('button', { name: 'Ajouter une autre' }).click();
  await expect(crop).toHaveValue('');
  await crop.fill('Culture à deux rendements');
  await page
    .getByRole('option', { name: /^Culture à deux rendements/ })
    .first()
    .click();
  await page.getByRole('radio', { name: 'Semer', exact: true }).click();
  await page.getByRole('radio', { name: 'Récolte', exact: true }).click();
  await page.getByLabel('Récolte voulue (kg)').fill('12,5');
  await expect(results(page)).toHaveCount(3);
  await fits();
  await page.getByRole('button', { name: 'Terminé' }).click();
  await expect(page.locator('hortinis-season-list .needs')).toContainText('Il manque');
  await fits();
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expect(page.locator('.sum')).toContainText('2 projets de culture prêts');
  await expect(page.locator('hortinis-season-review .project')).toHaveCount(2);
  await fits();
});

test('estimates from the yields and default spacings of 2026.12.22-internal-r13', async ({
  page,
}) => {
  test.skip(!december22Preview, 'The December 22 r13 catalog preview directory is required.');
  test.setTimeout(240_000);
  await page.setViewportSize(desktop);
  await page.goto('/catalog-preview');
  await importDirectory(page, resolve(december22Preview!, 'catalog'));
  await expect(page.getByRole('status')).toHaveText('Catalog preview imported.', {
    timeout: 120_000,
  });
  await startGarden(page);
  await page.getByRole('button', { name: /^Draft a season/ }).click();
  const line = page.locator('#season-add');
  const how = page.locator('hortinis-project-estimate');
  const name = page.locator('#season-crop-name');

  let wanted = 0;
  /** Adds a crop and wants 10 kg of it; its count, area and harvest cells are then expected. */
  const want = async (crop: string, start: 'Sow' | 'Plant', values: string[]) => {
    await line.fill(crop);
    await line.press('Enter');
    // The same crop can come twice, so its name alone does not say that the new row is shown.
    await expect(page.locator('tr[data-row]')).toHaveCount(++wanted);
    await expect(page.locator('tr[data-row]').last()).toHaveClass(/selected/);
    await expect(name).toHaveText(crop);
    await page.getByRole('radio', { name: start, exact: true }).click();
    await enter(page, 'Harvest', 'Harvest wanted (kg)', '10');
    await expectTexts(results(page).locator('.line__value'), [...values, '10 kg']);
    const toggle = page.getByRole('button', { name: 'How this is estimated' });
    if ((await toggle.getAttribute('aria-expanded')) === 'false') {
      await toggle.click();
    }
    await expect(how).toContainText('The source does not state how the yield was weighed.');
    await expect(how).toContainText('Catalog 2026.12.22-internal-r13');
  };

  await want('Cultivated carrot', 'Sow', ['About 167–222', 'About 2.5–3.3 m²']);
  await expect(page.locator('.spacing__text')).toContainText('default spacing when sown');
  await want('Tomato', 'Plant', ['About 2–4', 'About 1–2 m²']);
  await expect(page.locator('.spacing__text')).toContainText('default spacing when planted');
  await want('Tomato', 'Sow', ['Choose a spacing to estimate this', 'About 1–2 m²']);
  await want('Lettuce', 'Plant', ['About 32–123', 'About 2.9–11.1 m²']);
  await want('Golden garden purslane', 'Sow', ['About 111', 'About 4.2 m²']);
  await expectTexts(how.locator('.scope').first(), ['Broader crop · Garden purslane']);

  // Radish lists its other spacings beside the default, which is used until another is chosen.
  await want('Cultivated edible root radish', 'Sow', ['About 1,176–2,222', 'About 5.9–11.1 m²']);
  await page.locator('#season-spacing-button').click();
  const options = page
    .getByRole('dialog', { name: 'Spacing for Cultivated edible root radish' })
    .locator('tr.option');
  await expect(options).toHaveCount(6);
  await expect(options.first()).toContainText('Catalog default');
  await expect(options.first().getByRole('radio')).toBeChecked();
  await expect(options.filter({ hasText: 'Catalog default' })).toHaveCount(1);
});
