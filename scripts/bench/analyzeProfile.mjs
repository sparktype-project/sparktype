#!/usr/bin/env node
// Summarises a V8 .cpuprofile: where the time went, by function, by source file and by package.
//   npm run bench:profile -- bench/results/profile-m350-warm.cpuprofile
import { readFile } from 'node:fs/promises';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run bench:profile -- <file.cpuprofile>');
  process.exit(1);
}

const profile = JSON.parse(await readFile(file, 'utf8'));
const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);

// Weight each sample by the time until the next one.
const self = new Map();
const total = profile.endTime - profile.startTime;
profile.samples.forEach((id, i) => {
  const dt = profile.timeDeltas[i + 1] ?? profile.timeDeltas[i] ?? 0;
  self.set(id, (self.get(id) ?? 0) + dt);
});

const clean = (url) => url.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '');
const where = (cf) => {
  const url = clean(cf.url || '');
  if (!url) return '(native)';
  const dep = url.match(/node_modules\/(?:\.vite\/deps\/)?((?:@[^/]+\/)?[^/.]+)/);
  if (dep) return `pkg:${dep[1]}`;
  return url;
};
const label = (cf) => `${cf.functionName || '(anonymous)'}  ${where(cf)}:${(cf.lineNumber ?? 0) + 1}`;

const bySelfFn = new Map();
const bySelfWhere = new Map();
const inclusiveFn = new Map();
const inclusiveWhere = new Map();
const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);

for (const [id, t] of self) {
  const cf = nodes.get(id).callFrame;
  add(bySelfFn, label(cf), t);
  add(bySelfWhere, where(cf), t);
  // Inclusive: credit each distinct function / file once per sample stack.
  const seenFn = new Set();
  const seenWhere = new Set();
  for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
    const c = nodes.get(cur).callFrame;
    const f = label(c);
    const w = where(c);
    if (!seenFn.has(f)) {
      seenFn.add(f);
      add(inclusiveFn, f, t);
    }
    if (!seenWhere.has(w)) {
      seenWhere.add(w);
      add(inclusiveWhere, w, t);
    }
  }
}

const ms = (us) => `${(us / 1000).toFixed(0).padStart(8)} ms ${((us / total) * 100).toFixed(1).padStart(5)}%`;
const top = (title, map, n = 15) => {
  console.log(`\n${title}`);
  [...map].sort((a, b) => b[1] - a[1]).slice(0, n).forEach(([k, v]) => console.log(`${ms(v)}  ${k}`));
};

console.log(`Profile ${file}: ${(total / 1e6).toFixed(1)} s sampled, ${profile.samples.length} samples`);
const idle = [...self].filter(([id]) => ['(idle)', '(program)'].includes(nodes.get(id).callFrame.functionName)).reduce((a, [, t]) => a + t, 0);
console.log(`Idle/program (not JS work): ${ms(idle)}`);
top('Self time by source (where the JS actually spends time)', bySelfWhere);
top('Inclusive time by source (includes callees)', inclusiveWhere);
top('Top functions by self time', bySelfFn, 25);
top('Top functions by inclusive time', inclusiveFn, 25);
