import { chromium } from '@playwright/test';
import fs from 'node:fs';
const out = '.superpowers/spike/out';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console.error:', m.text().slice(0, 200)); });
await page.goto('http://localhost:5199/#/');
await page.waitForTimeout(2500);
await page.addScriptTag({ path: 'node_modules/html2canvas-pro/dist/html2canvas-pro.min.js' });
const md = `---\ntitle: Home\nslug: home\nlayout: page\npublished: true\n---\n# A site for testing captures\n\nThis is the first paragraph with **bold** text and a [link](https://example.com).\n\n## A second heading\n\n- One item\n- Two items\n- Three items\n\n> A short quote to see blockquote styling.\n\nMore text after the quote so the page has some body.\n`;
for (const theme of ['sparksite', 'sparkdocs']) {
  const siteId = await page.evaluate(async ({ theme, md }) => {
    const { createLocalSite } = await import('/src/features/sites/createLocalSite.ts');
    const { useAppStore } = await import('/src/core/state/useAppStore.ts');
    const { getMergedThemeDataForForm } = await import('/src/core/services/config/theme.service.ts');
    const { siteId } = await createLocalSite({ title: 'Spike ' + theme });
    await useAppStore.getState().addOrUpdateContentFile(siteId, 'content/home.md', md);
    const s = useAppStore.getState().getSiteById(siteId);
    const { initialConfig } = await getMergedThemeDataForForm(theme, {});
    await useAppStore.getState().updateManifest(siteId, { ...s.manifest, theme: { ...s.manifest.theme, name: theme, config: initialConfig } });
    return siteId;
  }, { theme, md });
  console.log(theme, siteId);
  // preview screenshot
  await page.goto(`http://localhost:5199/#/sites/${siteId}/view`);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}/${theme}-preview.png` });
  // capture
  const t0 = Date.now();
  const dataUrl = await page.evaluate(async (siteId) => {
    const { useAppStore } = await import('/src/core/state/useAppStore.ts');
    const { resolvePageContent } = await import('/src/core/services/pageResolver.service.ts');
    const { render } = await import('/src/core/services/renderer/render.service.ts');
    const site = useAppStore.getState().getSiteById(siteId);
    const resolution = await resolvePageContent(site, []);
    const html = await render(site, resolution, { siteRootPath: '/', isExport: false, forIframe: true });
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-same-origin');
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:900px;border:0';
    document.body.appendChild(iframe);
    await new Promise((res) => { iframe.onload = res; iframe.srcdoc = html; });
    const doc = iframe.contentDocument;
    const st = doc.createElement('style'); st.textContent = '*{text-rendering:geometricPrecision !important;font-kerning:none !important;font-variant-ligatures:none !important;font-feature-settings:normal !important}'; doc.head.appendChild(st);
    await doc.fonts.ready;
    await Promise.all([...doc.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
    const canvas = await window.html2canvas(doc.documentElement, { width: 1200, height: 900, windowWidth: 1200, windowHeight: 900, useCORS: true });
    iframe.remove();
    return canvas.toDataURL('image/png');
  }, siteId).catch((e) => 'ERR ' + e.message);
  console.log(theme, 'capture ms', Date.now() - t0, dataUrl.slice(0, 40));
  if (dataUrl.startsWith('data:')) fs.writeFileSync(`${out}/${theme}-capture.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));
}
await browser.close();
