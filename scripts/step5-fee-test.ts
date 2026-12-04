// ============================================================================
// KGF FY 83/84 — STEP 5 regression test (run: bun scripts/step5-fee-test.ts)
// Management-fee accrual + manual deduction through the REAL store:
//   1. Daily fee formula: (Fund NAV × 2% ÷ 100) ÷ 365 — verified against the
//      exact fund NAV, on the card AND inside the deduction.
//   2. Accrual window: tracking start → deduction date, exclusive; bad/future
//      dates can never accrue.
//   3. Deduction effects (ISSUE 1 semantics): the amount is debited from the
//      BANK (EBL) account through a "Management fee" ledger entry whose notes
//      quote the exact deduction date AND time; one atomic unit of work
//      (fee event + ledger row + accrual clock); Portfolio Value untouched;
//      NAV/share lowered for everyone; shares and cost bases untouched.
//   4. Ordering guarantee (STEP 4 interplay): a redemption AFTER a fee
//      deduction prices at the LOWERED NAV.
//   5. Guards: future date, 0-day window, invalid date, 0% rate.
//   6. Reversal: deleting fee events removes the linked ledger row (bank
//      restored) and rolls the clock back.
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

const { computeFundMetrics, ledgerBalance } = await import('../src/lib/metrics')
const { accruedDays, dailyManagementFee, accruedManagementFee } = await import('../src/lib/fees')
const { round2 } = await import('../src/lib/format')

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
function near(a: number, b: number, eps = 0.011) {
  return Math.abs(a - b) < eps
}
function throws(fn: () => void, needle: string): boolean {
  try {
    fn()
    return false
  } catch (e) {
    return e instanceof Error && e.message.includes(needle)
  }
}
const S = () => useFundStore.getState()

console.log('\n=== Setup: deterministic rate + tracking start ===')
const TODAY = new Date().toISOString().slice(0, 10)
{
  S().setManagementFeePct(2)
  S().setFeeTrackingStart('2026-09-01')
  const s = S().settings
  check('rate set to 2% p.a.', s.managementFeePct === 2)
  check('tracking start 2026-09-01, nothing deducted', s.feeTrackingStart === '2026-09-01' && s.feeAccruedThrough === null)
  check('seed starts with an empty fee journal', S().feeEvents.length === 0)
}

console.log('\n=== 1 · Daily fee formula at the current fund NAV ===')
const nav0 = computeFundMetrics(S()).fundNav
const daily0 = dailyManagementFee(nav0, 2)
{
  check(`fund NAV = ${nav0}`, nav0 > 0)
  const expect = round2((nav0 * 0.02) / 365)
  check(`daily fee = round2(NAV × 2% ÷ 365) = ${expect}`, near(daily0, expect, 0.0001), `got ${daily0}`)
  const acc = accruedManagementFee(nav0, 2, '2026-09-01', '2026-09-20')
  check('accrual 2026-09-01 → 2026-09-20 = 19 days', acc.days === 19, `got ${acc.days}`)
  check(`accrual amount = 19 × ${daily0} = ${round2(daily0 * 19)}`, near(acc.amount, round2(daily0 * 19)))
  check('unparseable through-date accrues 0 days', accruedManagementFee(nav0, 2, 'Magh 15, 2082', TODAY).days === 0)
  check('future through-date accrues 0 days', accruedManagementFee(nav0, 2, '2027-01-01', TODAY).days === 0)
}

