// DEAD-002 / DRIFT-001 audit helper (P8).
// Computes inbound-reference counts for every file under apps/web/src/components/**.
// A file with 0 inbound references (excluding its own barrel/self) is a dead-code
// candidate. This is the Graphify blast-radius pass, done deterministically.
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

// All source files in the web app (the search universe).
const allFiles = walk(SRC);
const contents = new Map();
for (const f of allFiles) contents.set(f, fs.readFileSync(f, 'utf8'));

const componentFiles = walk(COMPONENTS);

// Build the set of import specifiers that could resolve to a given file.
function specifiersFor(file) {
  const rel = path.relative(SRC, file).replace(/\\/g, '/'); // e.g. components/quality/Foo
  const noExt = rel.replace(/\.(ts|tsx)$/, '');
  const base = path.basename(noExt);
  const dir = path.dirname(noExt);
  const specs = new Set();
  specs.add(noExt);                       // components/quality/Foo
  specs.add('@/src/' + noExt);            // @/src/components/quality/Foo
  specs.add('./' + base);                 // ./Foo
  specs.add('../' + base);                // ../Foo
  specs.add('@/src/' + dir + '/' + base);
  return { specs, base, noExt };
}

const results = [];
for (const file of componentFiles) {
  const { specs, base, noExt } = specifiersFor(file);
  let count = 0;
  const referrers = [];
  for (const [other, text] of contents) {
    if (other === file) continue;
    // Only count real import/export-from/dynamic-import statements.
    const re = /(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    let hit = false;
    while ((m = re.exec(text)) !== null) {
      const spec = m[1] || m[2];
      if (!spec) continue;
      // Normalise: strip trailing /index, match against our candidate specs.
      const norm = spec.replace(/\/index$/, '');
      if (specs.has(spec) || specs.has(norm) || norm.endsWith('/' + base) || norm === base) {
        // Guard against false positives: require the basename to match.
        if (norm.split('/').pop() === base) { hit = true; break; }
      }
    }
    if (hit) { count++; referrers.push(path.relative(SRC, other).replace(/\\/g, '/')); }
  }
  results.push({ file: path.relative(SRC, file).replace(/\\/g, '/'), count, referrers });
}

results.sort((a, b) => a.count - b.count);
const dead = results.filter((r) => r.count === 0);
console.log('=== components/** inbound-reference audit ===');
console.log('Total component files:', results.length);
console.log('Zero-inbound (dead candidates):', dead.length);
console.log('');
console.log('--- ZERO INBOUND ---');
for (const r of dead) console.log('  ' + r.file);
console.log('');
console.log('--- LOW (1-2 inbound) ---');
for (const r of results.filter((x) => x.count > 0 && x.count <= 2)) {
  console.log('  ' + r.count + '  ' + r.file + '  <- ' + r.referrers.join(', '));
}
