import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Browser, CDPSession, Page } from '@playwright/test';

import { chooseZipPublishing, expect, gotoDashboard, test } from '../e2e/support';

const run = promisify(execFile);

/**
 * Build benchmark: imports a generated backup, then times the real Publish > ZIP export twice
 * (cold, then warm image-derivative cache).
 *
 *   npm run bench:fixture -- --size m
 *   BENCH_SIZE=m npm run bench
 *
 * Set BENCH_KEEP_CONSOLE=1 to leave the app's console logging on. By default it is swallowed
 * (only build markers are recorded), which matches a user without DevTools open.
 */
const SIZE = (process.env.BENCH_SIZE ?? 's').toLowerCase();
const FIXTURE = path.resolve('bench', 'fixtures', `${SIZE}.zip`);
const KEEP_CONSOLE = process.env.BENCH_KEEP_CONSOLE === '1';
// BENCH_PROFILE=1 records a V8 CPU profile of the warm run (analyse it with `npm run bench:profile`).
const PROFILE = process.env.BENCH_PROFILE === '1';
// A publish that has not produced its download by then is reported as a stall rather than waited on.
// No new diagnostic mark for this long means the build is hung, not slow.
const STALL_SECONDS = Number(process.env.BENCH_STALL_SECONDS ?? 120);
const PUBLISH_TIMEOUT_MIN = Number(process.env.BENCH_PUBLISH_TIMEOUT_MIN ?? 20);

// Build phases come from User Timing marks the exporter emits (publishing/download.service.ts), which
// survive production builds. Console logs do not, so nothing here depends on them.
const MARK_PREFIX = 'sparktype:export:';

interface BenchWindow {
  __bench: {
    longTasks: { start: number; duration: number }[];
    peakHeap: number;
    importDone: boolean;
    importError: string | null;
    lastLog: string;
    logCount: number;
  };
}

interface RunResult {
  label: string;
  preflightMs: number | null;
  totalMs: number | null;
  bundleMs: number | null;
  zipMs: number | null;
  files: number | null;
  zipMB: number | null;
  longTasks: { count: number; maxMs: number; blockingMs: number } | null;
  peakJsHeapMB: number | null;
  peakRendererRssMB: number | null;
  peakTotalRssMB: number | null;
  outcome: 'ok' | 'crashed' | 'failed';
  error?: string;
}

/** Samples resident memory of the browser's processes, which JS heap numbers miss (Blobs, ArrayBuffers). */
function startRssSampler(browserCdp: CDPSession) {
  let peakRenderer = 0;
  let peakTotal = 0;
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      try {
        const { processInfo } = (await browserCdp.send('SystemInfo.getProcessInfo')) as {
          processInfo: { type: string; id: number }[];
        };
        const types = new Map(processInfo.map((p) => [p.id, p.type]));
        const { stdout } = await run('ps', ['-o', 'pid=,rss=', '-p', processInfo.map((p) => p.id).join(',')]);
        let total = 0;
        for (const line of stdout.trim().split('\n')) {
          const [pid, rss] = line.trim().split(/\s+/).map(Number);
          if (!Number.isFinite(rss)) continue;
          total += rss;
          if (types.get(pid) === 'renderer') peakRenderer = Math.max(peakRenderer, rss);
        }
        peakTotal = Math.max(peakTotal, total);
      } catch {
        // The browser may be mid-crash; keep the peaks seen so far.
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  })();
  return {
    reset: () => {
      peakRenderer = 0;
      peakTotal = 0;
    },
    peaks: () => ({ rendererMB: peakRenderer / 1024, totalMB: peakTotal / 1024 }),
    stop: async () => {
      stopped = true;
      await loop;
    },
  };
}

