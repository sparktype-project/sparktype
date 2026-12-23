import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { type Page } from '@playwright/test';
import { backToSites, clickSwitch, expect, openPageSettings, saveFromHeader, test, chooseZipPublishing, createFirstPage, createUnprotectedSite, gotoDashboard, uniqueName } from './support';

async function publishZip(page: Page, siteId: string, firstPublish: boolean): Promise<JSZip> {
  // Publishing the site is offered from the Pages screen; the page editor only has page actions.
  await page.goto(`/#/sites/${siteId}/pages`);
  await page.getByRole('button', { name: 'Publish site' }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish site' });
  if (firstPublish) await chooseZipPublishing(dialog);
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^Publish( anyway)?$/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error('Publish download has no filesystem path');
  await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  return JSZip.loadAsync(await readFile(path));
}

test('a scheduled page is held back from the ZIP until its schedule is cleared', async ({ page }) => {
  await gotoDashboard(page);
  const siteId = await createUnprotectedSite(page, uniqueName('Schedule'));
  await createFirstPage(page, 'Welcome home');

  await page.getByRole('link', { name: 'Back to pages' }).click();
  await page.getByRole('button', { name: 'New page' }).click();
  await page.getByLabel('Page title').fill('Coming soon');
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Coming soon');

  // New pages start as drafts. Publishing one is a short flow, where it can be scheduled for later.
  await openPageSettings(page);
  await clickSwitch(page.getByRole('switch', { name: 'Published' }));
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await page.getByRole('button', { name: 'Right now' }).click();
  await page.getByRole('radio', { name: 'Schedule for later' }).check();
  await page.getByLabel('Publish at').fill('2099-01-01T09:00');
  await page.getByRole('button', { name: 'Publish page' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/pages$/);

  await page.goto(`/#/sites/${siteId}/edit/content/coming-soon`);
  await openPageSettings(page);
  await expect(page.getByText('Goes live the next time you publish after this time.')).toBeVisible();
  const schedule = page.getByLabel('Schedule', { exact: true });
  await expect(schedule).toHaveValue('2099-01-01T09:00');

  const held = await publishZip(page, siteId, true);
  expect(held.files['index.html']).toBeDefined();
  expect(held.files['coming-soon/index.html']).toBeUndefined();
  expect(held.files['_site/content/coming-soon.md']).toBeUndefined();
  expect(await held.files['sitemap.xml']?.async('string') ?? '').not.toContain('coming-soon');

  await page.goto(`/#/sites/${siteId}/edit/content/coming-soon`);
  await openPageSettings(page);
  await expect(schedule).toHaveValue('2099-01-01T09:00');
  await page.getByRole('button', { name: 'Clear schedule' }).click();
  await expect(schedule).toHaveValue('');
  await saveFromHeader(page);

  const released = await publishZip(page, siteId, false);
  expect(released.files['coming-soon/index.html']).toBeDefined();
  expect(released.files['_site/content/coming-soon.md']).toBeDefined();
});

test('a backup export updates the Last backed up line', async ({ page }) => {
  const siteTitle = uniqueName('Backup');
  await gotoDashboard(page);
  const siteId = await createUnprotectedSite(page, siteTitle);
  await createFirstPage(page, 'Welcome home');

  // The line lives in the site's settings, under Browser storage.
  const lastBackedUp = page.getByTestId('last-backed-up');
  await page.goto(`/#/sites/${siteId}/settings`);
  await expect(lastBackedUp).toHaveText('Never backed up');

  await page.getByRole('link', { name: 'Back to site', exact: true }).click();
  await backToSites(page);
  await page.getByRole('button', { name: `Actions for ${siteTitle}` }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Back up site' }).click();
  await downloadPromise;


  await page.goto(`/#/sites/${siteId}/settings`);
  await expect(lastBackedUp).toHaveText('Last backed up today');
  await page.reload();
  await expect(lastBackedUp).toHaveText('Last backed up today');
});
