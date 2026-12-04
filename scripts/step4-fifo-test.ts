// ============================================================================
// KGF FY 83/84 — STEP 4 regression test (run: bun scripts/step4-fifo-test.ts)
// FIFO redemption + 2% exit load through the REAL store:
//   1. Spec example: lots of 500 (Jan) + 500 (Jun), redeem 600 in Aug →
//      500 penalty-free + 100 at 2% — ONLY the June slice is charged.
//   2. Load retained by the fund: PV drops by NET payout, not gross.
//   3. Journal row carries exitLoad + slices; deleting it reverses cleanly.
//   4. Full-exit, over-redeem guard, window edge, unparseable dates, window=0.
// ============================================================================

// ---- localStorage shim (must precede the store import) ---------------------
const shim = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
  clear: () => {},
  key: () => null,
  get length() {
    return 0
  },
}
;(globalThis as unknown as { localStorage: unknown }).localStorage = shim

const { useFundStore } = await import('../src/lib/store')

// CLEAN-START BUILD: the store boots with ZERO data (seeds.ts ->
// createEmptyState). Re-arm the legacy demo seed fixture so these
// regression checks run against the same baseline they were written for.
const { seedState: seedFixture } = await import('../src/lib/seeds')
useFundStore.setState(structuredClone(seedFixture))

const { computeFundMetrics, investorWatermark } = await import('../src/lib/metrics')
const { buildFifoLots, planFifoRedemption, EXIT_LOAD_RATE } = await import('../src/lib/fifo')
const { round2 } = await import('../src/lib/format')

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
const S = () => useFundStore.getState()

console.log('\n=== Setup: investor with lot A (500 sh, 01 Jan) + lot B (500 sh, 01 Jun) ===')
{
  S().addInvestor({ name: 'STEP4 FIFO', entryDate: '2026-01-01', investmentAmount: 5000, entryNav: 10, kgfUid: 'KGF-910' })
  const inv = S().investors.find((i) => i.kgfUid === 'KGF-910')!
  S().addMoney(inv.id, 5000, '2026-06-01', 'second lot', { manualEntryNav: 10 })
  const after = S().investors.find((i) => i.id === inv.id)!
  check('holds 1000 shares', near(after.shares, 1000, 1e-9), `got ${after.shares}`)
  check('cost basis 10000', near(after.investmentAmount, 10000, 1e-9))
  const lots = buildFifoLots(S().txns, inv.id)
  check('two open lots', lots.length === 2 && near(lots[0].shares, 500) && near(lots[1].shares, 500))
}

console.log('\n=== 1 · Spec example: redeem 600 on 15 Aug (window 180d) ===')
const invId = S().investors.find((i) => i.kgfUid === 'KGF-910')!.id
{
  const navX = computeFundMetrics(S()).navPerShare
  const bankBefore = computeFundMetrics(S()).bankBalance
  const pvBefore = S().settings.portfolioValue
  const wmBefore = investorWatermark(S().txns, invId)
  const txn = S().withdrawShares(invId, 600, '2026-08-15', 'spec example redemption')

  check('two slices', txn.slices?.length === 2)
  const [a, b] = txn.slices ?? []
  check('slice 1 = 500 sh from the January lot (FIFO first)', near(a.shares, 500) && a.lotTxnId !== (txn.slices?.[1]?.lotTxnId ?? ''))
  check('slice 1 penalty-free (held 226d ≥ 180d)', a.penalized === false && a.penalty === 0 && a.heldDays === 226, `held ${a.heldDays}`)
  check('slice 2 = 100 sh from the June lot', near(b.shares, 100))
  check('slice 2 penalized (held 75d < 180d)', b.penalized === true && b.heldDays === 75, `held ${b.heldDays}`)
  check('slice 2 amount = 100 × NAV', near(b.amount, round2(100 * navX), 0.011))
  const expectedPenalty = round2(round2(100 * navX) * EXIT_LOAD_RATE)
  check(`total exit load = 2% of ONLY the June slice (${expectedPenalty})`, near(txn.exitLoad ?? -1, expectedPenalty, 0.011), `got ${txn.exitLoad}`)
  const expectedNet = round2(round2(600 * navX) - expectedPenalty)
  check('investor receives NET (gross − load)', near(txn.amount, expectedNet, 0.011), `got ${txn.amount}`)
  // ★ SPEC UPDATE: THREE auto bank rows — net payout OUT + fee OUT (cost) +
  // exit load IN (+, credited back to the bank). Ledger net movement =
  // −payout − fee + load = −(gross − 2×load): the retained load stays in the
  // bank as income. Equity MV never touched.
  const bankAfter = computeFundMetrics(S()).bankBalance
  check('bank moves by −payout − fee + load (gross − 2×load)', near(bankAfter, round2(bankBefore - round2(600 * navX - 2 * expectedPenalty)), 0.011), `got ${bankAfter}`)
  check('Equity MV untouched by the redemption', near(S().settings.portfolioValue, pvBefore, 1e-9))
  check('three auto bank rows written (payout + load + fee)', (txn.bankLedgerIds?.length ?? 0) === 3)
  check('exit-load row credited (+) with the investor tag', S().ledger.some((l) => l.id === txn.bankLedgerIds?.[1] && l.category === 'Exit Load' && l.direction === 'IN' && (l.notes ?? '').includes('KGF-910')))
  check('fee row is an OUT transaction cost carrying the investor name', S().ledger.some((l) => l.id === txn.bankLedgerIds?.[2] && l.category === 'Transaction Fees' && l.direction === 'OUT' && (l.notes ?? '').includes('KGF-910')))
  const after = S().investors.find((i) => i.id === invId)!
  check('investor holds 400 shares', near(after.shares, 400, 1e-9))
  check('cost basis reduced proportionally → 4000', near(after.investmentAmount, 4000, 0.011))
  check('strict rule invariant intact', near(after.shares, after.investmentAmount / after.entryNav, 1e-6))
  check('watermark UNCHANGED (withdrawals are capital returned)', near(investorWatermark(S().txns, invId), wmBefore, 1e-9))
}