async function installInstrumentation(page: Page) {
  await page.addInitScript(
    ({ keepConsole }) => {
      const bench = { longTasks: [] as { start: number; duration: number }[], peakHeap: 0, importDone: false, importError: null as string | null, lastLog: '', logCount: 0 };
      (window as unknown as BenchWindow).__bench = bench;
      const record = (original: (...a: unknown[]) => void) =>
        (...args: unknown[]) => {
          const text = typeof args[0] === 'string' ? args[0] : '';
          bench.logCount += 1;
          bench.lastLog = text.slice(0, 200);
          if (keepConsole) original(...args);
        };
      console.log = record(console.log.bind(console));
      console.info = record(console.info.bind(console));
      console.debug = record(console.debug.bind(console));

      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) bench.longTasks.push({ start: e.startTime, duration: e.duration });
      }).observe({ type: 'longtask', buffered: true });

      // The import's success toast is short-lived, so a text assertion can miss it; watch the DOM.
      // It disconnects once the toast is seen: reading innerText forces layout, so leaving it running
      // would slow the very builds being measured.
      const importObserver = new MutationObserver(() => {
        const text = document.body?.textContent ?? '';
        const failure = text.match(/(Failed to save imported site|Import failed)[^.]*(\.[^.]*)?/);
        if (text.includes('imported successfully')) {
          bench.importDone = true;
          importObserver.disconnect();
        } else if (failure) {
          bench.importError = failure[0].slice(0, 200);
          importObserver.disconnect();
        }
      });
      importObserver.observe(document, { childList: true, subtree: true, characterData: true });

      setInterval(() => {
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        if (mem) bench.peakHeap = Math.max(bench.peakHeap, mem.usedJSHeapSize);
      }, 100);
    },
    { keepConsole: KEEP_CONSOLE },
  );
}

