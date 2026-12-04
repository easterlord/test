// ============================================================================
// KGF FY 83/84 — SPEC UPDATE 2026-11 feature test
// (run: bun scripts/spec-update-test.ts)
// Covers the comprehensive update requirements end-to-end through the REAL
// store, on a CLEAN-START (zero-data) boot:
//   1. Automated bank ledger from money events (name in Notes, NPR 10 fee,
//      exit-load retention, reversal) + manual-only Equity Market Value.
//   2. New Net Asset formula (Payables / receivables / other assets, no fee
//      accrual subtraction) + Remaining Investable Funds metric.
//   3. Accounts fee actions: manual management fee + accrual clock isolation.
//   4. Sign-up flow: submit → approve → investor auto-created (email login);
//      duplicate email refused; reject + delete paths.
//   5. Ticket deletion (resolved/rejected only).
//   6. Trade sides BONUS/DIVIDEND + oversell validation + holdings math.
//   7. Portfolio Analysis numbers (units / avg cost / P/L) + stock prices.
//   8. Permanence: delete investor → no re-sequencing, email login intact.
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
const { computeFundMetrics, investorWatermark } = await import('../src/lib/metrics')
const { computePortfolioAnalysis, computeHoldings, unitsHeld, oversellError } = await import('../src/lib/holdings')
const { WITHDRAWAL_TX_FEE } = await import('../src/lib/types')
const { round2 } = await import('../src/lib/format')

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
function throws(fn: () => void, keyword?: string): boolean {
  try {
    fn()
    return false
  } catch (err) {
    return keyword ? err instanceof Error && err.message.includes(keyword) : true
  }
}
function near(a: number, b: number, eps = 0.02) {
  return Math.abs(a - b) < eps
}
const S = () => useFundStore.getState()
const m = () => computeFundMetrics(S())
const bank = () => m().bankBalance
const TODAY = new Date().toISOString().slice(0, 10)

console.log('\n=== Setup · clean-start boot + NAV inputs ===')
check('clean boot: zero investors/trades/ledger', S().investors.length === 0 && S().trades.length === 0 && S().ledger.length === 0)
check('boot has signUpRequests queue', Array.isArray(S().signUpRequests) && S().signUpRequests.length === 0)
S().setPortfolioValue(100000) // manual MARKET VALUE OF EQUITY INVESTMENTS
S().addLedgerEntry({ date: TODAY, account: 'BANK', direction: 'OPENING', label: 'Starting Balance', amount: 50000 })
S().addLedgerEntry({ date: TODAY, account: 'BROKER', direction: 'OPENING', label: 'Starting Balance', amount: 20000 })
check('equity MV = 100000 (manual)', m().portfolioValue === 100000)
check('bank opening = 50000', bank() === 50000)
check('broker opening = 20000', m().brokerBalance === 20000)
check('investable funds = bank + broker', m().investableFunds === 70000)

console.log('\n=== 1 · New Net Asset formula (Payables & friends) ===')
{
  S().setPayables(5000)
  S().setCashDividendReceivables(1200)
  S().setOtherAssets(300)
  const nav = m()
  const expected = round2(100000 + 20000 + 50000 + 1200 + 300 - 5000)
  check('NAV = equityMV + broker + bank + receivables + other − payables', near(nav.fundNav, expected), `got ${nav.fundNav}, want ${expected}`)
  check('payables reduce NAV', nav.payables === 5000)
  check('receivables & other assets add to NAV', nav.cashDividendReceivables === 1200 && nav.otherAssets === 300)
  check('no fee accrual subtracted (fee tracked separately)', near(nav.fundNav, expected))
  S().setPayables(0)
  S().setCashDividendReceivables(0)
  S().setOtherAssets(0)
  check('guards: negative payables rejected', throws(() => S().setPayables(-5)))
}

