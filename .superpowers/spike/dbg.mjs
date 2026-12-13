import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome' });
const p = await (await b.newContext()).newPage();
p.on('console', (m) => { const t = m.text(); if (!/CORS|ERR_FAILED/.test(t)) console.log('c:', t.slice(0, 160)); });
await p.goto('http://localhost:5199/#/'); await p.waitForTimeout(2500);
const r = await p.evaluate(async () => {
  const { createLocalSite } = await import('/src/features/sites/createLocalSite.ts');
  const { useAppStore } = await import('/src/core/state/useAppStore.ts');
  const { siteId } = await createLocalSite({ title: 'Dbg' });
  const ok = await useAppStore.getState().addOrUpdateContentFile(siteId, 'content/home.md', '---\ntitle: Home\nslug: home\nlayout: page\npublished: true\n---\n\n# Hi\n');
  const s = useAppStore.getState().getSiteById(siteId);
  return { ok, files: s.contentFiles.map(f => f.path), structure: s.manifest.structure };
});
console.log(JSON.stringify(r));
await b.close();
