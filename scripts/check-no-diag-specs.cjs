// check:no-diag-specs — audit Nice-to-have #13.
// Diagnostic / verification Playwright specs (files named `_diag*.spec.ts` or
// `_verify*.spec.ts`) are throwaway debugging artifacts. They must never be
// committed: they are slow, flaky, and pollute the CI signal. This gate fails the
// build if any such file exists anywhere in the repo.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.turbo',
  '.tmp',
  'test-results',
  'playwright-report',
  'coverage',
]);

// A committed diagnostic spec: basename starts with `_diag` or `_verify` and ends
// with `.spec.ts` / `.spec.tsx` / `.spec.js`.
const DIAG_SPEC = /^_(diag|verify)[^/]*\.spec\.(ts|tsx|js|mjs|cjs)$/i;

const offenders = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (DIAG_SPEC.test(entry.name)) {
      offenders.push(path.relative(ROOT, full).replace(/\\/g, '/'));
    }
  }
}

walk(ROOT);

if (offenders.length) {
  console.error('check:no-diag-specs FAILED — committed diagnostic/verification specs:');
  for (const f of offenders) console.error(`  ${f}`);
  console.error('\nDelete these throwaway specs (they are not part of the test suite).');
  process.exit(1);
}
console.log('check:no-diag-specs ok — no committed _diag*/_verify* specs.');