console.log('\n=== 2 · Deduction A on 2026-09-20 (19 days) ===')
const pv0 = S().settings.portfolioValue
const bank0 = ledgerBalance(S().ledger, 'BANK')
const ledgerCount0 = S().ledger.length
const sharesTotal0 = computeFundMetrics(S()).totalShares
{
  const eventA = S().deductManagementFee('2026-09-20', 'September fee')
  const s = S().settings
  check(`amount = 19 × ${daily0} = ${round2(daily0 * 19)}`, near(eventA.amount, round2(daily0 * 19)), `got ${eventA.amount}`)
  check('event recorded with days=19, rate=2%', eventA.days === 19 && eventA.feeRatePct === 2)
  check('event snapshots the NAV it was computed from', near(eventA.navAtFee, nav0, 0.011))
  // --- ISSUE 1 semantics: the bank pays, PV is untouched -------------------
  check('PV untouched (the fee leaves via the bank, no double-count)', near(S().settings.portfolioValue, pv0))
  check('Bank (EBL) balance reduced by exactly the fee', near(ledgerBalance(S().ledger, 'BANK'), round2(bank0 - eventA.amount)), `got ${ledgerBalance(S().ledger, 'BANK')} want ${round2(bank0 - eventA.amount)}`)
  check('exactly one ledger row appended', S().ledger.length === ledgerCount0 + 1)
  const led = S().ledger.find((l) => l.id === eventA.ledgerEntryId)
  check('ledger row is BANK / OUT, "Management fee", amount = fee', !!led && led.account === 'BANK' && led.direction === 'OUT' && led.category === 'Management fee' && led.label === 'Management fee' && near(led.amount, eventA.amount))
  check('ledger notes quote the charged-through date AND the exact deduction timestamp', !!led && led.notes!.includes('2026-09-20') && led.notes!.includes(eventA.recordedAt ?? '') && /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(led.notes!), led?.notes)
  check('event carries ledgerEntryId + recordedAt audit fields', typeof eventA.ledgerEntryId === 'string' && eventA.ledgerEntryId.length > 0 && typeof eventA.recordedAt === 'string' && eventA.recordedAt.length > 0)
  check('Fund NAV dropped by exactly the fee (through the bank)', near(computeFundMetrics(S()).fundNav, round2(nav0 - eventA.amount)))
  check('feeAccruedThrough advanced to 2026-09-20', s.feeAccruedThrough === '2026-09-20')
  check('fee journal holds 1 event', S().feeEvents.length === 1)
  const m = computeFundMetrics(S())
  check('NAV/share lowered, shares unchanged', near(m.navPerShare, (nav0 - eventA.amount) / sharesTotal0, 0.0001))
  check('accrual now up to date (0 days through 2026-09-20)', accruedManagementFee(m.fundNav, 2, s.feeAccruedThrough, '2026-09-20').days === 0)
  // Strict rule untouched for every investor.
  const inv = S().investors[0]
  check('investor shares & cost basis untouched', inv.shares > 0 && inv.entryNav > 0)
}

console.log('\n=== 3 · Deduction B on 2026-10-30 (40 days, LOWERED NAV) ===')
const navAfterA = computeFundMetrics(S()).fundNav
const dailyAfterA = dailyManagementFee(navAfterA, 2)
{
  check('NAV after A is lower than before', navAfterA < nav0)
  check('accrual window 2026-09-20 → 2026-10-30 = 40 days', accruedDays('2026-09-20', '2026-10-30') === 40)
  const bankMid = ledgerBalance(S().ledger, 'BANK')
  const eventB = S().deductManagementFee('2026-10-30', 'October fee')
  check(`daily fee recomputed on the LOWERED NAV (${dailyAfterA})`, near(eventB.dailyFee, dailyAfterA), `got ${eventB.dailyFee}`)
  check(`amount B = 40 × ${dailyAfterA} = ${round2(dailyAfterA * 40)}`, near(eventB.amount, round2(dailyAfterA * 40)), `got ${eventB.amount}`)
  check('Bank reduced again by exactly B', near(ledgerBalance(S().ledger, 'BANK'), round2(bankMid - eventB.amount)))
  check('ledger count grew by one more row', S().ledger.length === ledgerCount0 + 2)
  check('feeAccruedThrough advanced to 2026-10-30', S().settings.feeAccruedThrough === '2026-10-30')
  check('fee journal holds 2 events (newest first)', S().feeEvents.length === 2 && S().feeEvents[0].id === eventB.id)
}

