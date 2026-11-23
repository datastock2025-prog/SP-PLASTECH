#!/usr/bin/env node
// Safety check for the L-09 deletion: verify that NO live file under
// apps/web/src/components/** imports any of the 89 dead files.
// If this prints 0 edges, the dead set is closed and safe to delete.
const fs = require('fs');
const path = require('path');

const SRC = path.resolve(__dirname, '..', 'apps', 'web', 'src');
const COMP = path.join(SRC, 'components');

function walk(d, o = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f, o);
    else if (/\.(ts|tsx)$/.test(e.name)) o.push(f);
  }
  return o;
}

const LIVE = [
  'components/AppUpdateBanner.tsx',
  'components/common/ModuleLoadingFallback.tsx',
  'components/engineering/bomWizard/ManufacturingBomWizardModal.tsx',
  'components/HomeView.tsx',
  'components/NetworkStatusBanner.tsx',
  'components/quality/WipStoreQcInspectionView.tsx',
  'components/ReactArchitectureGuide.tsx',
  'components/common/MasterDataCombobox.tsx',
  'components/common/ModernDatePicker.tsx',
  'components/common/QuickActionModal.tsx',
  'components/ConfirmModal.tsx',
  'components/Drawer.tsx',
  'components/manufacturing/bom/BomVersionApprovalGrid.tsx',
  'components/Sidebar.tsx',
  'components/Topbar.tsx',
  'components/manufacturing/bom/BomVersionRecipeDeveloperModal.tsx',
  'components/engineering/bomWizard/LocationAutocompleteInput.tsx',
  'components/common/PaginationBar.tsx',
];

const all = walk(COMP);
const liveSet = new Set(LIVE.map((x) => path.join(SRC, x)));
const dead = new Set();
for (const f of all) {
  const r = path.relative(SRC, f).split(path.sep).join('/');
  if (!LIVE.includes(r)) dead.add(f);
}

const RE = /(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
let bad = 0;
for (const lf of liveSet) {
  const t = fs.readFileSync(lf, 'utf8');
  let m;
  RE.lastIndex = 0;
  while ((m = RE.exec(t)) !== null) {
    const s = m[1] || m[2];
    if (!s) continue;
    let base;
    if (s.startsWith('@/src/')) base = path.join(SRC, s.slice('@/src/'.length));
    else if (s.startsWith('./') || s.startsWith('../')) base = path.resolve(path.dirname(lf), s);
    else continue;
    for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
      const c = base + ext;
      if (dead.has(c)) {
        console.log('LIVE->DEAD:', path.relative(SRC, lf).split(path.sep).join('/'), '->', s);
        bad++;
        break;
      }
    }
  }
}
console.log('live files checked:', liveSet.size, '| dead files:', dead.size, '| live->dead edges:', bad);
