// ============================================================================
// KGF FY 83/84 — Numeric regression test (run: bun run scripts/flow-test.ts)
// Proves:
//   1. Money events are FLOW-NEUTRAL (NAV/share, ROI, Alpha unchanged).
//      Issuing shares at the investor's original Entry NAV instead would
//      dilute NAV/share and crash Alpha — the fixed bug. Must never regress.
//   2. Txn deletion reverses exactly.
//   3. Alpha = Fund ROI − NEPSE Return (auto, strict spec formula).
//   4. Risk:Reward suggestion + EXACT helper text format.
//   5. The "shows 0" R:R bug stays dead (impossible inputs → null, never 0).
// ============================================================================

import { computeFundMetrics, investorPlPct, investorValue, riskRewardHelperText, suggestRiskReward } from '../src/lib/metrics'
import { computeTxnDelta, reverseTxn } from '../src/lib/txn-math'
import { seedState } from '../src/lib/seeds'
import { normalizeKgfUid } from '../src/lib/types'
import type { FundState } from '../src/lib/types'

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    console.log(`  ✓ ${name}`)
  } else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
function near(a: number, b: number, eps = 0.01) {
  return Math.abs(a - b) < eps
}

console.log('\n=== Step 0 · Seed baseline ===')
const m0 = computeFundMetrics(seedState)
console.log(
  `  NAV/share ${m0.navPerShare.toFixed(4)} · ROI ${m0.roi.toFixed(2)}% · Alpha ${m0.alpha.toFixed(2)}% · invested ${m0.totalInvested.toFixed(2)}`
)
check('seed NAV/share ≈ 8.66 (workbook fidelity)', near(m0.navPerShare, 8.66, 0.01), `got ${m0.navPerShare}`)
// FEATURE: Alpha now follows the strict spec formula Fund ROI − NEPSE Return.
check('alpha = fundRoi − nepseReturn', near(m0.alpha, m0.fundRoi - m0.nepseReturn, 0.01))
check('nepseReturn = (2664.06 − 2599.43) / 2599.43 × 100', near(m0.nepseReturn, 2.49, 0.01), `got ${m0.nepseReturn}`)

function withMutated(state: FundState, mut: (s: FundState) => void): FundState {
  const copy: FundState = {
    investors: state.investors.map((i) => ({ ...i })),
    txns: state.txns.map((t) => ({ ...t })),
    trades: state.trades,
    ledger: state.ledger,
    feeEvents: state.feeEvents.map((e) => ({ ...e })), // STEP 5
    systemLogs: state.systemLogs.map((l) => ({ ...l })), // STEP 6 (FundState gap closed)
    fundRequests: state.fundRequests.map((r) => ({ ...r })), // STEP 6 overhaul
    supportTickets: state.supportTickets.map((t) => ({ ...t })),
    signUpRequests: [], // SPEC UPDATE 2026-11 // STEP 6 overhaul
    socialLinks: state.socialLinks.map((l) => ({ ...l })), // FEATURE (control panel)
    teamMembers: [], // SPEC UPDATE (onboarding): empty team showcase
    settings: { ...state.settings },
  }
  mut(copy)
  return copy
}