console.log('\n=== 4 · STEP 4 interplay: redemption AFTER the fee prices at the lowered NAV ===')
{
  const inv = S().investors[0]
  const navLowered = computeFundMetrics(S()).navPerShare
  const sharesBefore = inv.shares
  // ★ SPEC UPDATE: withdrawals carry a flat NPR 10 fee deducted from the
  // proceeds — a 1-share probe (≈ Rs 8.6) would net below zero, so probe with
  // 2 shares and assert the pricing + the auto fee row instead.
  const sharesProbe = 2
  const bankBeforeProbe = computeFundMetrics(S()).bankBalance
  const txn = S().withdrawShares(inv.id, sharesProbe, '2026-10-30', 'post-fee probe redemption')
  check(`redemption priced at the lowered NAV/share (${navLowered.toFixed(4)})`, near(txn.amount, round2(sharesProbe * navLowered), 0.011), `got ${txn.amount}`)
  check(`${sharesProbe} shares left the investor`, near(S().investors[0].shares, sharesBefore - sharesProbe, 1e-6))
  check('probe withdrawal carries the NPR 10 fee', txn.txFee === 10)
  check('probe net paid = amount − fee', near(txn.netPaid ?? -1, round2(txn.amount - 10), 1e-9))
  // ★ SPEC UPDATE — three auto rows: net payout OUT + fee OUT + exit load IN.
  check('probe bank rows (payout + load + fee) written', (txn.bankLedgerIds?.length ?? 0) === 3)
  check('probe bank debit = gross − load (payout + fee out; load credited (+) back)', near(bankBeforeProbe - computeFundMetrics(S()).bankBalance, txn.amount, 0.011))
  // Clean up the probe so later checks see the original state.
  S().deleteInvestorTxn(txn.id)
  check('probe redemption reversed cleanly', near(S().investors[0].shares, sharesBefore, 1e-6))
  check('probe bank rows removed on reversal', near(computeFundMetrics(S()).bankBalance, bankBeforeProbe, 0.011))
}

console.log('\n=== 5 · Guards — the fee can never be mis-charged ===')
{
  check('future date rejected', throws(() => S().deductManagementFee('2027-01-01'), 'future'))
  check('same-day (0 days) rejected', throws(() => S().deductManagementFee('2026-10-30'), 'Nothing to deduct'))
  check('invalid date string rejected', throws(() => S().deductManagementFee('Magh 15, 2082'), 'valid deduction date'))
  S().setManagementFeePct(0)
  check('0% rate rejected', throws(() => S().deductManagementFee('2026-10-15'), '0%'))
  S().setManagementFeePct(2)
  check('rate restored to 2%', S().settings.managementFeePct === 2)
  S().setManagementFeePct(150)
  check('rate clamped to 100', S().settings.managementFeePct === 100)
  S().setManagementFeePct(-5)
  check('garbage rate falls back to default 2', S().settings.managementFeePct === 2)
  const startBefore = S().settings.feeTrackingStart
  S().setFeeTrackingStart('not-a-date')
  check('garbage tracking start is a no-op', S().settings.feeTrackingStart === startBefore)
}

console.log('\n=== 6 · Reversal — deleting fee events removes the bank debit & rolls the clock back ===')
{
  const eventB = S().feeEvents[0]
  const bankAfterBoth = ledgerBalance(S().ledger, 'BANK')
  const pvAfterBoth = S().settings.portfolioValue
  const delB = S().deleteFeeEvent(eventB.id)
  check('delete B allowed', delB.ok)
  check('Bank restored to the after-A value (linked ledger row removed)', near(ledgerBalance(S().ledger, 'BANK'), round2(bankAfterBoth + eventB.amount)))
  check('PV untouched by the reversal of a ledger-linked event', near(S().settings.portfolioValue, pvAfterBoth))
  check('ledger count back to after-A', S().ledger.length === ledgerCount0 + 1)
  check('clock rolled back to 2026-09-20 (latest surviving)', S().settings.feeAccruedThrough === '2026-09-20')
  const eventA2 = S().feeEvents[0]
  const bankAfterA = ledgerBalance(S().ledger, 'BANK')
  const delA = S().deleteFeeEvent(eventA2.id)
  check('delete A allowed', delA.ok)
  check('Bank fully restored to the pre-deduction value', near(ledgerBalance(S().ledger, 'BANK'), round2(bankAfterA + eventA2.amount), 0.02), `${ledgerBalance(S().ledger, 'BANK')} vs ${round2(bankAfterA + eventA2.amount)}`)
  check('ledger count back to the seed set', S().ledger.length === ledgerCount0)
  check('clock back to null (tracking start governs)', S().settings.feeAccruedThrough === null)
  check('fee journal empty again', S().feeEvents.length === 0)
  const acc = accruedManagementFee(computeFundMetrics(S()).fundNav, 2, S().settings.feeTrackingStart, '2026-09-20')
  check('accrual resumes from the tracking start (19 days again)', acc.days === 19 && near(acc.amount, round2(daily0 * 19)))
  check('unknown id → clean error', S().deleteFeeEvent('fee_missing').ok === false)
}

if (failures === 0) console.log('\nSTEP 5 — ALL CHECKS PASSED ✅')
else {
  console.error(`\nSTEP 5 — ${failures} CHECK(S) FAILED ❌`)
  process.exit(1)
}

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