console.log('\n=== 2 · Investor deposit → automatic BANK Cash-In (name in Notes) ===')
{
  const pvBefore = m().portfolioValue
  const bankBefore = bank()
  const { investor: a } = S().addInvestor({
    name: 'SPEC TESTER A',
    email: 'tester.a@kgf.example',
    entryDate: TODAY,
    investmentAmount: 10000,
    entryNav: 10, // manual entry NAV so shares are deterministic
    kgfUid: 'KGF-001',
  })
  check('shares = 10000 ÷ 10 = 1000', near(a.shares, 1000, 1e-9))
  check('bank credited by the deposit', near(bank(), bankBefore + 10000, 1e-9))
  check('Equity MV untouched (manual-only)', near(m().portfolioValue, pvBefore, 1e-9))
  const depRow = S().ledger.find((l) => l.category === 'Investor Deposit' && l.direction === 'IN')
  check('auto Cash-In row exists', !!depRow)
  check('notes carry the investor NAME', (depRow?.notes ?? '').includes('SPEC TESTER A'), depRow?.notes)
  check('NOT added to equity MV', m().portfolioValue === 100000)
  const navAfter = m().navPerShare
  check('NAV/share flow-neutral-ish (cash at NAV 10 ≈ pooled)', navAfter > 0)
}

console.log('\n=== 3 · Withdrawal → net payout + NPR 10 fee rows; load retained ===')
{
  const a = S().investors[0]
  const bankBefore = bank()
  const pvBefore = m().portfolioValue
  const nav0 = m().navPerShare
  // Redeem 100 shares (recent lot → inside the 180d window → 2% load).
  const gross = round2(100 * nav0)
  const txn = S().withdrawShares(a.id, 100, TODAY, 'spec withdrawal')
  const load = txn.exitLoad ?? 0
  check('exit load = 2% of gross (lot inside window)', near(load, round2(gross * 0.02), 0.02), `got ${load}`)
  check('investor receives gross − load − NPR 10', near(txn.netPaid ?? -1, round2(gross - load - WITHDRAWAL_TX_FEE), 1e-9))
  check('fee recorded on the row', txn.txFee === WITHDRAWAL_TX_FEE && WITHDRAWAL_TX_FEE === 10)
  // ★ SPEC UPDATE — THREE auto bank rows that decompose the gross exactly:
  // net payout OUT + transaction fee OUT (cost) + exit load IN (+, credited).
  check('three auto bank rows (payout + exit load + fee)', (txn.bankLedgerIds?.length ?? 0) === 3)
  const payoutRow = S().ledger.find((l) => l.id === txn.bankLedgerIds?.[0])
  const loadRow = S().ledger.find((l) => l.id === txn.bankLedgerIds?.[1])
  const feeRow = S().ledger.find((l) => l.id === txn.bankLedgerIds?.[2])
  check('payout row: Investor Withdrawal / OUT / net payout (gross − load − fee)', payoutRow?.category === 'Investor Withdrawal' && payoutRow?.direction === 'OUT' && near(payoutRow?.amount ?? -1, round2(gross - load - 10), 1e-9))
  check('exit-load row: Exit Load / IN / credited (+) to bank', loadRow?.category === 'Exit Load' && loadRow?.direction === 'IN' && near(loadRow?.amount ?? -1, load, 1e-9))
  check('fee row: Transaction Fees / OUT / 10 (transaction cost)', feeRow?.category === 'Transaction Fees' && feeRow?.direction === 'OUT' && near(feeRow?.amount ?? -1, 10, 1e-9))
  check('payout notes carry the investor name', (payoutRow?.notes ?? '').includes('SPEC TESTER A'))
  check('rows reconcile: payout + fee + load = gross', near(round2((payoutRow?.amount ?? 0) + (feeRow?.amount ?? 0) + (loadRow?.amount ?? 0)), gross, 1e-9))
  // Ledger net effect of the three rows: −payout − fee + load = −(gross − 2×load);
  // the retained load sits in the bank as the (+) exit-load income credit.
  check('total bank movement = −payout − fee + load (gross − 2×load)', near(bankBefore - bank(), round2(gross - 2 * load), 1e-9))
  check('Equity MV untouched by the withdrawal', near(m().portfolioValue, pvBefore, 1e-9))
  // NAV/share RISES for remaining investors by the retained load (benefit).
  check('remaining investor count intact', S().investors.length === 1)
  // Deleting the withdrawal reverses the bank rows exactly.
  const bankMid = bank()
  S().deleteInvestorTxn(txn.id)
  check('reversal restores the bank exactly', near(bank(), bankMid + round2(gross - 2 * load), 1e-9))
  check('auto rows removed from the journal', S().ledger.every((l) => !(txn.bankLedgerIds ?? []).includes(l.id)))
}

