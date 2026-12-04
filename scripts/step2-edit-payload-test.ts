// ============================================================================
// KGF FY 83/84 — STEP 2 regression test (run: bun scripts/step2-edit-payload-test.ts)
// Covers what task1-verify.ts does NOT:
//   A. Edit-path UID canonicalization (the login-orphan hazard fixed this step).
//   B. The EXACT payload shape the fixed InvestorFormDialog now sends, run
//      through the full edit chain (applyInvestorEdit → syncInitialTxnRows),
//      proving "Edit Investor NAV updates correctly".
//   C. The login contract that canonical storage must satisfy.
// ============================================================================

import { investorWatermark } from '../src/lib/metrics'
import { applyInvestorEdit, sharesFromInvestment, syncInitialTxnRows } from '../src/lib/txn-math'
import { normalizeKgfUid } from '../src/lib/types'
import { seedState } from '../src/lib/seeds'
import type { Investor, InvestorTxn } from '../src/lib/types'

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
function near(a: number, b: number, eps = 1e-6) {
  return Math.abs(a - b) < eps
}

console.log('\n=== A · Edit-path UID canonicalization (this step\u2019s fix) ===')
{
  // The old payload builder stored trim().toUpperCase() — these became
  // "KGF 82"-style non-canonical records that login could never match.
  check('"kgf 82"   → KGF-082', normalizeKgfUid('kgf 82') === 'KGF-082')
  check('"kgf-083"  → KGF-083', normalizeKgfUid('kgf-083') === 'KGF-083')
  check('"SN 7"     → KGF-007', normalizeKgfUid('SN 7') === 'KGF-007')
  check('"  12  "   → KGF-012', normalizeKgfUid('  12  ') === 'KGF-012')
  check('"KGF" (no digits) → null (form now blocks it)', normalizeKgfUid('KGF') === null)
  check('"" empty → null (form now blocks it)', normalizeKgfUid('') === null)
}

console.log('\n=== B · Exact fixed edit payload → full edit chain ===')
{
  const inv: Investor = { ...seedState.investors[0] } // 14614.09 @ 9.98
  const adminTyped = 'kgf 1' // sloppy admin input

  // ── EXACTLY what the fixed form now does (investor-form.tsx edit branch) ──
  const uidNorm = normalizeKgfUid(adminTyped)
  check('admin typed "kgf 1" → canonical KGF-001', uidNorm === 'KGF-001')
  const uidTaken = seedState.investors.some((i) => i.id !== inv.id && i.kgfUid === uidNorm)
  check('uniqueness check against canonical value', uidTaken === false)

  // Form payload (strict numerics only — `shares` is never sent).
  const payload = {
    name: 'RENAMED INVESTOR',
    entryDate: inv.entryDate,
    investmentAmount: Number('20000'), // from <input type="number">
    entryNav: Number('10'), // the NAV the admin wants to correct to
    kgfUid: uidNorm ?? undefined,
  }

  const edited = applyInvestorEdit(inv, payload)
  check('NAV updated to 10 (not silently stale)', edited.entryNav === 10)
  check('shares recomputed: 20000 ÷ 10 = 2000', near(edited.shares, 2000, 1e-9))
  check('strict rule holds after edit', near(edited.shares, sharesFromInvestment(edited.investmentAmount, edited.entryNav), 1e-9))
  check('UID stored canonical', edited.kgfUid === 'KGF-001')

  // Journal stays consistent after the edit.
  const txnsLive: InvestorTxn[] = seedState.txns.map((t) => ({ ...t }))
  const txnsAfter = syncInitialTxnRows(txnsLive, edited)
  const mine = txnsAfter.filter((t) => t.investorId === inv.id)
  check('journal cost invariant: Σ costDelta = 20000', near(mine.reduce((a, t) => a + t.costDelta, 0), 20000, 0.011))
  check('journal share invariant: Σ sharesDelta = 2000', near(mine.reduce((a, t) => a + t.sharesDelta, 0), 2000, 1e-6))

  // Watermark reflects the corrected total capital, never double-counted.
  check('watermark after edit = 20000', near(investorWatermark(txnsAfter, inv.id), 20000, 0.011))
}

console.log('\n=== C · Login contract (why canonical storage matters) ===')
{
  // loginInvestor resolves: normalizeKgfUid(rawInput) === investor.kgfUid.
  // A record stored as "KGF 82" could NEVER equal normalizeKgfUid(anything),
  // orphaning the investor. Canonical storage closes that trap.
  const storedOldWay = 'KGF 82' // what the OLD edit path could persist
  const loginAttempt = normalizeKgfUid('KGF-082') ?? ''
  check('old way: login "KGF-082" could NOT match stored "KGF 82"', storedOldWay !== loginAttempt)
  const storedNewWay = normalizeKgfUid('KGF 82') ?? ''
  check('new way: stored canonical matches login normalization', storedNewWay === loginAttempt)
}

console.log(failures === 0 ? '\nSTEP 2 — ALL CHECKS PASSED ✅' : `\nSTEP 2 — ${failures} CHECK(S) FAILED ❌`)
process.exit(failures === 0 ? 0 : 1)

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