async function publishOnce(page: Page, label: string, firstPublish: boolean, rss: ReturnType<typeof startRssSampler>, siteId: string, profile = false): Promise<RunResult> {
  const result: RunResult = {
    label,
    preflightMs: null,
    totalMs: null,
    bundleMs: null,
    zipMs: null,
    files: null,
    zipMB: null,
    longTasks: null,
    peakJsHeapMB: null,
    peakRendererRssMB: null,
    peakTotalRssMB: null,
    outcome: 'ok',
  };
  let crashed = false;
  page.once('crash', () => {
    crashed = true;
  });

  try {
    await page.goto(`/#/sites/${siteId}/pages`);
    // Marks accumulate across runs; only those after this point belong to this run.
    const since = await page.evaluate(() => {
      const bench = (window as unknown as BenchWindow).__bench;
      bench.longTasks.length = 0;
      bench.peakHeap = 0;
      return performance.now();
    });
    rss.reset();

    await page.getByRole('button', { name: 'Publish site' }).click();
    const dialog = page.getByRole('dialog', { name: 'Publish site' });
    const dialogOpened = Date.now();
    if (firstPublish) await chooseZipPublishing(dialog);
    const publishButton = dialog.getByRole('button', { name: /^Publish( anyway)?$/ });
    await expect(publishButton).toBeVisible({ timeout: 10 * 60_000 });
    result.preflightMs = Date.now() - dialogOpened;

    const downloadPromise = page.waitForEvent('download', { timeout: PUBLISH_TIMEOUT_MIN * 60_000 });
    const profiler = profile ? await page.context().newCDPSession(page) : null;
    if (profiler) {
      await profiler.send('Profiler.enable');
      await profiler.send('Profiler.setSamplingInterval', { interval: 1000 });
      await profiler.send('Profiler.start');
    }
    const clicked = Date.now();
    // Heartbeat: a stalled publish should be diagnosable from the log rather than waited out. Besides
    // the export marks it prints the last diagnostic marks (diag:*, temporary app instrumentation) and
    // any network request still in flight, and it aborts the run once no new diag mark appears for
    // STALL_SECONDS, so a hang costs minutes instead of the full publish timeout.
    const inflight = new Map<unknown, string>();
    const onRequest = (r: { url(): string }) => inflight.set(r, r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 90));
    const onDone = (r: unknown) => inflight.delete(r);
    page.on('request', onRequest);
    page.on('requestfinished', onDone);
    page.on('requestfailed', onDone);
    let lastDiagCount = -1;
    let lastDiagChange = Date.now();
    let rejectStall: (error: Error) => void = () => undefined;
    const stallPromise = new Promise<never>((_, reject) => {
      rejectStall = reject;
    });
    const heartbeat = setInterval(() => {
      const snapshot = Promise.race([
        page.evaluate(({ prefix, from }) => {
          const bench = (window as unknown as BenchWindow).__bench;
          const marks = performance.getEntriesByType('mark').filter((m) => m.startTime >= from);
          const exportMarks = marks.filter((m) => m.name.startsWith(prefix)).map((m) => m.name.slice(prefix.length));
          const diag = marks.filter((m) => m.name.startsWith('diag:'));
          const recent = diag.slice(-6).map((m) => `${m.name.slice(5)}@${Math.round(performance.now() - m.startTime)}msAgo ${String((m as PerformanceMark).detail ?? '').slice(-70)}`);
          const dialogText = document.querySelector('[role="dialog"]')?.textContent?.replace(/\s+/g, ' ').slice(0, 60) ?? '(no dialog)';
          return { exportMarks, diagCount: diag.length, recent, logs: bench.logCount, dialogText };
        }, { prefix: MARK_PREFIX, from: since }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
      ]);
      void snapshot
        .then((info) => {
          const elapsed = Math.round((Date.now() - clicked) / 1000);
          const pending = [...inflight.values()];
          if (!info) {
            step(`${label} +${elapsed}s page did not answer within 10 s (main thread busy). in-flight=${pending.length}`);
            return;
          }
          if (info.diagCount !== lastDiagCount) {
            lastDiagCount = info.diagCount;
            lastDiagChange = Date.now();
          }
          const quietFor = Math.round((Date.now() - lastDiagChange) / 1000);
          step(`${label} +${elapsed}s export=[${info.exportMarks.join(',')}] diag=${info.diagCount} quiet=${quietFor}s in-flight=${pending.length}${pending.length ? ' ' + JSON.stringify(pending.slice(0, 5)) : ''}`);
          // Only meaningful while the app emits diag marks (temporary instrumentation); without them diagCount stays 0.
          if (info.diagCount > 0 && quietFor >= STALL_SECONDS) {
            step(`${label} STALLED: no progress for ${quietFor}s. last diag marks: ${JSON.stringify(info.recent)}`);
            rejectStall(new Error(`stalled: no diag progress for ${quietFor}s; last=${JSON.stringify(info.recent)}`));
          }
        })
        .catch(() => undefined);
    }, 20_000);
    let download;
    try {
      await publishButton.click();
      download = await Promise.race([downloadPromise, stallPromise]);
    } finally {
      clearInterval(heartbeat);
      page.off('request', onRequest);
      page.off('requestfinished', onDone);
      page.off('requestfailed', onDone);
    }
    result.totalMs = Date.now() - clicked;
    if (profiler) {
      const { profile: cpuProfile } = (await profiler.send('Profiler.stop')) as { profile: unknown };
      await mkdir(path.resolve('bench', 'results'), { recursive: true });
      await writeFile(path.resolve('bench', 'results', `profile-${SIZE}-${label}.cpuprofile`), JSON.stringify(cpuProfile));
    }

    const file = await download.path();
    if (file) {
      result.zipMB = (await stat(file)).size / 1024 / 1024;
      await download.delete();
    }

    const { bench, marks } = await page.evaluate(({ prefix, from }) => {
      const found = performance
        .getEntriesByType('mark')
        .filter((m) => m.name.startsWith(prefix) && m.startTime >= from)
        .map((m) => ({ name: m.name.slice(prefix.length), t: m.startTime, files: (m as PerformanceMark).detail?.files as number | undefined }));
      return { bench: (window as unknown as BenchWindow).__bench, marks: found };
    }, { prefix: MARK_PREFIX, from: since });
    const mark = (name: string) => marks.find((m) => m.name === name);
    const start = mark('start');
    const bundleDone = mark('bundle-done');
    const zipStart = mark('zip-start');
    const zipDone = mark('zip-done');
    if (start && bundleDone) result.bundleMs = bundleDone.t - start.t;
    if (zipStart && zipDone) result.zipMs = zipDone.t - zipStart.t;
    if (bundleDone?.files !== undefined) result.files = bundleDone.files;

    const windowStart = start?.t ?? 0;
    const tasks = bench.longTasks.filter((t) => t.start >= windowStart);
    result.longTasks = {
      count: tasks.length,
      maxMs: Math.round(Math.max(0, ...tasks.map((t) => t.duration))),
      blockingMs: Math.round(tasks.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0)),
    };
    result.peakJsHeapMB = bench.peakHeap / 1024 / 1024;
    await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
  } catch (error) {
    result.outcome = crashed || page.isClosed() ? 'crashed' : 'failed';
    result.error = error instanceof Error ? error.message.split('\n')[0] : String(error);
  }

  const peaks = rss.peaks();
  result.peakRendererRssMB = peaks.rendererMB;
  result.peakTotalRssMB = peaks.totalMB;
  if (crashed) result.outcome = 'crashed';
  return result;
}