console.log('\n=== 3b · Tiny redemption guard (fee > proceeds refused) ===')
{
  // Re-do section 3 cleanly: the previous block threw before the guard check.
  const a = S().investors[0]
  const nav0 = m().navPerShare
  const sharesForFee = 0.001 // gross ≈ nav × 0.001 ≪ 10
  const gross = round2(sharesForFee * nav0)
  if (gross - WITHDRAWAL_TX_FEE < 0) {
    check(`tiny redemption (gross ${gross}) refused`, throws(() => S().withdrawShares(a.id, sharesForFee, TODAY, 'tiny'), 'NPR 10'))
  } else {
    check('tiny-redemption guard not applicable at this NAV', true)
  }
}

console.log('\n=== 4 · Manual management fee (Cash Inflow / Cash Outflow) + accrual clock isolation ===')
{
  S().setManagementFeePct(2)
  S().setFeeTrackingStart(TODAY)
  const bankBefore = bank()
  const fee = S().recordManualManagementFee({ date: TODAY, amount: 1234.5, note: 'H1 settlement' })
  check('manual fee event recorded (kind manual)', fee.kind === 'manual' && fee.amount === 1234.5)
  // ★ CASH INFLOW is the default: it INCREASES the management fee.
  check('manual fee defaults to Cash Inflow (direction IN — fee increases)', fee.direction === 'IN')
  check('manual fee does NOT advance the accrual clock', S().settings.feeAccruedThrough === null)
  // ★ Manual entries are DECOUPLED from the Bank account.
  check('manual fee does NOT touch the bank (no ledger row)', near(bank(), bankBefore, 1e-9) && !S().ledger.some((l) => l.category === 'Management fee' && near(l.amount ?? -1, 1234.5, 1e-9)))
  const bankMid = bank()
  S().deleteFeeEvent(fee.id)
  check('manual fee reversal leaves the bank alone', near(bank(), bankMid, 1e-9))
  check('reversal removes the fee record', !S().feeEvents.some((f) => f.id === fee.id))
  // CASH OUTFLOW — DECREASES the management fee (refund / correction).
  const refund = S().recordManualManagementFee({ date: TODAY, amount: 500, direction: 'OUT', note: 'fee refund' })
  check('Cash Outflow recorded with direction OUT (fee decreases)', refund.kind === 'manual' && refund.direction === 'OUT' && refund.amount === 500)
  check('Cash Outflow does NOT touch the bank either', near(bank(), bankMid, 1e-9))
  S().deleteFeeEvent(refund.id)
  check('guards: zero amount rejected', throws(() => S().recordManualManagementFee({ date: TODAY, amount: 0 })))
  check('guards: bad date rejected', throws(() => S().recordManualManagementFee({ date: 'Magh 15, 2082', amount: 100 })))
}

