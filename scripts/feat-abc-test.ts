// ============================================================================
// KGF FY 83/84 — FEATURES A/B/C regression test (bun scripts/feat-abc-test.ts)
//   A. STRICT transaction-category dropdown: exactly the 15 specified options,
//      direction pre-picks, legacy label matching, store persistence.
//   B. FEE EARNINGS tab data integrity: every deduction logged, checked and
//      balanced (amount === dailyFee × days), cumulative math, reversal.
//   C. MASS DELETE (danger zone): wipes ALL investor data, keeps fund-level
//      records, restarts UIDs, logs a warning, safe on empty state.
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
const { round2 } = await import('../src/lib/format')
const {
  LEDGER_CATEGORIES,
  CATEGORY_DEFAULT_DIRECTION,
  matchLedgerCategory,
  isLedgerCategory,
} = await import('../src/lib/types')

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
const S = () => useFundStore.getState()

console.log('\n=== A. Strict transaction-category dropdown ===')
{
  const expected = [
    'Investor Deposit',
    'Investor Withdrawal',
    'Funds Transfer',
    'Interest Income',
    'Miscellaneous Expense',
    'Miscellaneous Income',
    'Securities Purchases',
    'Securities Sales',
    'EBL Security Deposit',
    'Transaction Fees',
    'Exit Load',
    'Operating Expenses',
    'Cash Dividend',
    'Management fee',
    'Performance fee',
    'Tax Paid',
  ]
  check('exactly 16 categories', LEDGER_CATEGORIES.length === 16, `got ${LEDGER_CATEGORIES.length}`)
  check('no duplicates', new Set(LEDGER_CATEGORIES).size === LEDGER_CATEGORIES.length)
  check(
    'exact list & order per spec',
    JSON.stringify([...LEDGER_CATEGORIES]) === JSON.stringify(expected)
  )
  check(
    'every category has a default direction',
    LEDGER_CATEGORIES.every((c) => CATEGORY_DEFAULT_DIRECTION[c] === 'IN' || CATEGORY_DEFAULT_DIRECTION[c] === 'OUT')
  )
  check('Investor Deposit → IN', CATEGORY_DEFAULT_DIRECTION['Investor Deposit'] === 'IN')
  check('Investor Withdrawal → OUT', CATEGORY_DEFAULT_DIRECTION['Investor Withdrawal'] === 'OUT')
  check('Securities Purchases → OUT', CATEGORY_DEFAULT_DIRECTION['Securities Purchases'] === 'OUT')
  check('Securities Sales → IN', CATEGORY_DEFAULT_DIRECTION['Securities Sales'] === 'IN')
  check('Cash Dividend → IN', CATEGORY_DEFAULT_DIRECTION['Cash Dividend'] === 'IN')
  check('Management fee → OUT', CATEGORY_DEFAULT_DIRECTION['Management fee'] === 'OUT')
  check('Tax Paid → OUT', CATEGORY_DEFAULT_DIRECTION['Tax Paid'] === 'OUT')

  // Legacy label matching (v9 migration engine)
  check('exact match: "Investor Withdrawal"', matchLedgerCategory('Investor Withdrawal') === 'Investor Withdrawal')
  check(
    'case-insensitive: "management fee" → canonical',
    matchLedgerCategory('management fee') === 'Management fee'
  )
  check(
    'trailing-s forgiveness: "Miscellaneous Expenses"',
    matchLedgerCategory('Miscellaneous Expenses') === 'Miscellaneous Expense'
  )
  check('free text: "Starting Balance" → null', matchLedgerCategory('Starting Balance') === null)
  check('empty → null', matchLedgerCategory('') === null && matchLedgerCategory(null) === null)
  check('isLedgerCategory guard', isLedgerCategory('Cash Dividend') && !isLedgerCategory('Bogus Type'))

  // Store: addLedgerEntry keeps the strict category and mirrors the label.
  const before = S().ledger.length
  S().addLedgerEntry({
    date: '2026-08-01',
    account: 'BANK',
    direction: 'IN',
    label: 'Interest Income',
    category: 'Interest Income',
    amount: 123.45,
  })
  const added = S().ledger[0]
  check('store keeps the strict category', added.category === 'Interest Income')
  check('label mirrors the category', added.label === 'Interest Income')
  check('entry id minted', Boolean(added.id) && S().ledger.length === before + 1)

  // Garbage category downgraded at the store boundary.
  S().addLedgerEntry({
    date: '2026-08-02',
    account: 'BANK',
    direction: 'OUT',
    label: 'Securities Purchases',
    category: 'HACKED TYPE' as never, // deliberate garbage — the store must downgrade it
    amount: 10,
  })
  const guarded = S().ledger[0]
  check('garbage category downgraded to label match', guarded.category === 'Securities Purchases')

  // Ledger CRUD still wired: add + delete visible actions.
  const victimId = S().ledger[0].id
  S().deleteLedgerEntry(victimId)
  check('delete removes exactly one row', S().ledger.length === before + 1)
}

