// DEAD-002/DRIFT-001 follow-up: the `components/manufacturing/jit/` directory was a
// duplicate of the live `modules/manufacturing/components/jit/` tree. Deleting the
// duplicate removed shared leaf modules still imported by 9 sibling files. Repoint
// those imports to the live copies (Ponytail: no duplication, minimal change).
const fs = require('fs');
const path = require('path');

const edits = [
  ['apps/web/src/components/manufacturing/bom/BomVersionApprovalGrid.tsx', [
    ["from '../jit/jitCalculations'", "from '../../modules/manufacturing/components/jit/jitCalculations'"],
  ]],
  ['apps/web/src/components/manufacturing/bom/BomVersionRecipeDeveloperModal.tsx', [
    ["from '../jit/jitCalculations'", "from '../../modules/manufacturing/components/jit/jitCalculations'"],
  ]],
  ['apps/web/src/components/manufacturing/DailyMaterialReconcileModal.tsx', [
    ["from './jit/jitCalculations'", "from '../../modules/manufacturing/components/jit/jitCalculations'"],
  ]],
  ['apps/web/src/components/manufacturing/WorkOrderDetailTraveler.tsx', [
    ["from './jit/jitCalculations'", "from '../../modules/manufacturing/components/jit/jitCalculations'"],
  ]],
  ['apps/web/src/components/manufacturing/WorkOrderManager.tsx', [
    ["from './jit/JitCommonComposer'", "from '../../modules/manufacturing/components/jit/JitCommonComposer'"],
    ["from './jit/jitCalculations'", "from '../../modules/manufacturing/components/jit/jitCalculations'"],
  ]],
  ['apps/web/src/modules/warehouse/components/stockTransfer/CreateTransferWizard.tsx', [
    ["from '@/src/components/manufacturing/jit/jitCalculations'", "from '@/src/modules/manufacturing/components/jit/jitCalculations'"],
  ]],
  ['apps/web/src/services/planning/jitScheduleDataService.ts', [
    ["from '../../components/manufacturing/jit/jitTypes'", "from '../../modules/manufacturing/components/jit/jitTypes'"],
    ["from '../../components/manufacturing/jit/jitCalculations'", "from '../../modules/manufacturing/components/jit/jitCalculations'"],
  ]],
];

let failed = false;
for (const [file, pairs] of edits) {
  const abs = path.resolve(file);
  let s = fs.readFileSync(abs, 'utf8');
  const eol = s.includes('\r\n') ? '\r\n' : '\n';
  for (const [find, repl] of pairs) {
    if (!s.includes(find)) {
      console.error('NOT FOUND in ' + file + ': ' + find);
      failed = true;
      continue;
    }
    s = s.split(find).join(repl);
  }
  fs.writeFileSync(abs, s);
  console.log('OK ' + file);
}
process.exit(failed ? 1 : 0);
