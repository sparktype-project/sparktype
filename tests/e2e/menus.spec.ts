import { expect, isExpectedConsoleError, test, createFirstPage, createUnprotectedSite, gotoDashboard, uniqueName } from './support';

test('the Menus screen opens without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });

  await gotoDashboard(page);
  const siteId = await createUnprotectedSite(page, uniqueName('Menus'));
  await createFirstPage(page, uniqueName('Welcome'));

  await page.goto(`/#/sites/${siteId}/menus`);
  await page.waitForTimeout(3000);
  await expect(page.getByRole('heading', { name: 'Menus' })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(errors.filter((e) => !isExpectedConsoleError(e))).toEqual([]);
});