console.log('\n=== Step 1 · ADD MONEY is flow-neutral ===')
{
  const inv = seedState.investors[0]
  const addAmount = 5000
  const { txn, investorAfter, fundDelta } = computeTxnDelta(
    { shares: inv.shares, investmentAmount: inv.investmentAmount },
    { investorId: inv.id, date: '2026-08-01', type: 'DEPOSIT', kind: 'adjustment', quantity: addAmount, navPerShare: m0.navPerShare }
  )
  const next = withMutated(seedState, (s) => {
    const i = s.investors.find((x) => x.id === inv.id)!
    i.shares = investorAfter.shares
    i.investmentAmount = investorAfter.investmentAmount
    s.settings.portfolioValue += fundDelta
    s.txns.push({ ...txn, id: 'txn_test_add' })
  })
  const m1 = computeFundMetrics(next)
  const invAfter = next.investors.find((x) => x.id === inv.id)!
  const profit0 = investorValue(inv, m0.navPerShare) - inv.investmentAmount
  const profit1 = investorValue(invAfter, m1.navPerShare) - invAfter.investmentAmount

  // KEY INVARIANTS (fairness of the share mechanics):
  check('NAV/share unchanged', near(m1.navPerShare, m0.navPerShare, 1e-6), `${m0.navPerShare.toFixed(6)} → ${m1.navPerShare.toFixed(6)}`)
  check('investor Rs profit unchanged (new cash earns 0% at entry)', near(profit1, profit0, 0.01))
  check('shares issued = cash / NAV/share', near(txn.sharesDelta, addAmount / m0.navPerShare, 1e-6))
  check('fund gained exactly the cash', near(m1.fundNav - m0.fundNav, addAmount, 0.01))

  // ROI is MONEY-WEIGHTED: a deposit at fair NAV mathematically dilutes the
  // pooled ROI% toward 0 because Total Invested grows while Rs profit does not.
  // Assert the exact expected value instead of naive invariance.
  const expectedRoi = ((m0.fundNav + addAmount - (m0.totalInvested + addAmount)) / (m0.totalInvested + addAmount)) * 100
  check('ROI shifts by the exact money-weighted dilution', near(m1.roi, expectedRoi, 0.005), `${m0.roi.toFixed(4)}% → ${m1.roi.toFixed(4)}% (expected ${expectedRoi.toFixed(4)}%, 2dp-rounded by metrics)`)
  check('Alpha follows Fund ROI exactly (NEPSE side unchanged)', near(m1.alpha, m1.fundRoi - m1.nepseReturn, 1e-9))

  // REGRESSION GUARD: issuing at the investor's ORIGINAL Entry NAV would dilute NAV/share.
  const badShares = addAmount / inv.entryNav
  const bad = withMutated(seedState, (s) => {
    const i = s.investors.find((x) => x.id === inv.id)!
    i.shares += badShares
    i.investmentAmount += addAmount
    // fund NOT topped up (the old broken flow)
  })
  const mBad = computeFundMetrics(bad)
  check(
    'old bug WOULD have diluted NAV/share (proof the guard matters)',
    mBad.navPerShare < m0.navPerShare - 0.01,
    `${mBad.navPerShare.toFixed(4)} < ${m0.navPerShare.toFixed(4)}`
  )
}

console.log('\n=== Step 2 · WITHDRAW SHARES is flow-neutral ===')
{
  const inv = seedState.investors[0]
  const sharesOut = 100
  const beforePl = investorPlPct(inv, m0.navPerShare)
  const { txn, investorAfter, fundDelta } = computeTxnDelta(
    { shares: inv.shares, investmentAmount: inv.investmentAmount },
    { investorId: inv.id, date: '2026-08-02', type: 'WITHDRAW', kind: 'adjustment', quantity: sharesOut, navPerShare: m0.navPerShare }
  )
  const next = withMutated(seedState, (s) => {
    const i = s.investors.find((x) => x.id === inv.id)!
    i.shares = investorAfter.shares
    i.investmentAmount = investorAfter.investmentAmount
    s.settings.portfolioValue += fundDelta // fundDelta is negative here
  })
  const m2 = computeFundMetrics(next)
  const invAfter = next.investors.find((x) => x.id === inv.id)!
  const afterPl = investorPlPct(invAfter, m2.navPerShare)
  check('NAV/share unchanged', near(m2.navPerShare, m0.navPerShare, 1e-6))
  check('ROI unchanged', near(m2.roi, m0.roi, 1e-6))
  check('payout = shares × NAV/share', near(txn.amount, sharesOut * m0.navPerShare, 0.01))
  check('fund paid out exactly the payout', near(m0.fundNav - m2.fundNav, txn.amount, 0.01))
  check('investor P/L% invariant under proportional redemption', near(beforePl, afterPl, 0.01), `${beforePl.toFixed(2)} vs ${afterPl.toFixed(2)}`)
  check('value = shares × NAV/share holds after exit', near(investorValue(invAfter, m2.navPerShare), invAfter.shares * m2.navPerShare, 0.01))

  // Full exit edge case
  const full = computeTxnDelta(
    { shares: inv.shares, investmentAmount: inv.investmentAmount },
    { investorId: inv.id, date: '2026-08-03', type: 'WITHDRAW', kind: 'adjustment', quantity: inv.shares, navPerShare: m0.navPerShare }
  )
  check('full exit → 0 shares / 0 cost', full.investorAfter.shares === 0 && full.investorAfter.investmentAmount === 0)

  // Over-withdraw guard
  let threw = false
  try {
    computeTxnDelta(
      { shares: inv.shares, investmentAmount: inv.investmentAmount },
      { investorId: inv.id, date: '2026-08-03', type: 'WITHDRAW', kind: 'adjustment', quantity: inv.shares + 1, navPerShare: m0.navPerShare }
    )
  } catch {
    threw = true
  }
  check('over-withdrawal rejected', threw)
}