async function openBrowserSession(browser: Browser) {
  return browser.newBrowserCDPSession();
}

const step = (message: string) => console.log(`[bench ${new Date().toISOString().slice(11, 19)}] ${message}`);

test(`build benchmark: size ${SIZE}`, async ({ page, browser }) => {
  test.skip(!existsSync(FIXTURE), `Missing ${FIXTURE}. Run: npm run bench:fixture -- --size ${SIZE}`);

  await installInstrumentation(page);
  const rss = startRssSampler(await openBrowserSession(browser));
  const report: Record<string, unknown> = { size: SIZE, fixtureMB: (await stat(FIXTURE)).size / 1024 / 1024, keepConsole: KEEP_CONSOLE, startedAt: new Date().toISOString() };

  try {
    // Import through the app, as a user restoring a backup would.
    step('importing fixture');
    await gotoDashboard(page);
    const importStart = Date.now();
    rss.reset();
    await page.locator('input[type="file"][accept=".zip"]').setInputFiles(FIXTURE);
    await page.waitForFunction(
      () => {
        const bench = (window as unknown as BenchWindow).__bench;
        return bench.importDone || bench.importError !== null;
      },
      undefined,
      { timeout: 30 * 60_000, polling: 250 },
    );
    const importError = await page.evaluate(() => (window as unknown as BenchWindow).__bench.importError);
    if (importError) {
      // Record the failure as a result instead of waiting for a success that will never come.
      report.importError = importError;
      step(`import FAILED: ${importError}`);
      return;
    }
    report.importMs = Date.now() - importStart;
    report.importPeakRendererRssMB = rss.peaks().rendererMB;

    const siteId = `bench-${SIZE}`;

    step(`imported in ${report.importMs} ms; opening site`);
    // Opening the site loads every content file into the store.
    await page.reload();
    const loadStart = Date.now();
    await page.goto(`/#/sites/${siteId}/pages`);
    await expect(page.getByRole('button', { name: 'Publish site' })).toBeVisible({ timeout: 10 * 60_000 });
    report.openSiteMs = Date.now() - loadStart;

    step(`site open in ${report.openSiteMs} ms`);
    const runs: RunResult[] = [];
    step('publish run: cold');
    runs.push(await publishOnce(page, 'cold', true, rss, siteId));
    step(`cold: ${runs[0].outcome} ${runs[0].error ?? ''} ${runs[0].totalMs} ms`);
    // BENCH_COLD_ONLY=1 skips the warm run (used to hunt the intermittent cold-build hang quickly).
    if (runs[0].outcome === 'ok' && process.env.BENCH_COLD_ONLY !== '1') {
      step('publish run: warm');
      runs.push(await publishOnce(page, 'warm', false, rss, siteId, PROFILE));
      step(`warm: ${runs[1].outcome} ${runs[1].error ?? ''} ${runs[1].totalMs} ms`);
    }
    report.runs = runs;
  } finally {
    await rss.stop();
    await mkdir(path.resolve('bench', 'results'), { recursive: true });
    const out = path.resolve('bench', 'results', `${SIZE}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await writeFile(out, JSON.stringify(report, null, 2));
    console.log(`Results written to ${out}`);
  }
});
