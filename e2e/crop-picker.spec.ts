import { expect, type Page, test } from '@playwright/test';
import { addSpace, createGarden, installCatalog } from './helpers';

/** Adds described crops to the installed synthetic catalog, enough to fill any panel. */
async function addSquashes(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error('The catalog could not be changed.'));
      });
    for (const { name } of await indexedDB.databases()) {
      const database = await done(indexedDB.open(name!));
      if (database.objectStoreNames.contains('catalogRecords')) {
        const transaction = database.transaction(['catalogRecords', 'catalogState'], 'readwrite');
        const state = (await done(transaction.objectStore('catalogState').get('preview'))) as {
          active: { id: string };
        };
        const add = (kind: string, record: { id: string }, subjectId?: string) =>
          transaction.objectStore('catalogRecords').add({
            snapshotId: state.active.id,
            id: record.id,
            kind,
            record,
            ...(subjectId ? { subjectId } : {}),
          });
        for (let index = 1; index <= 8; index++) {
          const id = `squash_${index}`;
          add('plant-concept', { id, kind: 'generic', status: 'active' } as { id: string });
          const name = { languageTag: 'en', kind: 'common', value: `Squash ${index}` };
          add('localized-name', { id: `${id}_name`, ...name } as { id: string }, id);
          const description = {
            en: 'A winter squash crop grown for mature fruit, with forms from broad to small.',
            fr: 'Une courge cultivée pour ses fruits mûrs, aux formes larges ou petites.',
          };
          const fact = {
            id: `${id}_fact`,
            status: 'active',
            subject: { type: 'plant-concept', id },
            predicate: 'display_description',
            value: { description },
          };
          add('plant-fact', fact, id);
        }
        await new Promise((resolve) => (transaction.oncomplete = resolve));
      }
      database.close();
    }
  });
}

/** The panel's distance to the edges of the viewport and its height. */
function panelBox(page: Page) {
  return page.getByRole('listbox', { name: 'Crop' }).evaluate((panel) => {
    const { top, bottom, height } = panel.getBoundingClientRect();
    return { top, below: window.innerHeight - bottom, height };
  });
}

async function expectPanelInside(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const { top, below } = await panelBox(page);
      return top >= 0 && below >= 0;
    })
    .toBe(true);
}

test('the crop list stays inside a small phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await installCatalog(page);
  await addSquashes(page);
  await page.goto('/walk');
  await createGarden(page, page.getByRole('button', { name: 'Create a garden' }).first(), 'Home');
  await addSpace(page, 'Bed');
  await page.getByRole('button', { name: 'Add a planting' }).click();
  const add = page.getByRole('dialog', { name: 'Add a planting' });
  await expect(add).toBeFocused();

  // Opening uses more than Material's 256 px.
  await add.getByLabel('Crop').fill('squash');
  await expect(page.getByRole('option', { name: /^Squash 1 A winter squash/ })).toBeVisible();
  await expectPanelInside(page);
  expect((await panelBox(page)).height).toBeGreaterThan(300);

  // The on-screen keyboard shrinks the viewport.
  await page.setViewportSize({ width: 320, height: 400 });
  await expectPanelInside(page);
  const form = add.locator('mat-dialog-content');
  await expect.poll(() => form.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  // Scrolling the form moves the field down; the panel follows and stays inside.
  const before = await panelBox(page);
  await form.evaluate((element) => (element.scrollTop = 0));
  await expect.poll(async () => (await panelBox(page)).top).toBeGreaterThan(before.top + 20);
  await expectPanelInside(page);
  expect(await form.evaluate((element) => element.scrollTop)).toBe(0);
});
