/**
 * PSC-N3 — Unit tests for the Production Scheduling Control Tower PURE functions.
 *
 * These functions carry the two highest-risk business rules in the module and
 * have NO DB dependency, so they are tested directly (no Postgres, no fixtures):
 *
 *   1. computeCapacityCeilings — the §3.2 physical machine capacity ceiling
 *      (a machine cannot produce more parts than cycle-time × cavities × runtime
 *      allow). A regression here silently lets typo-inflated quantities through.
 *   2. deriveImpactType — the §4 issue → impact mapping (blocked / delayed /
 *      reduced). A regression here mis-classifies what an issue blocks.
 *
 * Run: pnpm --filter @erp/api test:psc
 */
import assert from 'node:assert/strict';
import { computeCapacityCeilings } from './productionScheduling.hono.js';
import { deriveImpactType, LIVE_ENTRY_STATUSES } from './issuesService.js';

export async function runProductionSchedulingPureTests() {
  console.log('🧪 [PSC Pure] Capacity-ceiling + issue-impact unit tests...');
  let passed = 0;

  // ── computeCapacityCeilings ────────────────────────────────────────────────
  // Machine: 30s cycle, 4 cavities → 8 parts/min at 100% OEE.
  const machine = {
    cycleTimeSeconds: 30,
    activeCavities: 4,
    capacityBufferPct: 15,
    shiftDurationMinutes: 480,
    minElapsedMinutes: 15,
  };

  // 1. partsPerMinute = (4 * 60) / 30 = 8.
  //    intervalCeiling = floor(8 * 60 * 1.15) = floor(552) = 552.
  //    shiftCeiling    = floor(8 * 480 * 1.15) = floor(4416) = 4416.
  const c1 = computeCapacityCeilings(machine, 60, 1000);
  assert.equal(c1.missingMaster, false, 'master data present → not missing');
  assert.equal(c1.elapsedMinutes, 60, 'elapsed minutes echoed');
  assert.equal(c1.intervalCeiling, 552, 'interval ceiling = 8/min × 60min × 1.15');
  assert.equal(c1.shiftCeiling, 4416, 'shift ceiling = 8/min × 480min × 1.15');
  assert.equal(c1.woRemaining, 1000, 'wo remaining echoed');
  // effectiveCeiling = min(552, 4416, 1000) = 552 (the interval window binds).
  assert.equal(c1.effectiveCeiling, 552, 'effective = min of the three ceilings');
  assert.equal(c1.inputs.partsPerMinute, 8, 'partsPerMinute snapshot = 8');
  passed += 1;

  // 2. WO remaining is the binding ceiling when it is the smallest.
  const c2 = computeCapacityCeilings(machine, 60, 100);
  assert.equal(c2.effectiveCeiling, 100, 'wo remaining binds when smallest');
  passed += 1;

  // 3. Elapsed below minElapsed is clamped UP to minElapsed (first entry after
  //    shift start is still bounded — never a zero/negative window).
  const c3 = computeCapacityCeilings(machine, 2, null);
  assert.equal(c3.elapsedMinutes, 15, 'elapsed clamped up to minElapsedMinutes');
  // floor(8 * 15 * 1.15) = floor(138) = 138.
  assert.equal(c3.intervalCeiling, 138, 'interval ceiling uses clamped elapsed');
  // woRemaining null → dropped from candidates; min(138, 4416) = 138.
  assert.equal(c3.woRemaining, null, 'null wo remaining stays null');
  assert.equal(c3.effectiveCeiling, 138, 'effective ignores null wo remaining');
  passed += 1;

  // 4. Missing master data (no cycle time / no cavities) → A/B are null and the
  //    ceiling falls back to the WO remaining only (never a fabricated number).
  const c4 = computeCapacityCeilings({ activeCavities: 0 }, 60, 250);
  assert.equal(c4.missingMaster, true, 'no cycle/cavities → missingMaster');
  assert.equal(c4.intervalCeiling, null, 'interval ceiling null without master');
  assert.equal(c4.shiftCeiling, null, 'shift ceiling null without master');
  assert.equal(c4.effectiveCeiling, 250, 'effective falls back to wo remaining');
  assert.equal(c4.inputs.partsPerMinute, 0, 'partsPerMinute 0 without master');
  passed += 1;

  // 5. No master AND no WO remaining → nothing computable → null ceiling.
  const c5 = computeCapacityCeilings({}, null, null);
  assert.equal(c5.missingMaster, true, 'empty machine → missingMaster');
  assert.equal(c5.effectiveCeiling, null, 'no candidates → null effective ceiling');
  passed += 1;

  // 6. Negative WO remaining is treated as "not provided" (null), not a ceiling.
  const c6 = computeCapacityCeilings(machine, 60, -5);
  assert.equal(c6.woRemaining, null, 'negative wo remaining → null');
  assert.equal(c6.effectiveCeiling, 552, 'effective ignores negative wo remaining');
  passed += 1;

  // 7. Defaults apply when optional machine fields are absent (buffer 15%,
  //    shift 480, minElapsed 15) — the ceiling must still be computable.
  const c7 = computeCapacityCeilings({ cycleTimeSeconds: 60, activeCavities: 1 }, 60, null);
  // partsPerMinute = 1; interval = floor(1 * 60 * 1.15) = 69.
  assert.equal(c7.intervalCeiling, 69, 'defaults: 1/min × 60min × 1.15 = 69');
  assert.equal(c7.shiftCeiling, 552, 'defaults: 1/min × 480min × 1.15 = 552');
  passed += 1;

  // ── deriveImpactType ───────────────────────────────────────────────────────
  // FYI is informational → never blocks/delays; maps to 'reduced'.
  assert.equal(deriveImpactType('machine_down', 'fyi'), 'reduced', 'fyi → reduced');
  assert.equal(deriveImpactType('order_change', 'fyi'), 'reduced', 'fyi → reduced (any category)');
  passed += 1;

  // stops_production → 'blocked' regardless of category.
  assert.equal(deriveImpactType('machine_down', 'stops_production'), 'blocked', 'stops → blocked');
  assert.equal(deriveImpactType('power', 'stops_production'), 'blocked', 'stops → blocked (power)');
  assert.equal(deriveImpactType('material_short', 'stops_production'), 'blocked', 'stops → blocked (material)');
  passed += 1;

  // at_risk + order_change → 'reduced' (a scope change reduces, not delays).
  assert.equal(deriveImpactType('order_change', 'at_risk'), 'reduced', 'at_risk order_change → reduced');
  passed += 1;

  // at_risk + anything else → 'delayed'.
  assert.equal(deriveImpactType('machine_down', 'at_risk'), 'delayed', 'at_risk machine_down → delayed');
  assert.equal(deriveImpactType('quality', 'at_risk'), 'delayed', 'at_risk quality → delayed');
  assert.equal(deriveImpactType('manpower', 'at_risk'), 'delayed', 'at_risk manpower → delayed');
  assert.equal(deriveImpactType('other', 'at_risk'), 'delayed', 'at_risk other → delayed');
  passed += 1;

  // ── LIVE_ENTRY_STATUSES contract ───────────────────────────────────────────
  // Only live statuses are re-blocked; completed/carried are historical.
  assert.deepEqual(
    [...LIVE_ENTRY_STATUSES],
    ['draft', 'published', 'running', 'blocked'],
    'live entry statuses are exactly the four in-flight states',
  );
  passed += 1;

  console.log(`✅ [PSC Pure] ${passed} assertions passed.`);
}

runProductionSchedulingPureTests().catch((err) => {
  console.error('❌ [PSC Pure] test failed:', err);
  process.exit(1);
});