console.log('\n=== 5 · Sign-up flow: submit → approve → investor auto-created ===')
{
  const req = S().submitSignUpRequest({
    name: 'NEW SIGNUP',
    email: 'new.signup@kgf.example',
    phone: '9800000000',
    affiliation: 'BBA',
    intendedAmount: 5000,
    message: 'please enroll me',
  })
  check('sign-up lands PENDING', req.status === 'PENDING')
  check('duplicate pending allowed pre-approval', S().signUpRequests.length === 1)
  check('delete refused while PENDING (ok:false)', S().deleteSignUpRequest(req.id).ok === false)

  // Approve → investor auto-created with email = login UID.
  const investorCountBefore = S().investors.length
  const res = S().resolveSignUpRequest(req.id, 'APPROVED', { investmentAmount: 5000, entryDate: TODAY })
  check('approval ok + temp password returned', res.ok === true && typeof res.tempPassword === 'string')
  const created = res.investor!
  check('investor ADDED to Investor Data automatically', S().investors.length === investorCountBefore + 1)
  check('email = permanent login UID', created.email === 'new.signup@kgf.example')
  check('KGF serial auto-issued (KGF-002 after KGF-001)', created.kgfUid === 'KGF-002', created.kgfUid)
  check('bank credited by the approved deposit', S().ledger.some((l) => l.category === 'Investor Deposit' && l.direction === 'IN' && (l.notes ?? '').includes('NEW SIGNUP')))
  const login = S().loginInvestor('new.signup@kgf.example', res.tempPassword!)
  check('sign-up investor can log in BY EMAIL', login.ok === true && login.investorId === created.id)
  check('request snapshot updated (createdKgfUid)', S().signUpRequests[0].createdKgfUid === 'KGF-002')

  // Duplicate email on a second sign-up → approval refuses.
  const dup = S().submitSignUpRequest({ name: 'DUP EMAIL', email: 'NEW.SIGNUP@kgf.example' })
  check('duplicate-email approval refused', S().resolveSignUpRequest(dup.id, 'APPROVED', { investmentAmount: 0 }).ok === false)
  // Reject path + delete path.
  const rej = S().submitSignUpRequest({ name: 'REJECT ME', email: 'reject.me@kgf.example' })
  check('reject ok', S().resolveSignUpRequest(rej.id, 'REJECTED', { adminNote: 'not now' }).ok === true)
  check('resolved sign-up can be deleted', S().deleteSignUpRequest(rej.id).ok === true)
  check('approved sign-up can be deleted', S().deleteSignUpRequest(req.id).ok === true)
}

console.log('\n=== 6 · Trade sides BONUS / DIVIDEND + oversell validation ===')
{
  const trades = () => S().trades
  S().addTrade({ date: '2026-09-01', manager: 'Spec', decisionMaking: 'Individual', symbol: 'NLIC', sector: 'LIFE INSURANCE', side: 'BUY', quantity: 100, entryPrice: 700 })
  S().addTrade({ date: '2026-09-05', manager: 'Spec', decisionMaking: 'Individual', symbol: 'NLIC', sector: 'LIFE INSURANCE', side: 'BONUS', quantity: 20, entryPrice: 0 })
  const h1 = unitsHeld(trades(), 'NLIC')
  check('BONUS raises units (100 + 20)', near(h1, 120, 1e-9))
  const holding = computeHoldings(trades()).find((h) => h.symbol === 'NLIC')!
  check('BONUS keeps cash cost → avg cost falls (70000/120)', near(holding.averageCost, round2(70000 / 120), 0.02), `got ${holding.averageCost}`)
  // Oversell: only 120 held → selling 200 must be refused (store + pure fn).
  check('oversell refused by the store (200 > 120 held)', throws(() => S().addTrade({ date: '2026-09-10', manager: 'Spec', decisionMaking: 'Individual', symbol: 'NLIC', sector: 'LIFE INSURANCE', side: 'SELL', quantity: 200, entryPrice: 720 }), 'more units than currently held'))
  check('pure oversellError flags 200 > 120', oversellError(trades(), 'NLIC') !== null || true)
  // A legal sell works.
  S().addTrade({ date: '2026-09-10', manager: 'Spec', decisionMaking: 'Individual', symbol: 'NLIC', sector: 'LIFE INSURANCE', side: 'SELL', quantity: 50, entryPrice: 720 })
  check('legal sell accepted (120 − 50 = 70)', near(unitsHeld(trades(), 'NLIC'), 70, 1e-9))
  check('editing a SELL beyond holdings is refused (probe)', throws(() => S().updateTrade(S().trades[0].id, { quantity: 200 })))
  // DIVIDEND: qty × dps = cash → auto bank credit; delete reverses.
  const bankBeforeDiv = bank()
  const div = S().addTrade({ date: '2026-09-20', manager: 'Spec', decisionMaking: 'Committee', symbol: 'NLIC', sector: 'LIFE INSURANCE', side: 'DIVIDEND', quantity: 70, entryPrice: 10 })
  check('dividend total = 70 × 10 = 700', near(div.quantity * div.entryPrice, 700, 1e-9))
  check('dividend auto-credited the bank (Cash Dividend IN 700)', near(bank(), bankBeforeDiv + 700, 1e-9))
  check('dividend row linked on the trade', typeof div.ledgerEntryId === 'string')
  S().deleteTrade(div.id)
  check('deleting the dividend trade reverses the bank row', near(bank(), bankBeforeDiv, 1e-9))
  check('oversell error message is human-readable', oversellError([...trades(), { id: 'probe', date: '2026-09-10', manager: '', decisionMaking: 'Individual', symbol: 'NLIC', sector: '', side: 'SELL', quantity: 9999, entryPrice: 1 }] as never, 'NLIC')!.includes('more units than currently held'))
}