console.log('\n=== B. Fee Earnings — checked and balanced ledger ===')
{
  // Deterministic fee setup on the seeded fund.
  S().setManagementFeePct(2)
  S().setFeeTrackingStart('2026-08-01')
  const navBefore = computeFundMetrics(S()).fundNav
  check('seed fund NAV positive', navBefore > 0, `got ${navBefore}`)
  const daily = round2((navBefore * 0.02) / 365)

  const ev1 = S().deductManagementFee('2026-08-11')
  check('event 1 amount = dailyFee × 10d', ev1.amount === round2(ev1.dailyFee * 10), `${ev1.amount} vs ${round2(ev1.dailyFee * 10)}`)
  check('event 1 daily fee matches formula', ev1.dailyFee === daily, `${ev1.dailyFee} vs ${daily}`)
  check('event 1 NAV snapshot', ev1.navAtFee === navBefore)

  const ev2 = S().deductManagementFee('2026-08-21')
  check('event 2 runs from the new clock', ev2.amount === round2(ev2.dailyFee * 10))

  const total = round2(ev1.amount + ev2.amount)
  const s = S()
  const recordedTotal = round2(s.feeEvents.reduce((a, e) => a + round2(e.amount), 0))
  const recomputedTotal = round2(s.feeEvents.reduce((a, e) => a + round2(round2(e.dailyFee * e.days)), 0))
  check('recorded total = Σ amounts', recordedTotal === total)
  check('recomputed total = recorded (BALANCED)', Math.abs(recordedTotal - recomputedTotal) < 0.005)
  check('exactly 2 events logged', s.feeEvents.length === 2)

  // Cumulative column math (the module's running total).
  const chrono = [...s.feeEvents].sort((a, b) => a.date.localeCompare(b.date))
  const cum1 = round2(chrono[0].amount)
  const cum2 = round2(cum1 + chrono[1].amount)
  check('cumulative carries forward', cum2 === recordedTotal, `${cum2} vs ${recordedTotal}`)

  // ISSUE 1 semantics: the deduction debited the BANK (via the linked
  // "Management fee" ledger row); PV was never touched. Reversal removes
  // exactly that ledger row, so the bank balance comes back.
  const bankAfterBoth = ledgerBalance(S().ledger, 'BANK')
  const linkedRows = S().ledger.filter((l) => l.category === 'Management fee').length
  check('both deductions wrote a Management fee ledger row', linkedRows === 2, `got ${linkedRows}`)
  S().deleteFeeEvent(ev2.id)
  const s2 = S()
  check('reversal credits the bank back exactly', ledgerBalance(s2.ledger, 'BANK') === round2(bankAfterBoth + ev2.amount))
  check('reversal removed the linked ledger row', S().ledger.filter((l) => l.category === 'Management fee').length === 1)
  const recordedAfter = round2(s2.feeEvents.reduce((a, e) => a + round2(e.amount), 0))
  check('ledger total updates after reversal', recordedAfter === ev1.amount)
  check(
    'still balanced after reversal',
    Math.abs(recordedAfter - round2(s2.feeEvents.reduce((a, e) => a + round2(round2(e.dailyFee * e.days)), 0))) < 0.005
  )
  // Clean up event 1 too so part C starts clean.
  S().deleteFeeEvent(ev1.id)
}

console.log('\n=== C. Mass Delete investor data (Danger Zone) ===')
{
  const s0 = S()
  const invCount = s0.investors.length
  const txnCount = s0.txns.length
  const tradeCount = s0.trades.length
  const ledgerCount = s0.ledger.length
  check('seed has investors to wipe', invCount > 0 && txnCount > 0)

  // Add a money request + support ticket so the wipe covers the queues too.
  const someInvestor = s0.investors[0]
  S().submitFundRequest({ investorId: someInvestor.id, type: 'ADD_MONEY', amount: 500 })
  S().submitSupportTicket({ investorId: someInvestor.id, subject: 'Test ticket', message: 'Please check my statement.' })
  const withQueues = S()
  check('queue counts before wipe', withQueues.fundRequests.length === 1 && withQueues.supportTickets.length === 1)

  const pvBefore = withQueues.settings.portfolioValue
  const removed = S().massDeleteInvestorData()
  const s1 = S()
  check('returns investor count', removed.investors === invCount, `got ${removed.investors}`)
  check('returns txn count', removed.txns === txnCount, `got ${removed.txns}`)
  check('returns request count', removed.requests === 1)
  check('returns ticket count', removed.tickets === 1)
  check('investors wiped', s1.investors.length === 0)
  check('money history wiped', s1.txns.length === 0)
  check('requests wiped', s1.fundRequests.length === 0)
  check('tickets wiped', s1.supportTickets.length === 0)
  check('UID counter restarted at 1', s1.settings.nextUidNumber === 1)
  check('trades KEPT (fund-level)', s1.trades.length === tradeCount)
  check('ledger KEPT (fund-level)', s1.ledger.length === ledgerCount)
  check('PV untouched (fund-level)', s1.settings.portfolioValue === pvBefore)
  check(
    'warning logged to System Log',
    s1.systemLogs.some((l) => l.action === 'INVESTOR_DATA_MASS_DELETE' && l.severity === 'warning')
  )

  // Mass delete on an empty system: no-op counts, no second warning.
  // (Must run BEFORE re-adding a fresh investor, otherwise the system is
  // not empty and the wipe legitimately removes that row again.)
  const logsBefore = S().systemLogs.length
  const empty = S().massDeleteInvestorData()
  check('empty wipe returns zeros', empty.investors === 0 && empty.txns === 0 && empty.requests === 0 && empty.tickets === 0)
  check('no empty-wipe log entry', S().systemLogs.length === logsBefore)

  // Fresh investor re-issues KGF-001 (counter restart works end-to-end).
  const again = S().addInvestor(
    { name: 'Fresh Start', entryDate: '2026-09-01', investmentAmount: 1000, entryNav: 10 },
    { liveEntry: false }
  )
  check('new investor re-issues KGF-001', again.investor.kgfUid === 'KGF-001')
}

console.log('\n────────────────────────────────────')
if (failures === 0) {
  console.log('✅ FEATURES A/B/C — ALL CHECKS PASSED')
} else {
  console.error(`❌ ${failures} check(s) FAILED`)
  process.exit(1)
}

// Make this file an ES module so tsc scopes its top-level declarations
// (avoids the cross-script global collisions the older step-*.ts files have).
export {}
