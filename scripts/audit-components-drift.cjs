#!/usr/bin/env node
// Graphify-style drift audit for the apps/web/src/components/** duplicate tree.
//
// For every file under components/DOMAIN/NAME.tsx, look for a same-named
// counterpart under modules/DOMAIN/components/NAME.tsx (and the flat
// components/NAME.tsx -> modules/STAR/components/NAME.tsx case). Report:
//   - IDENTICAL  : byte-for-byte equal (safe to delete the components/ copy)
//   - DRIFTED    : same name, different content (needs a manual diff)
//   - NO_PEER    : no module-side counterpart (must be kept or relocated)
//
// Read-only. Prints a summary + the per-file verdict.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', 'apps', 'web', 'src');
const COMPONENTS = path.join(ROOT, 'components');
const MODULES = path.join(ROOT, 'modules');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx?|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function hash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// Build an index of every module-side component file by basename.
const moduleFiles = walk(MODULES);
const moduleByBase = new Map();
for (const f of moduleFiles) {
  const base = path.basename(f);
  if (!moduleByBase.has(base)) moduleByBase.set(base, []);
  moduleByBase.get(base).push(f);
}

const componentFiles = walk(COMPONENTS);
const identical = [];
const drifted = [];
const noPeer = [];

for (const f of componentFiles) {
  const base = path.basename(f);
  const peers = moduleByBase.get(base) || [];
  if (peers.length === 0) {
    noPeer.push(f);
    continue;
  }
  const h = hash(f);
  const match = peers.find((p) => hash(p) === h);
  if (match) identical.push({ file: f, peer: match });
  else drifted.push({ file: f, peers });
}

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

console.log('=== components/** drift audit vs modules/*/components/** ===');
console.log(`Component files: ${componentFiles.length}`);
console.log(`  IDENTICAL (safe to delete components/ copy): ${identical.length}`);
console.log(`  DRIFTED   (same name, different content):    ${drifted.length}`);
console.log(`  NO_PEER   (no module-side counterpart):      ${noPeer.length}`);

console.log('\n--- IDENTICAL ---');
for (const { file, peer } of identical) console.log(`  ${rel(file)}  ==  ${rel(peer)}`);

console.log('\n--- DRIFTED ---');
for (const { file, peers } of drifted) {
  console.log(`  ${rel(file)}`);
  for (const p of peers) console.log(`      vs ${rel(p)}`);
}

console.log('\n--- NO_PEER ---');
for (const f of noPeer) console.log(`  ${rel(f)}`);