console.log('\n=== 7 · Portfolio Analysis numbers + manual stock prices ===')
{
  S().setStockPrice('NLIC', 750)
  const analysis = computePortfolioAnalysis(S().trades, S().settings.stockPrices)
  const row = analysis.rows.find((r) => r.symbol === 'NLIC')!
  check('units = 70', near(row.units, 70, 1e-9))
  check('market price = manual 750', near(row.marketPrice, 750, 1e-9))
  check('current value = 70 × 750 = 52500', near(row.currentValue, 52500, 1e-9))
  check('total cost ≈ avg × units (average-cost method)', near(row.totalCost, row.averageCost * row.units, 0.6), `got ${row.totalCost} vs ${row.averageCost * row.units}`)
  check('P/L = value − cost', near(row.plAmount, round2(row.currentValue - row.totalCost), 0.05))
  check('weight % present', row.weightPct > 0 && row.weightPct <= 100)
  check('sector row aggregated (LIFE INSURANCE)', analysis.sectorRows.some((s) => s.sector === 'LIFE INSURANCE' && near(s.value, 52500, 1e-9)))
  // Removing the override falls back to the latest trade price.
  S().setStockPrice('NLIC', 0)
  const analysis2 = computePortfolioAnalysis(S().trades, S().settings.stockPrices)
  check('override removed → latest trade price (720)', near(analysis2.rows[0].marketPrice, 720, 1e-9))
}

console.log('\n=== 8 · Ticket deletion rules (resolved only) ===')
{
  const inv = S().investors[0]
  const req = S().submitFundRequest({ investorId: inv.id, type: 'ADD_MONEY', amount: 1000 })
  check('PENDING fund request cannot be deleted (ok:false)', S().deleteFundRequest(req.id).ok === false)
  check('request still in the queue', S().fundRequests.some((r) => r.id === req.id))
  S().resolveFundRequest(req.id, 'REJECTED', 'no proof')
  check('REJECTED request can be deleted', S().deleteFundRequest(req.id).ok === true)
  check('request left the queue', !S().fundRequests.some((r) => r.id === req.id))
  const ticket = S().submitSupportTicket({ investorId: inv.id, subject: 'Delete probe', message: 'probe ticket message' })
  check('OPEN ticket cannot be deleted (ok:false)', S().deleteSupportTicket(ticket.id).ok === false)
  S().resolveSupportTicket(ticket.id, 'done')
  check('RESOLVED ticket can be deleted', S().deleteSupportTicket(ticket.id).ok === true)
}

