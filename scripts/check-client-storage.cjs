const fs = require('fs');
const path = require('path');

const targetDirs = [
  path.resolve(__dirname, '../apps/web/src')
];

// ---------------------------------------------------------------------------
// Enterprise Rule #3 forbids client storage for STATE/CACHE (use TanStack Query
// as the Single Source of Truth). A small, explicit set of uses is sanctioned by
// the master plan and must NOT be flagged:
//
//   * §1I Rule #22 — offline form-draft persistence (useFormDraftPersistence)
//   * §1O.3       — session hint / idle-timeout (0ms first paint, useIdentity)
//   * §1O.3       — GDPR cookie-consent record (legally required, GdprService)
//   * §1O.4       — consent-gated telemetry (SecurityEventLogger)
//   * kiosk       — operator name on a no-login shop-floor terminal
//
// Each entry is a path suffix; the file is exempt from the scan.
// ---------------------------------------------------------------------------
const ALLOWLIST = [
  'hooks/useFormDraftPersistence.ts',
  'modules/identity/api/useIdentity.ts',
  'security/compliance/GdprService.ts',
  'security/logging/SecurityEventLogger.ts',
  'modules/production-scheduling/screens/ProductionInputKiosk.tsx',
  // Architecture guide documents WHY localStorage is banned.
  'ReactArchitectureGuide.tsx',
];

// Test files legitimately clear/inspect storage in setup/assertions.
const TEST_FILE = /(?:^|[\\/])(?:__tests__|tests?)[\\/]|\.(?:spec|test)\.[tj]sx?$/;

// A line whose first non-space characters are a comment (`//`, `*`, `/*`) is a
// documentation mention, not a real storage call.
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;

const localStorageRegex = /\blocalStorage\b/;

function isAllowed(filePath) {
  const normalized = filePath.split(path.sep).join('/');
  return ALLOWLIST.some((suffix) => normalized.endsWith(suffix));
}

function scanFile(filePath) {
  if (isAllowed(filePath)) return [];
  if (TEST_FILE.test(filePath)) return [];

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  const violations = [];

  lines.forEach((line, index) => {
    if (COMMENT_LINE.test(line)) return; // documentation mention, not a call
    if (localStorageRegex.test(line)) {
      violations.push({ line: index + 1, content: line.trim() });
    }
  });

  return violations;
}

function walkDir(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  list.forEach((file) => {
    if (file === 'node_modules' || file === 'dist' || file === '.git') return;
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      results = results.concat(walkDir(fullPath));
    } else if ((file.endsWith('.ts') || file.endsWith('.tsx')) && !file.endsWith('.d.ts')) {
      const v = scanFile(fullPath);
      if (v.length > 0) {
        results.push({ file: fullPath, violations: v });
      }
    }
  });
  return results;
}

console.log('[check-storage] Scanning frontend code for storage violations...');
let allViolations = [];
for (const dir of targetDirs) {
  allViolations = allViolations.concat(walkDir(dir));
}

if (allViolations.length > 0) {
  console.error('\n[check-storage] FAILED: Found storage references in frontend code:');
  allViolations.forEach((item) => {
    console.error(`\nFile: ${path.relative(path.resolve(__dirname, '..'), item.file)}`);
    item.violations.forEach((v) => {
      console.error(`  Line ${v.line}: ${v.content}`);
    });
  });
  console.error('\nRule: Enterprise Rule #3 forbids client storage for state/cache. Use TanStack Query as the Single Source of Truth.');
  process.exit(1);
} else {
  console.log('[check-storage] PASSED: Zero storage violations across all frontend modules.');
}
