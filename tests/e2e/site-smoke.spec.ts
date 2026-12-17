import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

import { expect, test, backToSites, chooseZipPublishing, openPageSettings, saveFromHeader, createFirstPage, createUnprotectedSite, gotoDashboard, selectAllShortcut, uniqueName } from './support';

test('creates a site, persists it, and exports a backup from the dashboard', async ({ page }) => {
  const siteTitle = uniqueName('Reliability Smoke');

  await gotoDashboard(page);
  await createUnprotectedSite(page, siteTitle);

  await backToSites(page);
  await expect(page.getByRole('button', { name: siteTitle, exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: siteTitle, exact: true })).toBeVisible();

  await page.getByRole('button', { name: `Actions for ${siteTitle}` }).click();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Back up site' }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.zip$/);
});

test('creates the first page and renders it in the viewer', async ({ page }) => {
  const siteTitle = uniqueName('Viewer Smoke');
  const pageTitle = uniqueName('Welcome');

  await gotoDashboard(page);
  await createUnprotectedSite(page, siteTitle);
  await createFirstPage(page, pageTitle);

  await page.getByRole('link', { name: 'Preview' }).click();
  await expect(page).toHaveURL(/#\/sites\/.+\/view$/);
  await expect(page.locator('input.browser-address-bar')).toHaveValue('/');

  const frame = page.frameLocator('iframe[title]');
  await expect(frame.getByText('Start writing your content here.')).toBeVisible();
});

test('opens the TipTap slash menu and inserts a heading block', async ({ page }) => {
  const siteTitle = uniqueName('Editor Smoke');
  const pageTitle = uniqueName('Slash Test');

  await gotoDashboard(page);
  await createUnprotectedSite(page, siteTitle);
  await createFirstPage(page, pageTitle);

  const editor = page.locator('.ProseMirror[contenteditable="true"]').first();
  await expect(editor).toContainText('Start writing your content here.');
  await editor.click();
  await page.keyboard.press(selectAllShortcut);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('/hea');

  await expect(page.getByText('Heading 1')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Slash Heading');

  await expect(page.locator('.ProseMirror h1')).toContainText('Slash Heading');
});

test('creates a collection item with its own address, restores a backup, and previews cleanly', async ({ page }) => {
  const siteTitle = uniqueName('Workflow');
  const itemTitle = uniqueName('Post');

  await gotoDashboard(page);
  const siteId = await createUnprotectedSite(page, siteTitle);

  // Create a collection from the Collections screen
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Collections' }).click();
  await page.getByRole('button', { name: /New collection|Make your first collection/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Create New Collection' })).toBeVisible();
  await page.getByLabel('Collection Name').fill('Blog');
  await page.locator('#item-layout-select').click();
  await page.getByRole('option').first().click();
  await page.getByRole('button', { name: 'Create Collection', exact: true }).click();

  // Open the collection and add an item
  await page.getByRole('link', { name: 'Blog' }).first().click();
  await expect(page).toHaveURL(new RegExp(`#/sites/${siteId}/collections/.+`));
  await page.getByRole('link', { name: 'New item' }).click();
  await expect(page).toHaveURL(new RegExp(`#/sites/${siteId}/edit/content/.+`));

  // A new item picks its address before the first save; once saved it keeps it (only a standalone
  // page can change its address afterwards). Set the title, the address and the body, then save.
  const titleBox = page.getByLabel('Title', { exact: true });
  await titleBox.fill(itemTitle);
  await openPageSettings(page);
  const slugInput = page.getByLabel('Page slug');
  await slugInput.fill('renamed-post');
  await expect(slugInput).toHaveValue('renamed-post');
  const editor = page.locator('.ProseMirror[contenteditable="true"]').first();
  await editor.click();
  await page.keyboard.press(selectAllShortcut);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Workflow body text.');
  await expect(editor).toContainText('Workflow body text.');
  // Click the title field (not focus()) so the typed body text stays in the
  // editor; focus() selects nothing but the subsequent click can still move
  // the caret — clicking the title input blurs the editor cleanly.
  await page.getByRole('textbox', { name: 'Title', exact: true }).click();
  // First creation writes through the store, then navigates away from the /_new URL with
  // replace:true to the saved item under its collection.
  await saveFromHeader(page);
  await expect(page).toHaveURL(/#\/sites\/.+\/edit\/content\/blog\/renamed-post$/, { timeout: 15000 });
  // The first save must not drop the body the user typed.
  await expect(editor).toContainText('Workflow body text.');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(itemTitle);
  await expect(page.locator('.ProseMirror[contenteditable="true"]').first()).toContainText('Workflow body text.');

  // Back up the site, delete it, restore it from the ZIP, and confirm the content
  await page.goto('/#/');
  await expect(page.getByRole('button', { name: siteTitle, exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Actions for ${siteTitle}` }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Back up site' }).click();
  const download = await downloadPromise;
  const backupPath = await download.path();
  if (!backupPath) throw new Error('Backup download has no filesystem path');

  await page.getByRole('button', { name: `Actions for ${siteTitle}` }).click();
  await page.getByRole('menuitem', { name: 'Delete site' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete site' }).click();
  await expect(page.getByRole('button', { name: siteTitle, exact: true })).toBeHidden({ timeout: 15000 });

  // The empty state offers Import too; the header one comes first.
  await page.getByRole('button', { name: 'Import' }).first().click();
  await page.getByRole('menuitem', { name: 'Upload ZIP file' }).click();
  await page.setInputFiles('input[type="file"]', backupPath);
  await expect(page.getByRole('button', { name: siteTitle, exact: true })).toBeVisible({ timeout: 15000 });
  // Preview the restored collection item in the viewer. A fresh site has no
  // homepage yet, so the viewer root shows the empty state; the item lives at
  // its slug path.
  await page.getByRole('button', { name: siteTitle, exact: true }).click();
  await page.getByRole('link', { name: 'Preview' }).click();
  await page.locator('input.browser-address-bar').fill('/blog/renamed-post');
  await page.keyboard.press('Enter');
  const frame = page.frameLocator('iframe[title]');
  await expect(frame.getByText('Workflow body text.')).toBeVisible({ timeout: 15000 });
});


// 1x1 PNG; small enough to keep the test fast but a real image the pipeline must process.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('uploads an image, keeps it after reload, and exports a site bundle containing it', async ({ page }) => {
  const siteTitle = uniqueName('Export');
  const pageTitle = uniqueName('Image Page');

  await gotoDashboard(page);
  await createUnprotectedSite(page, siteTitle);
  await createFirstPage(page, pageTitle);

  const editor = page.locator('.ProseMirror[contenteditable="true"]').first();
  await editor.click();
  await page.setInputFiles('input[type="file"][accept="image/*"]', {
    name: 'tiny.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await expect(page.locator('.ProseMirror img')).toHaveCount(1, { timeout: 15000 });

  // Click the title field to blur the editor cleanly, then wait for the autosave. Reloading
  // before the header says Saved would race the write.
  await page.getByRole('textbox', { name: 'Title', exact: true }).click();
  await saveFromHeader(page);

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(pageTitle);
  await expect(page.locator('.ProseMirror img')).toHaveCount(1, { timeout: 15000 });

  // With no publishing provider configured, Publish downloads a ZIP bundle once the checks pass.
  // Publishing the site is offered from the Pages screen.
  await page.getByRole('link', { name: 'Back to pages' }).click();
  await page.getByRole('button', { name: 'Publish site' }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish site' });
  await chooseZipPublishing(dialog);
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^Publish( anyway)?$/ }).click();
  const download = await downloadPromise;
  const bundlePath = await download.path();
  if (!bundlePath) throw new Error('Export download has no filesystem path');

  const zip = await JSZip.loadAsync(await readFile(bundlePath));
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
  expect(names.some((name) => /\.html$/.test(name))).toBe(true);
  expect(names.some((name) => /\.(png|webp|jpe?g|avif)$/i.test(name))).toBe(true);

  const pageHtmlName = names.find((name) => /\.html$/.test(name) && !name.endsWith('404.html'));
  const pageHtml = pageHtmlName ? await zip.files[pageHtmlName].async('string') : '';
  expect(pageHtml).toContain(pageTitle);
});
