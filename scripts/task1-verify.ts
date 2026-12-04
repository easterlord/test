// ============================================================================
// KGF FY 83/84 — Task 1 regression test (run: bun run scripts/task1-verify.ts)
// Proves the three Task 1 requirements:
//   1. STRICT share rule: shares = investment_amount / entry_nav on EVERY path
//      (seed baseline, live DEPOSIT, Add Money, Edit Investor).
//   2. WATERMARK = total capital invested by the investor (Σ DEPOSIT rows):
//      grows on Add Money, UNAFFECTED by Withdraw Shares, restored on delete,
//      and never double-counted after an admin edit (initial-row sync).
//   3. Edit Investor payload fix: strict parsing (garbage never NaN-poisons),
//      invariant enforcement, journal kept consistent incl. the NAV snapshot.
// ============================================================================

import { computeFundMetrics, investorWatermark } from '../src/lib/metrics'
import {
  applyInvestorEdit,
  averageEntryNav,
  computeTxnDelta,
  entryNavFromShares,
  sharesFromInvestment,
  syncInitialTxnRows,
} from '../src/lib/txn-math'
import { seedState } from '../src/lib/seeds'
import type { FundState, Investor, InvestorTxn } from '../src/lib/types'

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

function withState(state: FundState, mut: (s: FundState) => void): FundState {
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

console.log('\n=== Step 1 · Strict-rule helpers ===')
{
  const shares = sharesFromInvestment(10000, 9.98)
  check('shares = 10000 / 9.98 = 1002.004008', near(shares, 1002.004008, 1e-6), `got ${shares}`)

  let threw = false
  try {
    sharesFromInvestment(10000, 0)
  } catch {
    threw = true
  }
  check('entryNav = 0 rejected (throws)', threw)

  threw = false
  try {
    sharesFromInvestment(Number.NaN, 9.98)
  } catch {
    threw = true
  }
  check('NaN amount rejected (throws)', threw)

  const nav = entryNavFromShares(14614.09, 1464.337356)
  check('entryNavFromShares ≈ 9.98 (workbook round-trip)', near(nav, 9.98, 1e-5), `got ${nav}`)

  check('averageEntryNav falls back on 0 shares', averageEntryNav(100, 0, 9.98) === 9.98)
  check(
    'averageEntryNav = amount ÷ shares (full float precision)',
    averageEntryNav(15000, 1579.371208, 0) === 15000 / 1579.371208
  )
}

console.log('\n=== Step 2 · Seed baseline satisfies the strict rule ===')
{
  const allStrict = seedState.investors.every((i) =>
    near(i.shares, sharesFromInvestment(i.investmentAmount, i.entryNav), 2e-6)
  )
  check('every seed investor: shares = investmentAmount ÷ entryNav', allStrict)

  const w1 = investorWatermark(seedState.txns, 'inv_seed_1')
  check('seed watermark = initial deposit (14614.09)', w1 === 14614.09, `got ${w1}`)

  const m0 = computeFundMetrics(seedState)
  check('totalWatermark = totalInvested (single-row seeds)', near(m0.totalWatermark, m0.totalInvested, 0.01))
}

console.log('\n=== Step 3 · DEPOSIT issuance obeys the strict rule ===')
{
  const inv = seedState.investors[0]
  const { txn, investorAfter } = computeTxnDelta(
    { shares: inv.shares, investmentAmount: inv.investmentAmount },
    { investorId: inv.id, date: '2026-08-01', type: 'DEPOSIT', kind: 'adjustment', quantity: 5000, navPerShare: 8.66 }
  )
  check('issued = 5000 / 8.66', near(txn.sharesDelta, 5000 / 8.66, 1e-6), `got ${txn.sharesDelta}`)
  check('txn records navAtTxn = 8.66', txn.navAtTxn === 8.66)

  // After the event the investor record keeps the strict invariant via avg NAV.
  const avg = averageEntryNav(investorAfter.investmentAmount, investorAfter.shares, inv.entryNav)
  check('post-deposit record: shares = amount ÷ entryNav', near(investorAfter.shares, sharesFromInvestment(investorAfter.investmentAmount, avg), 2e-6))
}

console.log('\n=== Step 4 · applyInvestorEdit (Edit Investor) ===')
{
  const inv: Investor = { ...seedState.investors[0] }

  // Amount-only edit → shares recomputed, NAV untouched.
  const e1 = applyInvestorEdit(inv, { investmentAmount: 20000 })
  check('amount-only edit: entryNav unchanged', e1.entryNav === inv.entryNav)
  check('amount-only edit: shares = 20000 ÷ entryNav', near(e1.shares, sharesFromInvestment(20000, inv.entryNav), 1e-9))

  // NAV-only edit → shares recomputed.
  const e2 = applyInvestorEdit(inv, { entryNav: 10 })
  check('nav-only edit: shares = amount ÷ 10', near(e2.shares, sharesFromInvestment(inv.investmentAmount, 10), 1e-9))

  // Garbage NAV payloads can never NaN-poison the record.
  const e3 = applyInvestorEdit(inv, { entryNav: Number.NaN })
  check('NaN entryNav → prior NAV kept', e3.entryNav === inv.entryNav)
  const e4 = applyInvestorEdit(inv, { entryNav: '' as unknown as number })
  check('empty-string entryNav → prior NAV kept (old silent-stale bug now a safe fallback)', e4.entryNav === inv.entryNav)
  const e5 = applyInvestorEdit(inv, { entryNav: -3 })
  check('negative entryNav → prior NAV kept', e5.entryNav === inv.entryNav)

  // `shares` in the payload is intentionally ignored — it is DERIVED.
  const e6 = applyInvestorEdit(inv, { shares: 99999 })
  check('patch.shares ignored — derived value wins', near(e6.shares, inv.shares, 2e-6))

  // Amount 0 → full-exit semantics.
  const e7 = applyInvestorEdit(inv, { investmentAmount: 0 })
  check('amount 0 → 0 shares', e7.shares === 0 && e7.investmentAmount === 0)

  // Non-numeric fields pass through; auth fields untouched.
  const e8 = applyInvestorEdit(inv, { name: 'RENAMED', phone: '9800000000' })
  check('identity fields pass through', e8.name === 'RENAMED' && e8.phone === '9800000000')
  check('auth fields untouched by edit', e8.passwordHash === inv.passwordHash && e8.mustChangePassword === inv.mustChangePassword)
}

console.log('\n=== Step 5 · Watermark lifecycle (Σ DEPOSIT rows) ===')
{
  const inv = seedState.investors[0]
  const w0 = investorWatermark(seedState.txns, inv.id)

  // Add Money → watermark grows.
  const { txn: dep } = computeTxnDelta(
    { shares: inv.shares, investmentAmount: inv.investmentAmount },
    { investorId: inv.id, date: '2026-08-01', type: 'DEPOSIT', kind: 'adjustment', quantity: 5000, navPerShare: 8.66 }
  )
  const withDep = withState(seedState, (s) => {
    s.txns.push({ ...dep, id: 'txn_dep' })
  })
  const w1 = investorWatermark(withDep.txns, inv.id)
  check('Add Money grows watermark by 5000', near(w1 - w0, 5000, 1e-9))

  // Withdraw Shares → watermark UNCHANGED (withdrawals are capital returned).
  const { txn: wd } = computeTxnDelta(
    { shares: inv.shares + dep.sharesDelta, investmentAmount: inv.investmentAmount + 5000 },
    { investorId: inv.id, date: '2026-08-02', type: 'WITHDRAW', kind: 'adjustment', quantity: 100, navPerShare: 8.66 }
  )
  const withWd = withState(withDep, (s) => {
    s.txns.push({ ...wd, id: 'txn_wd' })
  })
  const w2 = investorWatermark(withWd.txns, inv.id)
  check('Withdraw Shares does NOT reduce watermark', near(w2, w1, 1e-9), `w1 ${w1} vs w2 ${w2}`)

  // Deleting the deposit row restores the original watermark exactly.
  const w3 = investorWatermark(
    withWd.txns.filter((t) => t.id !== 'txn_dep'),
    inv.id
  )
  check('deleting the deposit row restores watermark', near(w3, w0, 1e-9))
}

console.log('\n=== Step 6 · Admin edit never double-counts later Add Money ===')
{
  const inv = seedState.investors[0]
  // Simulate: initial entry + 5000 Add Money (as the store would hold them).
  const { txn: dep, investorAfter } = computeTxnDelta(
    { shares: inv.shares, investmentAmount: inv.investmentAmount },
    { investorId: inv.id, date: '2026-08-01', type: 'DEPOSIT', kind: 'adjustment', quantity: 5000, navPerShare: 8.66 }
  )
  const live: Investor = { ...inv, shares: investorAfter.shares, investmentAmount: investorAfter.investmentAmount }
  const txnsLive: InvestorTxn[] = [...seedState.txns, { ...dep, id: 'txn_dep' }]
  const wBefore = investorWatermark(txnsLive, inv.id)

  // Admin corrects the total cost basis 19614.09 → 20000.
  const edited = applyInvestorEdit(live, { investmentAmount: 20000 })
  const txnsAfter = syncInitialTxnRows(txnsLive, edited)

  const initialRow = txnsAfter.find((t) => t.investorId === inv.id && t.kind === 'initial')!
  check('initial row = total − later deposits (15000, not 20000)', near(initialRow.amount, 15000, 1e-9), `got ${initialRow.amount}`)
  check('journal cost invariant: Σ costDelta = investmentAmount', near(txnsAfter.filter((t) => t.investorId === inv.id).reduce((a, t) => a + t.costDelta, 0), 20000, 0.011))
  check('journal share invariant: Σ sharesDelta = shares', near(txnsAfter.filter((t) => t.investorId === inv.id).reduce((a, t) => a + t.sharesDelta, 0), edited.shares, 1e-6))
  check('opening row NAV snapshot refreshed to avg entryNav', near(initialRow.navAtTxn, edited.entryNav, 1e-9))
  const wAfter = investorWatermark(txnsAfter, inv.id)
  check('watermark after edit = corrected total (20000, no double-count)', near(wAfter, 20000, 0.011), `before ${wBefore} → after ${wAfter}`)
  check('edited record still satisfies the strict rule', near(edited.shares, sharesFromInvestment(20000, edited.entryNav), 1e-9))
}

console.log('\n=== Step 7 · Fund metrics stay consistent with derived watermark ===')
{
  const m = computeFundMetrics(seedState)
  const sumDerived = seedState.investors.reduce((a, i) => a + investorWatermark(seedState.txns, i.id), 0)
  check('metrics.totalWatermark = Σ investorWatermark()', near(m.totalWatermark, sumDerived, 0.01))
  check('seed NAV/share ≈ 8.66 untouched by Task 1', near(m.navPerShare, 8.66, 0.01), `got ${m.navPerShare}`)
  // FEATURE: Alpha follows the strict spec formula Fund ROI − NEPSE Return.
  check('alpha = fundRoi − nepseReturn still holds', near(m.alpha, m.fundRoi - m.nepseReturn, 1e-9))
}

console.log(failures === 0 ? '\nTASK 1 — ALL CHECKS PASSED ✅' : `\nTASK 1 — ${failures} CHECK(S) FAILED ❌`)
process.exit(failures === 0 ? 0 : 1)

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
