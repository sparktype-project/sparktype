#!/usr/bin/env node
// Prints the latest benchmark result for each size as a table.   npm run bench:report
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const dir = path.resolve('bench', 'results');
const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json')).sort();
const latest = new Map();
for (const file of files) latest.set(file.split('-')[0], file); // sorted, so the last one wins

const fmt = (n, digits = 1) => (n == null ? '-' : Number(n).toFixed(digits));
const sec = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1));

const rows = [];
for (const [size, file] of latest) {
  const r = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
  rows.push({ size, label: 'import', time: sec(r.importMs), extra: `open site ${sec(r.openSiteMs)}s, renderer RSS ${fmt(r.importPeakRendererRssMB, 0)} MB` });
  for (const run of r.runs ?? []) {
    rows.push({
      size,
      label: run.label,
      time: sec(run.totalMs),
      extra:
        run.outcome !== 'ok'
          ? `${run.outcome.toUpperCase()}: ${run.error ?? ''}`
          : `preflight ${sec(run.preflightMs)}s | bundle ${sec(run.bundleMs)}s | zip ${sec(run.zipMs)}s | ${run.files} files, ${fmt(run.zipMB, 0)} MB | ` +
            `long tasks ${run.longTasks.count} (max ${run.longTasks.maxMs} ms, blocking ${sec(run.longTasks.blockingMs)}s) | ` +
            `heap ${fmt(run.peakJsHeapMB, 0)} MB, renderer RSS ${fmt(run.peakRendererRssMB, 0)} MB, all procs ${fmt(run.peakTotalRssMB, 0)} MB`,
    });
  }
}

if (rows.length === 0) {
  console.log('No results in bench/results. Run: npm run bench');
} else {
  console.log(['size', 'run', 'time (s)', 'detail'].join('\t'));
  for (const row of rows) console.log([row.size, row.label, row.time, row.extra].join('\t'));
}