console.log('\n=== Step 3 · Deleting an adjustment reverses EXACTLY ===')
{
  const inv = seedState.investors[0]
  const { txn, investorAfter, fundDelta } = computeTxnDelta(
    { shares: inv.shares, investmentAmount: inv.investmentAmount },
    { investorId: inv.id, date: '2026-08-01', type: 'DEPOSIT', kind: 'adjustment', quantity: 777.77, navPerShare: m0.navPerShare }
  )
  const applied: FundState = withMutated(seedState, (s) => {
    const i = s.investors.find((x) => x.id === inv.id)!
    i.shares = investorAfter.shares
    i.investmentAmount = investorAfter.investmentAmount
    s.settings.portfolioValue += fundDelta
  })
  const reversal = reverseTxn(
    { shares: investorAfter.shares, investmentAmount: investorAfter.investmentAmount },
    { ...txn, id: 'x' }
  )
  const undone = withMutated(applied, (s) => {
    const i = s.investors.find((x) => x.id === inv.id)!
    i.shares = reversal.investorAfter.shares
    i.investmentAmount = reversal.investorAfter.investmentAmount
    s.settings.portfolioValue += reversal.fundDelta
  })
  const iBack = undone.investors.find((x) => x.id === inv.id)!
  check('shares restored', near(iBack.shares, inv.shares, 1e-9))
  check('cost basis restored', near(iBack.investmentAmount, inv.investmentAmount, 1e-9))
  const m3 = computeFundMetrics(undone)
  check('portfolio value restored', near(m3.portfolioValue, m0.portfolioValue, 1e-6))
  check('NAV/share restored', near(m3.navPerShare, m0.navPerShare, 1e-9))
}

console.log('\n=== Step 4 · Risk:Reward suggestion & EXACT helper text ===')
{
  const s = suggestRiskReward({ entryPrice: 765.5, takeProfit: 900, stopLoss: 725 })
  check('ratio = reward/risk', s !== null && near(s.ratio, (900 - 765.5) / (765.5 - 725), 0.01))
  const text = s ? riskRewardHelperText(s) : ''
  console.log(`  helper → "${text}"`)
  check(
    'exact format: "Suggested 1 : X — from Take Profit & Stop Loss (Rs R vs Rs S) · editable"',
    /^Suggested 1 : [\d.]+ — from Take Profit & Stop Loss \(Rs [\d.]+ vs Rs [\d.]+\) · editable$/.test(text)
  )
  check('RSheet trade (1:3 sample) rounds sensibly', s !== null && near(s.ratio, 3.33, 0.02))

  const impossible = [
    { entryPrice: 0, takeProfit: 900, stopLoss: 725 },
    { entryPrice: 100, takeProfit: 90, stopLoss: 95 }, // reward < 0
    { entryPrice: 100, takeProfit: 120, stopLoss: 105 }, // risk < 0 (SL above entry)
    { entryPrice: undefined, takeProfit: 120, stopLoss: 105 },
    { entryPrice: 100, takeProfit: undefined, stopLoss: 105 },
    { entryPrice: 100, takeProfit: 120, stopLoss: undefined },
  ] as const
  const allNull = impossible.every((c) => suggestRiskReward(c as never) === null)
  check('impossible inputs → null (never 0)', allNull)
}

console.log('\n=== Step 5 · KGF UID helpers ===')
{
  check('"1" → KGF-001', normalizeKgfUid('1') === 'KGF-001')
  check('"SN 12" → KGF-012', normalizeKgfUid('SN 12') === 'KGF-012')
  check('"kgf-4" → KGF-004', normalizeKgfUid('kgf-4') === 'KGF-004')
  check('"abc" → null', normalizeKgfUid('abc') === null)
}

console.log(failures === 0 ? '\nALL CHECKS PASSED ✅' : `\n${failures} CHECK(S) FAILED ❌`)
process.exit(failures === 0 ? 0 : 1)

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
