import { type Page } from '@playwright/test';
import { expect, test, createUnprotectedSite, gotoDashboard, uniqueName } from './support';

async function newPage(page: Page, title: string, trigger: 'Create your first page' | 'New page') {
  await page.getByRole('button', { name: trigger }).click();
  await page.getByLabel('Page title').fill(title);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/edit\/content\/.+$/);
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(title);
}

async function openSettings(page: Page) {
  const toggle = page.getByRole('button', { name: 'Page settings', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.getByRole('heading', { name: 'Page settings' })).toBeVisible();
}

async function redirectFrom(page: Page) {
  await openSettings(page);
  const trigger = page.getByRole('button', { name: 'Search and sharing' });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  return page.getByLabel('Redirect from');
}

test('moving and renaming a page keep its old addresses working', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await gotoDashboard(page);
  await createUnprotectedSite(page, uniqueName('Keep'));

  await newPage(page, 'Welcome', 'Create your first page');
  await page.getByRole('link', { name: 'Back to pages' }).click();
  await newPage(page, 'About us', 'New page');
  await page.getByRole('link', { name: 'Back to pages' }).click();
  await newPage(page, 'Careers', 'New page');

  // Move it under About us: the box is ticked, so /careers is kept.
  await openSettings(page);
  await page.getByRole('combobox', { name: 'Parent page' }).click();
  await page.getByRole('option', { name: 'About us' }).click();
  await expect(page.getByRole('checkbox', { name: 'Keep the old address working' })).toBeChecked();
  await page.getByRole('button', { name: 'Move Careers' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/edit\/content\/about-us\/careers$/);
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Careers');
  await expect(await redirectFrom(page)).toHaveValue('/careers');

  // Rename its last segment: both old addresses are kept.
  const address = page.getByRole('textbox', { name: 'Address' });
  await address.fill('jobs');
  await address.press('Enter');
  await page.getByRole('button', { name: 'Change address' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/edit\/content\/about-us\/jobs$/);
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Careers');
  await expect(await redirectFrom(page)).toHaveValue('/careers\n/about-us/careers');

  expect(errors).toEqual([]);
});
