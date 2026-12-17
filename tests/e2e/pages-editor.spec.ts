import { type Page } from '@playwright/test';
import { expect, isExpectedConsoleError, test, createUnprotectedSite, gotoDashboard, uniqueName } from './support';

async function newPage(page: Page, title: string, trigger: 'Create your first page' | 'New page') {
  await page.getByRole('button', { name: trigger }).click();
  await page.getByLabel('Page title').fill(title);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/edit\/content\/.+$/);
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(title);
}

test('Pages screen, single-column editor, parent picker and the Menus eye', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });

  await gotoDashboard(page);
  const siteTitle = uniqueName('Pages');
  const siteId = await createUnprotectedSite(page, siteTitle);

  // The first page of a site is its homepage (and cannot be a parent).
  await newPage(page, 'Welcome', 'Create your first page');
  await page.getByRole('link', { name: 'Back to pages' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/pages$/);

  await newPage(page, 'About us', 'New page');

  // The editor is one column with the settings drawer closed and no site sidebar.
  await expect(page.getByRole('navigation', { name: 'Site' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Page settings' })).toBeHidden();
  await page.getByRole('button', { name: 'Page settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Page settings' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Address' })).toHaveValue('about-us');

  // Back to Pages: the table lists the page.
  await page.getByRole('link', { name: 'Back to pages' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/pages$/);
  await expect(page.getByRole('link', { name: 'About us' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Site' })).toBeVisible();

  // A second page, moved under the first from the drawer.
  await newPage(page, 'Careers', 'New page');
  await page.getByRole('button', { name: 'Page settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Parent page' }).click();
  await page.getByRole('option', { name: 'About us' }).click();
  await expect(page.getByText('Move Careers under About us?')).toBeVisible();
  await page.getByRole('button', { name: 'Move Careers' }).click();
  // The editor follows the page to its new address and stays usable.
  await expect(page).toHaveURL(/#\/sites\/.+\/edit\/content\/about-us\/careers$/);
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Careers');
  await page.getByRole('link', { name: 'Back to pages' }).click();
  await expect(page.getByRole('row', { name: /Careers/ })).toContainText('/about-us/careers');

  // Menus lists both and the eye hides one.
  await page.goto(`/#/sites/${siteId}/menus`);
  await expect(page.getByRole('heading', { name: 'Menus' })).toBeVisible();
  await page.getByRole('button', { name: 'Hide Careers from the menu' }).click();
  await expect(page.getByRole('button', { name: 'Show Careers in the menu' })).toBeVisible();

  // A deep link survives a reload.
  await page.goto(`/#/sites/${siteId}/edit/content/about-us`);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('About us');

  // `/edit` with no page lands on Pages.
  await page.goto(`/#/sites/${siteId}/edit`);
  await expect(page).toHaveURL(/#\/sites\/.+\/pages$/);

  // A brand-new site is not nagged about an overdue backup. (The slim storage notice is separate:
  // it shows whenever the browser refuses persistent storage, as headless Chromium does.)
  await expect(page.getByRole('region', { name: 'Backup reminder' })).toHaveCount(0);
  await expect(page.getByText(/could use a backup|Last backed up/)).toHaveCount(0);

  // Opening a site, from its bare address or from the dashboard, lands on Pages.
  await page.goto(`/#/sites/${siteId}`);
  await expect(page).toHaveURL(/#\/sites\/.+\/pages$/);
  await page.goto('/#/');
  await page.getByRole('button', { name: siteTitle, exact: true }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/pages$/);

  expect(errors.filter((e) => !isExpectedConsoleError(e))).toEqual([]);
});
