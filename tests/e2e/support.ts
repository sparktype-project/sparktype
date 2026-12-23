import { expect, test as base, type Locator, type Page } from '@playwright/test';

/**
 * The specs run against a stub of the Sparktype service, never the production API: the editor asks
 * it who is signed in and whether sign-up is open, and a real answer would make the specs depend
 * on the network. A guest gets the same answers the app falls back to when the service is down.
 */
export const test = base.extend({
  // The callback Playwright names `use` is called `provide` here, so the React hooks lint rule
  // does not mistake it for a hook.
  page: async ({ page }, provide) => {
    await page.route('https://api.sparktype.org/**', (route) => {
      const url = new URL(route.request().url());
      // Credentialed requests (the session cookie) may not be answered with a wildcard origin.
      const cors = {
        'access-control-allow-origin': route.request().headers()['origin'] ?? '*',
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (url.pathname === '/v1/public-config') {
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"signUp":"invite"}' });
      }
      return route.fulfill({ status: 401, headers: cors, contentType: 'application/json', body: '{}' });
    });
    await provide(page);
  },
});
export { expect };

export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Console noise that is expected and harmless. A missing optional resource is logged as "Failed
 * to load resource". The thumbnail renderer draws a site's home page in a hidden iframe that is
 * deliberately sandboxed without `allow-scripts`, so the browser logs the page's own scripts as
 * blocked: that is the sandbox doing its job.
 */
export function isExpectedConsoleError(text: string): boolean {
  return /Failed to load resource/.test(text) || /Blocked script execution .* sandboxed/.test(text);
}

/**
 * Clicks a Radix switch through the DOM. The e2e build has no stylesheet, so a switch (sized by
 * Tailwind classes) is 0x0 and Playwright cannot click it.
 */
export async function clickSwitch(toggle: Locator): Promise<void> {
  await toggle.evaluate((node) => {
    if (!(node instanceof HTMLElement)) throw new Error('Switch not found');
    node.click();
  });
}

export const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';

export async function gotoDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'All sites' })).toBeVisible();
}

/** From inside a site, back to the all-sites page (the Sites link, in the sidebar on wide screens). */
export async function backToSites(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Sites', exact: true }).click();
  await expect(page).toHaveURL(/#\/?$/);
  await expect(page.getByRole('heading', { name: 'All sites' })).toBeVisible();
}

export async function createUnprotectedSite(page: Page, siteTitle: string): Promise<string> {
  // The empty state and the header both offer "Create site"; either opens the same dialog.
  await page.getByRole('button', { name: 'Create site' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Create a site' })).toBeVisible();

  // Step 1: keep the site on this device (the default), step 2: name it.
  await dialog.getByRole('radio', { name: /On this device/ }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('heading', { name: 'Name your site' })).toBeVisible();
  await dialog.getByLabel('Site name').fill(siteTitle);
  await dialog.getByRole('button', { name: 'Create site' }).click();

  await expect(page).toHaveURL(/#\/sites\/[^/]+\/(pages|edit)/);
  const match = page.url().match(/#\/sites\/([^/]+)\//);
  if (!match) {
    throw new Error(`Could not extract site id from URL: ${page.url()}`);
  }

  return match[1];
}

export async function createFirstPage(page: Page, pageTitle: string): Promise<void> {
  await page.getByRole('button', { name: 'Create your first page' }).click();
  await expect(page.getByRole('heading', { name: 'Create a new page' })).toBeVisible();

  await page.getByLabel('Page title').fill(pageTitle);
  await page.getByRole('button', { name: 'Create page' }).click();

  await expect(page).toHaveURL(/#\/sites\/.+\/edit\/content\/.+$/);
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(pageTitle);
}

/** First-run publishing setup: a site with no provider asks where to publish; pick ZIP. */
export async function chooseZipPublishing(dialog: Locator): Promise<void> {
  await expect(dialog.getByText('Where do you want to publish?')).toBeVisible();
  await dialog.getByRole('radio', { name: /Export as ZIP/ }).check();
  await dialog.getByRole('button', { name: 'Continue' }).click();
}

/**
 * Edits autosave on a local site: the header reads Saving, then Saved. When an edit is still
 * pending it offers Save, which is pressed here to settle sooner.
 */
export async function saveFromHeader(page: Page): Promise<void> {
  const saveNow = page.getByRole('button', { name: 'Save', exact: true });
  const saved = page.getByText('Saved', { exact: true });
  await expect(saveNow.or(saved)).toBeVisible();
  if (await saveNow.isVisible()) await saveNow.click();
  await expect(saved).toBeVisible({ timeout: 15000 });
}

/** Page settings (schedule, description, redirects, the Published switch) is a collapsed panel. */
export async function openPageSettings(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Page settings', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.getByRole('heading', { name: 'Page settings' })).toBeVisible();
}
