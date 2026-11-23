#!/usr/bin/env node
// L-09: delete the 95 dead files under apps/web/src/components/**.
//
// The precise inbound-reference audit (audit-components-alias-refs.cjs) proved
// that 89 files have ZERO inbound references, and the live->dead edge check
// (audit-components-live-dead-edges.cjs) found exactly ONE live->dead edge:
//   components/Topbar.tsx -> ./common/GlobalCommandPalette
// so GlobalCommandPalette is LIVE and must be kept.
//
// Final live set (19 files) — everything else under components/** is deleted.
//
// Dry-run by default. Pass --apply to actually delete.
const fs = require('fs');
const path = require('path');

const SRC = path.resolve(__dirname, '..', 'apps', 'web', 'src');
const COMP = path.join(SRC, 'components');
const APPLY = process.argv.includes('--apply');

const LIVE = new Set([
  'components/AppUpdateBanner.tsx',
  'components/common/GlobalCommandPalette.tsx',
  'components/common/ModuleLoadingFallback.tsx',
  'components/common/MasterDataCombobox.tsx',
  'components/common/ModernDatePicker.tsx',
  'components/common/PaginationBar.tsx',
  'components/common/QuickActionModal.tsx',
  'components/ConfirmModal.tsx',
  'components/Drawer.tsx',
  'components/HomeView.tsx',
  'components/NetworkStatusBanner.tsx',
  'components/ReactArchitectureGuide.tsx',
  'components/Sidebar.tsx',
  'components/Topbar.tsx',
  'components/engineering/bomWizard/LocationAutocompleteInput.tsx',
  'components/engineering/bomWizard/ManufacturingBomWizardModal.tsx',
  'components/manufacturing/bom/BomVersionApprovalGrid.tsx',
  'components/manufacturing/bom/BomVersionRecipeDeveloperModal.tsx',
  'components/quality/WipStoreQcInspectionView.tsx',
]);

function walk(d, o = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f, o);
    else if (/\.(ts|tsx)$/.test(e.name)) o.push(f);
  }
  return o;
}

const all = walk(COMP);
const toDelete = [];
for (const f of all) {
  const r = path.relative(SRC, f).split(path.sep).join('/');
  if (!LIVE.has(r)) toDelete.push(f);
}

console.log(`Live files kept: ${LIVE.size}`);
console.log(`Files to delete: ${toDelete.length}`);
if (!APPLY) {
  for (const f of toDelete) console.log('  ' + path.relative(SRC, f).split(path.sep).join('/'));
  console.log('\n(dry run — pass --apply to delete)');
  process.exit(0);
}

let n = 0;
for (const f of toDelete) {
  fs.unlinkSync(f);
  n++;
}
console.log(`Deleted ${n} files.`);

// Prune now-empty directories under components/ (bottom-up).
function pruneEmpty(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) pruneEmpty(path.join(dir, e.name));
  }
  if (dir !== COMP && fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir);
    console.log('  rmdir ' + path.relative(SRC, dir).split(path.sep).join('/'));
  }
}
pruneEmpty(COMP);
console.log('Done.');
