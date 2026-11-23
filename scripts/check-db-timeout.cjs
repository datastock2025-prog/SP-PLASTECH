// check:db-timeout — audit Should-fix #6.
// Every raw `pool.query(...)` / `client.query(...)` call site in apps/api/src must
// either run inside a `withTx` / `withDrizzleTx` block (which binds a per-transaction
// `statement_timeout` via set_config) OR explicitly set a timeout on the same
// connection. A stray query outside `withTx` only has the pool-wide default as a
// backstop, so this gate keeps that surface from silently growing.
//
// The check is line-oriented and deliberately conservative: it flags a `.query(` /
// `.connect()` call whose enclosing function is not a `withTx`/`withDrizzleTx`
// callback and whose surrounding lines do not mention `statement_timeout` /
// `timeout`. Legitimate infrastructure call sites are listed in ALLOWED below.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'apps', 'api', 'src');

// Infrastructure call sites that are intentionally outside `withTx` and are safe:
//  - database.ts        : probeDb sets statement_timeout; the health probe races a timeout.
//  - schemaMigrations.ts: schema-version probe (read-only, single row).
//  - core/events.ts     : LISTEN connection (long-lived, not a statement).
//  - middleware/rateLimit.ts: fail-open counter (best-effort, must never block a request).
const ALLOWED = new Set([
  'database.ts',
  'schemaMigrations.ts',
  'core/events.ts',
  'middleware/rateLimit.ts',
]);

// Only DB-client calls: `pool.query(`, `client.query(`, `pgPool.query(`, `c.query(`
// (a pg client inside a tx callback), and `.connect(`. Hono's `c.req.query(` /
// `req.query(` request accessors are NOT database calls and must be ignored.
const CALL = /(?<!req)\.(query|connect)\(/g;
const REQ_QUERY = /\.req\.query\(/;
const TIMEOUT_HINT = /statement_timeout|timeout|Promise\.race|setTimeout/i;
const TX_HINT = /withTx|withDrizzleTx/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

// Compute the set of line indices that are inside a withTx/withDrizzleTx callback.
// We track brace depth: when a line opens a withTx/withDrizzleTx call, every line
// until the matching closing brace is "inside tx". This is robust regardless of how
// long the callback is (a fixed lookback window misses long callbacks).
function txLineSet(lines) {
  const inside = new Set();
  let depth = 0; // brace depth relative to the tx callback body
  let inTx = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inTx && TX_HINT.test(line)) {
      inTx = true;
      depth = 0;
    }
    if (inTx) {
      inside.add(i);
      for (const ch of line) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (depth <= 0 && /\}/.test(line)) inTx = false;
    }
  }
  return inside;
}

const violations = [];
for (const f of walk(ROOT)) {
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  if (ALLOWED.has(rel)) continue;
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  const txLines = txLineSet(lines);
  for (let i = 0; i < lines.length; i++) {
    if (REQ_QUERY.test(lines[i])) continue;
    CALL.lastIndex = 0;
    if (!CALL.test(lines[i])) continue;
    if (txLines.has(i)) continue;
    const window = lines.slice(Math.max(0, i - 3), i + 4).join('\n');
    if (TIMEOUT_HINT.test(window)) continue;
    violations.push(`${rel}:${i + 1} — ${lines[i].trim()}`);
  }
}

if (violations.length) {
  console.error('check:db-timeout FAILED — raw query outside withTx without an explicit timeout:');
  for (const v of violations) console.error(`  ${v}`);
  console.error('\nWrap the call in withTx/withDrizzleTx, set statement_timeout, or add the file to ALLOWED in scripts/check-db-timeout.cjs.');
  process.exit(1);
}
console.log('check:db-timeout ok — every raw query is inside withTx or sets a timeout.');