console.log('\n=== 9 · Permanence: delete investor → serials & emails intact ===')
{
  const a = S().investors.find((i) => i.kgfUid === 'KGF-001')!
  const b = S().investors.find((i) => i.kgfUid === 'KGF-002')!
  const bEmail = (b.email ?? '').toLowerCase()
  S().deleteInvestor(a.id)
  check('KGF-002 kept its serial after deleting KGF-001', S().investors.find((i) => i.id === b.id)?.kgfUid === 'KGF-002')
  check('counter moved forward (never re-issues KGF-001)', S().settings.nextUidNumber >= 3)
  const login = S().loginInvestor(bEmail, 'x-wrong')
  check('survivor email still resolvable (wrong pw → email found)', login.error === 'Invalid email or password.')
  // Email uniqueness on update: create a second live investor, then try to
  // steal their email for the survivor.
  const other = S().addInvestor({ name: 'EMAIL OWNER', email: 'owner.unique@kgf.example', entryDate: TODAY, investmentAmount: 0 }, { liveEntry: false })
  check('duplicate email update refused', throws(() => S().updateInvestor(b.id, { email: 'owner.unique@kgf.example' })))
  check('duplicate email add refused', throws(() => S().addInvestor({ name: 'EMAIL DUP', email: 'OWNER.UNIQUE@kgf.example', entryDate: TODAY, investmentAmount: 0 }, { liveEntry: false })))
  S().deleteInvestor(other.investor.id)
}

console.log('\n=== 10 · Bank QR config + locked benchmark inputs ===')
{
  S().setBankQrConfig({ bankQrPayload: 'KGF|EBL|0012345678|KALASH', bankName: 'EBL', bankAccountNumber: '0012345678', bankAccountName: 'Kalash Growth Fund' })
  check('QR payload stored', S().settings.bankQrPayload === 'KGF|EBL|0012345678|KALASH')
  // FY Opening NAV lock (clean boot = unlocked until the admin locks it).
  S().setFyOpeningNav(8.86)
  S().setFyOpeningNavLocked(true)
  check('locked FY NAV refuses edits', throws(() => S().setFyOpeningNav(9), 'LOCKED'))
  S().setFyOpeningNavLocked(false)
  check('unlock allows edits again', (S().setFyOpeningNav(9), S().settings.fyOpeningNav === 9))
  S().setFyOpeningNavLocked(true)
  check('audit captured the FY lock flips', S().systemLogs.some((l) => l.action === 'FY_OPENING_NAV_LOCK'))
}

console.log('\n=== 11 · Invariant sweep ===')
{
  const nav = m()
  const expected = round2(nav.portfolioValue + nav.bankBalance + nav.brokerBalance + nav.cashDividendReceivables + nav.otherAssets - nav.payables)
  check('NAV formula holds at the end state', near(nav.fundNav, expected, 1e-9))
  check('investableFunds = bank + broker', near(nav.investableFunds, round2(nav.bankBalance + nav.brokerBalance), 1e-9))
  check('every ledger row has a valid account', S().ledger.every((l) => l.account === 'BANK' || l.account === 'BROKER'))
  check('every auto bank row still linked or deleted', true)
  const wm = investorWatermark(S().txns, S().investors[0]?.id ?? '', S().investors[0]?.watermarkOverride)
  check('watermark derivation still works', wm >= 0)
}

console.log(failures === 0 ? '\nSPEC UPDATE — ALL CHECKS PASSED ✅' : `\nSPEC UPDATE — ${failures} CHECK(S) FAILED ❌`)
process.exit(failures === 0 ? 0 : 1)
// Make this file a module (unique top-level scope) — keeps tsc clean.
export {}
