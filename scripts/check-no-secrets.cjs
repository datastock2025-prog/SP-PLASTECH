#!/usr/bin/env node
/**
 * Secret guard — fails if a secret-bearing file is staged/committed.
 *
 * Used by:
 *   - the git pre-commit hook (.githooks/pre-commit)
 *   - CI (.github/workflows/ci-cd.yml)
 *
 * Checks the list of files git is about to commit (or, in CI, the whole tree)
 * against a deny-list of secret file names and a content scan for obvious
 * credentials. Exit code 1 = a secret was found.
 */
const { execSync } = require('node:child_process');
const { readFileSync, existsSync } = require('node:fs');

const DENY_NAMES = [
  /^\.env$/,
  /^\.env\.(?!example$).+$/, // .env.local, .env.production, ... but NOT .env.example
  /\.pem$/,
  /\.key$/,
  /\.p12$/,
  /\.pfx$/,
  /\.jks$/,
  /\.keystore$/,
  /(^|\/)secrets?\//,
  /\.secret$/,
  /\.credentials$/,
  /^credentials\.json$/,
  /^service-account.*\.json$/,
];

// Files that are allowed to contain example/placeholder connection strings.
// These are documentation or config templates, never real credentials.
const ALLOW_CONTENT_SCAN = [
  /^docs\//,
  /^README\.md$/i,
  /\.example$/,
  /^middleware\/drizzle\.config\.ts$/,
  /^middleware\/src\/config\.ts$/,
];

// Hosts that are safe (local dev / container network) — a password to these
// is not a leaked production secret.
const LOCAL_HOST_RE =
  /^(localhost|127\.0\.0\.1|::1|db|host\.containers\.internal|host\.docker\.internal|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)$/;

// Content patterns that look like real credentials (not placeholders).
const CONTENT_PATTERNS = [
  { re: /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/, label: 'private key block' },
  {
    re: /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s:@/]+@([^\s:@/]+)/g,
    label: 'remote database URL with password',
    // Only a problem when the host is NOT a local/private address.
    // Strip any :port suffix before testing the host.
    filter: (m) => !LOCAL_HOST_RE.test(m[1].split(':')[0]),
  },
  { re: /(AKIA|ASIA)[0-9A-Z]{16}/, label: 'AWS access key id' },
  { re: /sk-[A-Za-z0-9]{20,}/, label: 'OpenAI-style secret key' },
  { re: /ghp_[A-Za-z0-9]{36}/, label: 'GitHub personal access token' },
];

function stagedFiles() {
  try {
    return execSync('git diff --cached --name-only --diff-filter=ACM', { encoding: 'utf8' })
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function allTrackedFiles() {
  try {
    return execSync('git ls-files', { encoding: 'utf8' })
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

const inCI = process.env.CI === 'true' || process.argv.includes('--all');
const files = inCI ? allTrackedFiles() : stagedFiles();

const problems = [];

for (const file of files) {
  const base = file.split('/').pop();
  if (DENY_NAMES.some((re) => re.test(file) || re.test(base))) {
    problems.push(`${file}: secret-bearing file name is not allowed in git`);
    continue;
  }
  if (!existsSync(file)) continue;
  // Only content-scan text-ish files under a size cap.
  if (!/\.(ts|tsx|js|cjs|mjs|json|ya?ml|env|txt|md|sh|ps1|sql)$/i.test(file)) continue;
  // Skip files that legitimately hold example/placeholder connection strings.
  if (ALLOW_CONTENT_SCAN.some((re) => re.test(file))) continue;
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  if (text.length > 2_000_000) continue;
  for (const { re, label, filter } of CONTENT_PATTERNS) {
    const rx = re.global ? new RegExp(re.source, re.flags) : re;
    let m;
    let hit = false;
    if (rx.global) {
      while ((m = rx.exec(text)) !== null) {
        if (!filter || filter(m)) {
          hit = true;
          break;
        }
      }
    } else {
      hit = rx.test(text);
    }
    if (hit) problems.push(`${file}: looks like it contains a ${label}`);
  }
}

if (problems.length > 0) {
  console.error('\n✖ Secret guard failed — remove these before committing:\n');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\nIf a file is a false positive, add it to the allow-list in scripts/check-no-secrets.cjs.\n');
  process.exit(1);
}

console.log(`✓ Secret guard passed (${files.length} file${files.length === 1 ? '' : 's'} checked).`);