console.log('\n=== 2 · Deleting the redemption row reverses it cleanly ===')
{
  const redemption = S().txns.find((t) => t.investorId === invId && t.type === 'WITHDRAW')!
  const bankBefore2 = computeFundMetrics(S()).bankBalance
  const pvBefore2 = S().settings.portfolioValue
  const res = S().deleteInvestorTxn(redemption.id)
  check('delete allowed (adjustment row)', res.ok === true, res.error)
  const after = S().investors.find((i) => i.id === invId)!
  check('shares restored to 1000', near(after.shares, 1000, 1e-9), `got ${after.shares}`)
  check('cost basis restored to 10000', near(after.investmentAmount, 10000, 0.011))
  // ★ SPEC UPDATE: deleting the row removes its auto bank rows too.
  // Ledger movement was −payout − fee + load = −(amount − exitLoad).
  check('bank restored (auto rows removed)', near(computeFundMetrics(S()).bankBalance, round2(bankBefore2 + redemption.amount - (redemption.exitLoad ?? 0)), 0.011))
  check('Equity MV never moved', near(S().settings.portfolioValue, pvBefore2, 1e-9))
  check('auto ledger rows gone', S().ledger.every((l) => !(redemption.bankLedgerIds ?? []).includes(l.id)))
  check('lots restored (two × 500)', buildFifoLots(S().txns, invId).length === 2)
}

console.log('\n=== 3 · Redeem entire balance → clean full exit ===')
{
  const navX = computeFundMetrics(S()).navPerShare
  const txn = S().withdrawShares(invId, 1000, '2026-08-20', 'full exit')
  const after = S().investors.find((i) => i.id === invId)!
  check('0 shares after full exit', near(after.shares, 0, 1e-9))
  check('cost basis zeroed', near(after.investmentAmount, 0, 0.011))
  check('both slices present (400... wait 500+500)', txn.slices?.length === 2 && near(txn.slices![0].shares, 500) && near(txn.slices![1].shares, 500))
  check('June lot slice still penalized on full exit', txn.slices?.[1]?.penalized === true)
  check('load only on June slice', near(txn.exitLoad ?? -1, txn.slices![1].penalty, 1e-9))
  check('net = 1000 × NAV − load', near(txn.amount, round2(round2(1000 * navX) - (txn.exitLoad ?? 0)), 0.011))
}

console.log('\n=== 4 · Guards & policy edges ===')
{
  // Over-redeem on a fresh investor.
  S().addInvestor({ name: 'STEP4 SMALL', entryDate: '2026-07-01', investmentAmount: 1000, entryNav: 10, kgfUid: 'KGF-911' })
  const small = S().investors.find((i) => i.kgfUid === 'KGF-911')!
  let threw = false
  try {
    S().withdrawShares(small.id, 999, '2026-08-15', 'over-redeem')
  } catch {
    threw = true
  }
  check('over-redeem rejected with error', threw)

  // Pure planner: window edge — held exactly windowDays is penalty-free.
  const lots = buildFifoLots(S().txns, small.id)
  const p1 = planFifoRedemption(lots, 100, 10, '2027-01-01', 180) // 184 days old
  check('lot older than window → free', p1.slices[0].penalized === false)
  const p2 = planFifoRedemption(lots, 100, 10, '2026-08-01', 180) // 31 days old
  check('lot inside window → 2% load', p2.slices[0].penalized === true && near(p2.slices[0].penalty, round2(100 * 10 * 0.02)))

  // Unparseable lot dates (Bikram-Sambat) → FIFO-first but never penalized.
  const seedLots = buildFifoLots(S().txns, S().investors[0].id)
  const p3 = planFifoRedemption(seedLots, 100, 10, '2026-08-15', 180)
  check('unparseable lot date → flagged + penalty-free', p3.slices[0].dateUnparseable === true && p3.slices[0].penalty === 0)

  // window = 0 disables the load entirely.
  S().setPenaltyWindowDays(0)
  const fresh = S().investors.find((i) => i.kgfUid === 'KGF-911')!
  const t0 = S().withdrawShares(fresh.id, 100, '2026-07-15', 'window 0')
  check('window 0 → no load even on same-week lot', (t0.exitLoad ?? 0) === 0 && (t0.slices?.every((s) => !s.penalized) ?? false))
  S().setPenaltyWindowDays(180)
  check('setting restored to 180', S().settings.penaltyWindowDays === 180)
}

console.log(failures === 0 ? '\nSTEP 4 — ALL CHECKS PASSED ✅' : `\nSTEP 4 — ${failures} CHECK(S) FAILED ❌`)
process.exit(failures === 0 ? 0 : 1)

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
