/* ============================================================================
   FEATURE (spec formulas) — NEPSE Return / Fund ROI / Alpha proof.

   Strict spec (all outputs are % values rounded to 2 decimal places):
     NEPSE Return (%) = (Latest Index − Opening Index) / Opening Index × 100
     Fund ROI (%)     = (Latest NAV/share − FY Opening NAV) / FY Opening NAV × 100
     Alpha (%)        = Fund ROI − NEPSE Return

   Cases below use the KGF workbook's own "IMPORTANT DATA" numbers:
     Opening NEPSE 2599.43 (Shrawan 01, 2083) · Latest 2664.06 · FY NAV 8.86
     (the workbook's ROI −2.27% = (8.66 − 8.86) / 8.86 — NAV PER SHARE basis)
   Run: bun scripts/alpha-flow-test.ts
   ========================================================================== */
import { computeFundMetrics } from '../src/lib/metrics'
import { seedState } from '../src/lib/seeds'
import type { FundState } from '../src/lib/types'

let failures = 0
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  ✓ ${label}`)
  else {
    failures += 1
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`)
  }
}
function near(a: number, b: number, eps = 0.01): boolean {
  return Math.abs(a - b) < eps
}

function withState(state: FundState, mut: (s: FundState) => void): FundState {
  const copy: FundState = {
    investors: state.investors.map((i) => ({ ...i })),
    txns: state.txns.map((t) => ({ ...t })),
    trades: state.trades,
    ledger: state.ledger,
    feeEvents: state.feeEvents.map((e) => ({ ...e })),
    systemLogs: state.systemLogs.map((l) => ({ ...l })),
    fundRequests: state.fundRequests.map((r) => ({ ...r })),
    supportTickets: state.supportTickets.map((t) => ({ ...t })),
    signUpRequests: [], // SPEC UPDATE 2026-11
    socialLinks: state.socialLinks.map((l) => ({ ...l })),
    teamMembers: [], // SPEC UPDATE (onboarding): empty team showcase
    settings: { ...state.settings },
  }
  mut(copy)
  return copy
}

console.log('\n=== Case 1 · Workbook values (seeded defaults) ===')
{
  const m = computeFundMetrics(seedState)
  // NEPSE Return: (2664.06 − 2599.43) / 2599.43 × 100 = 2.4863… → "2.49%"
  check('nepseReturn = 2.49%', near(m.nepseReturn, 2.49, 0.005), `got ${m.nepseReturn}`)
  // Fund ROI: latest NAV/share ≈ 8.66 vs FY opening NAV 8.86 → −2.26%
  const expectedRoi = Math.round(((m.navPerShare - 8.86) / 8.86) * 100 * 100) / 100
  check('fundRoi = (latest NAV − 8.86) / 8.86 × 100 (2dp)', near(m.fundRoi, expectedRoi, 0.005), `got ${m.fundRoi} want ${expectedRoi}`)
  check('fundRoi ≈ −2.26% for the seeded NAV/share 8.66', near(m.fundRoi, -2.26, 0.01), `got ${m.fundRoi}`)
  // Alpha: Fund ROI − NEPSE Return, itself rounded 2dp
  check('alpha = fundRoi − nepseReturn', near(m.alpha, Math.round((m.fundRoi - m.nepseReturn) * 100) / 100, 0.001))
  check('alpha ≈ −4.75%', near(m.alpha, -4.75, 0.01), `got ${m.alpha}`)
}

console.log('\n=== Case 2 · Manual overrides drive the formulas ===')
{
  const navSeed = computeFundMetrics(seedState).navPerShare
  const m = computeFundMetrics(
    withState(seedState, (s) => {
      s.settings.latestNepseIndex = 2864.06
      s.settings.fyOpeningNav = 9.0
    })
  )
  check('nepseReturn follows the Latest Index override', near(m.nepseReturn, Math.round(((2864.06 - 2599.43) / 2599.43) * 100 * 100) / 100, 0.001), `got ${m.nepseReturn}`)
  // Fund ROI is NAV/SHARE-based (workbook "CURRENT NAV" 8.66 vs "NAV FY START" 8.86):
  // overriding FY Opening NAV 8.86 → 9.0 must move fundRoi from ≈ −2.26% to (nav − 9)/9.
  const wantRoi = Math.round(((navSeed - 9.0) / 9.0) * 100 * 100) / 100
  check('fundRoi follows the FY Opening NAV override (per-share basis)', m.fundRoi === wantRoi, `got ${m.fundRoi} want ${wantRoi} (nav/share ${navSeed.toFixed(4)})`)
  check('override actually moved fundRoi (−2.26% → ≈ −3.78%)', near(m.fundRoi, -3.78, 0.02), `got ${m.fundRoi}`)
  check('alpha tracks both overrides', near(m.alpha, Math.round((m.fundRoi - m.nepseReturn) * 100) / 100, 0.001))
}

console.log('\n=== Case 3 · Zero denominators never explode ===')
{
  const m = computeFundMetrics(
    withState(seedState, (s) => {
      s.settings.nepseOpeningIndex = 0
      s.settings.fyOpeningNav = 0
    })
  )
  check('nepseReturn = 0 when Opening Index is 0', m.nepseReturn === 0)
  check('fundRoi = 0 when FY Opening NAV is 0', m.fundRoi === 0)
  check('alpha = 0 (0 − 0), no NaN', m.alpha === 0 && Number.isFinite(m.alpha))
}

console.log('\n=== Case 4 · Fund ROI tracks the live NAV/share ===')
{
  const bank = 55000 - 4441.31 - 40002.9 - 8
  const broker = 200000 + 37155.68 - 215033.46
  const totalShares = seedState.investors.reduce((a, i) => a + i.shares, 0)
  const m = computeFundMetrics(
    withState(seedState, (s) => {
      s.settings.portfolioValue = Math.round(totalShares * 9.75 - bank - broker)
    })
  )
  check('fundNav = totalShares × 9.75', near(m.fundNav, totalShares * 9.75, 0.5), `got ${m.fundNav}`)
  check('navPerShare = 9.75', near(m.navPerShare, 9.75, 0.01), `got ${m.navPerShare}`)
  check('fundRoi = (9.75 − 8.86) / 8.86 × 100 = 10.05%', near(m.fundRoi, 10.05, 0.01), `got ${m.fundRoi}`)
  check('alpha rose accordingly', near(m.alpha, Math.round((m.fundRoi - m.nepseReturn) * 100) / 100, 0.001))
}

console.log('\n────────────────────────────────────')
if (failures === 0) {
  console.log('✅ ALPHA / ROI / NEPSE RETURN formula test — ALL CHECKS PASSED')
} else {
  console.error(`❌ ${failures} check(s) FAILED`)
  process.exit(1)
}

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
