#!/usr/bin/env node
// Precise inbound-reference audit for apps/web/src/components/**.
//
// The earlier audit-components-refs.cjs used a loose basename guard that
// produced false positives: a module-relative import like
//   import { StockLedgerListView } from './components/StockLedgerListView'
// (which resolves to modules/warehouse/components/StockLedgerListView) was
// counted as a reference to components/warehouse/StockLedgerListView because
// both specifiers end in '/StockLedgerListView'.
//
// This script counts ONLY references that can actually resolve to a file under
// apps/web/src/components/**, i.e.:
//   - '@/src/components/...'   (the tsconfig path alias)
//   - 'components/...'         (bare, if any)
//   - a RELATIVE specifier from a file that is itself under components/**
//     (intra-tree references)
//
// A file with 0 such references is a genuine dead-code candidate.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'apps', 'web', 'src');
const COMPONENTS = path.join(SRC, 'components');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const allFiles = walk(SRC);
const contents = new Map();
for (const f of allFiles) contents.set(f, fs.readFileSync(f, 'utf8'));

const componentFiles = walk(COMPONENTS);
const componentSet = new Set(componentFiles);

// Resolve a specifier to an absolute file path (best-effort, extension-aware).
function resolveSpec(fromFile, spec) {
  let base;
  if (spec.startsWith('@/src/')) base = path.join(SRC, spec.slice('@/src/'.length));
  else if (spec.startsWith('components/')) base = path.join(SRC, spec);
  else if (spec.startsWith('./') || spec.startsWith('../')) base = path.resolve(path.dirname(fromFile), spec);
  else return null; // bare package import
  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const cand = base + ext;
    if (componentSet.has(cand)) return cand;
  }
  return null;
}

const IMPORT_RE = /(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

const inbound = new Map();
for (const f of componentFiles) inbound.set(f, []);

for (const [other, text] of contents) {
  let m;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(text)) !== null) {
    const spec = m[1] || m[2];
    if (!spec) continue;
    const target = resolveSpec(other, spec);
    if (target && target !== other) inbound.get(target).push(path.relative(SRC, other).replace(/\\/g, '/'));
  }
}

const rel = (p) => path.relative(SRC, p).replace(/\\/g, '/');
const rows = componentFiles.map((f) => ({ file: rel(f), refs: inbound.get(f) }));
rows.sort((a, b) => a.refs.length - b.refs.length);

const dead = rows.filter((r) => r.refs.length === 0);
console.log('=== components/** PRECISE inbound-reference audit ===');
console.log('Total component files:', rows.length);
console.log('Zero-inbound (dead candidates):', dead.length);
console.log('');
console.log('--- ZERO INBOUND (dead) ---');
for (const r of dead) console.log('  ' + r.file);
console.log('');
console.log('--- EXTERNAL INBOUND (referenced from outside components/) ---');
for (const r of rows) {
  const ext = r.refs.filter((x) => !x.startsWith('components/'));
  if (ext.length > 0) console.log('  ' + r.file + '  <- ' + ext.join(', '));
}
