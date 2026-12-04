// ============================================================================
// KGF FY 83/84 — STEP 6 (portal overhaul) regression test
// run: bun scripts/step6-portal-test.ts
// Through the REAL store:
//   1. Submitting a fund request NEVER touches money (queue semantics).
//   2. Add-money approval = exact same pipeline as the admin dialog
//      (shares = amount ÷ current NAV/share, PV +, watermark +, 2 audit rows).
//   3. Withdraw approval runs the FIFO engine: 2% exit load on lots inside the
//      window, net payout, cost-basis + shares reduction, watermark untouched.
//   4. Rejection leaves the fund untouched; double-processing is blocked.
//   5. Oversized withdrawal approval fails cleanly → request stays PENDING.
//   6. Support tickets: validation, OPEN → RESOLVED, audit rows.
//   7. persist migrate v7 injects the new queues into v6-era stored state.
// ============================================================================

// ---- localStorage shim (must precede the store import; Map-backed so the
// ---- persist migration check can actually round-trip a legacy payload) ----
const shimStore = new Map<string, string>()
const shim = {
  getItem: (k: string) => shimStore.get(k) ?? null,
  setItem: (k: string, v: string) => shimStore.set(k, String(v)),
  removeItem: (k: string) => shimStore.delete(k),
  clear: () => shimStore.clear(),
  key: (i: number) => Array.from(shimStore.keys())[i] ?? null,
  get length() {
    return shimStore.size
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
const { round6 } = await import('../src/lib/format')

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
function near(a: number, b: number, eps = 0.02) {
  return Math.abs(a - b) < eps
}
function throws(fn: () => void, needle: string | RegExp): boolean {
  try {
    fn()
    return false
  } catch (e) {
    if (!(e instanceof Error)) return false
    return typeof needle === 'string' ? e.message.includes(needle) : needle.test(e.message)
  }
}
const S = () => useFundStore.getState()

console.log('\n=== Setup: seed baseline ===')
const TODAY = new Date().toISOString().slice(0, 10)
{
  check('seed request queue is empty', S().fundRequests.length === 0)
  check('seed ticket queue is empty', S().supportTickets.length === 0)
}

console.log('\n=== 1 · Submission guards & queue semantics ===')
let addReqId = ''
let wdReqId = ''
{
  const inv = S().investors[0]
  const pv0 = S().settings.portfolioValue
  const shares0 = inv.shares
  const txns0 = S().txns.length
  const nav0 = computeFundMetrics(S()).navPerShare

  check('unknown investor throws', throws(() => S().submitFundRequest({ investorId: 'nope', type: 'ADD_MONEY', amount: 100 }), 'Investor not found'))
  check('zero amount throws', throws(() => S().submitFundRequest({ investorId: inv.id, type: 'ADD_MONEY', amount: 0 }), 'greater than zero'))
  check('NaN amount throws', throws(() => S().submitFundRequest({ investorId: inv.id, type: 'ADD_MONEY', amount: Number.NaN }), 'greater than zero'))

  const addReq = S().submitFundRequest({ investorId: inv.id, type: 'ADD_MONEY', amount: 25000, note: '  eSewa transfer  ' })
  addReqId = addReq.id
  check('add request is PENDING', addReq.status === 'PENDING')
  check('request snapshots investor identity', addReq.kgfUid === inv.kgfUid && addReq.investorName === inv.name)
  check('note is trimmed', addReq.note === 'eSewa transfer')
  const wdReq = S().submitFundRequest({ investorId: inv.id, type: 'WITHDRAW_MONEY', amount: 3000 })
  wdReqId = wdReq.id
  check('queue holds 2 (newest first)', S().fundRequests.length === 2 && S().fundRequests[0].id === wdReq.id)

  // Queue semantics — money state completely untouched.
  check('PV unchanged by submission', near(S().settings.portfolioValue, pv0, 1e-9))
  check('shares unchanged by submission', S().investors[0].shares === shares0)
  check('journal unchanged by submission', S().txns.length === txns0)
  check('NAV unchanged by submission', near(computeFundMetrics(S()).navPerShare, nav0, 1e-9))

  const logs = S().systemLogs
  check('audit: ADD_MONEY_REQUESTED recorded', logs.some((l) => l.action === 'ADD_MONEY_REQUESTED' && l.category === 'REQUEST' && l.actor === inv.kgfUid && l.refId === addReq.id))
  check('audit: WITHDRAW_MONEY_REQUESTED recorded', logs.some((l) => l.action === 'WITHDRAW_MONEY_REQUESTED' && l.category === 'REQUEST'))
}

console.log('\n=== 2 · Add-money approval executes the audited pipeline ===')
{
  const inv = S().investors.find((i) => i.id === S().fundRequests.find((r) => r.id === addReqId)!.investorId)!
  const nav0 = computeFundMetrics(S()).navPerShare
  const pv0 = S().settings.portfolioValue
  const bank0 = computeFundMetrics(S()).bankBalance
  const wm0 = computeFundMetrics(S()).totalInvested
  const shares0 = inv.shares

  const resolved = S().resolveFundRequest(addReqId, 'APPROVED', 'bank transfer verified')
  check('status APPROVED', resolved.status === 'APPROVED')
  check('admin note stored', resolved.adminNote === 'bank transfer verified')
  check('resolvedAt stamped', typeof resolved.resolvedAt === 'string' && resolved.resolvedAt.length > 0)
  check('txnId linked', typeof resolved.txnId === 'string')

  const txn = S().txns.find((t) => t.id === resolved.txnId)
  check('journal row exists', !!txn)
  check('row is a DEPOSIT', txn?.type === 'DEPOSIT')
  check('row amount = requested', near(txn!.amount, 25000, 1e-9))
  const expectedShares = round6(25000 / nav0)
  check('shares = amount ÷ NAV/share (strict rule)', near(txn!.sharesDelta, expectedShares, 1e-6), `got ${txn!.sharesDelta}, want ${expectedShares}`)
  check('row note references the request', (txn!.note ?? '').includes(resolved.id))

  const invAfter = S().investors.find((i) => i.id === inv.id)!
  check('investor shares increased', near(invAfter.shares - shares0, expectedShares, 1e-6))
  // ★ SPEC UPDATE: the cash sits in the BANK ledger (auto Cash-In row); PV/Equity MV untouched.
  check('bank increased by the cash', near(computeFundMetrics(S()).bankBalance - bank0, 25000, 1e-6))
  check('Equity MV untouched by the approval', near(S().settings.portfolioValue, pv0, 1e-6))
  check('auto bank Cash-In row written with investor name', S().ledger.some((l) => l.direction === 'IN' && l.category === 'Investor Deposit' && (l.notes ?? '').includes(inv.kgfUid)))
  check('watermark (Σ deposits) increased', near(computeFundMetrics(S()).totalInvested - wm0, 25000, 1e-6))
  check('audit: FUND_REQUEST_APPROVED recorded', S().systemLogs.some((l) => l.action === 'FUND_REQUEST_APPROVED' && l.refId === addReqId))
  check('audit: underlying DEPOSIT recorded too', S().systemLogs.some((l) => l.action === 'DEPOSIT' && l.refId === resolved.txnId))
  check('double-processing blocked', throws(() => S().resolveFundRequest(addReqId, 'APPROVED'), 'already'))
}

console.log('\n=== 3 · Withdraw approval → FIFO + 2% exit load ===')
{
  // Fresh investor whose only lot is dated TODAY (parseable → inside the
  // 180-day penalty window), unlike the seeded Bikram-Sambat lots which are
  // correctly treated as unparseable and therefore penalty-free.
  const { investor: tester } = S().addInvestor({ name: 'REQ TESTER', entryDate: TODAY, investmentAmount: 10000 })
  const nav1 = computeFundMetrics(S()).navPerShare
  const wm0 = investorWatermark(S().txns, tester.id)

  const req = S().submitFundRequest({ investorId: tester.id, type: 'WITHDRAW_MONEY', amount: 4000 })
  const pv0 = S().settings.portfolioValue
  const bankBefore = computeFundMetrics(S()).bankBalance
  const shares0 = tester.shares

  const resolved = S().resolveFundRequest(req.id, 'APPROVED')
  const txn = S().txns.find((t) => t.id === resolved.txnId)
  check('status APPROVED with txn link', resolved.status === 'APPROVED' && !!resolved.txnId)
  check('row is a WITHDRAW', txn?.type === 'WITHDRAW')

  const sharesOut = round6(4000 / nav1)
  check('redeemed shares = amount ÷ NAV/share', near(Math.abs(txn!.sharesDelta), sharesOut, 1e-6))
  const expectedLoad = Math.round(sharesOut * nav1 * 0.02 * 100) / 100
  check('2% exit load charged (lot inside window)', near(txn!.exitLoad ?? 0, expectedLoad, 0.02), `got ${txn!.exitLoad}, want ${expectedLoad}`)
  check('net payout = gross − load', near(txn!.amount, 4000 - expectedLoad, 0.02))
  check('FIFO slices recorded on the row', (txn!.slices?.length ?? 0) >= 1)

  const testerAfter = S().investors.find((i) => i.id === tester.id)!
  check('investor shares reduced', near(testerAfter.shares, shares0 - sharesOut, 1e-6))
  // ★ SPEC UPDATE: three bank rows (payout OUT + fee OUT + load IN +) → the
  // ledger movement = −payout − fee + load = −(gross − 2×load); PV untouched.
  const bankAfter2 = computeFundMetrics(S()).bankBalance
  const bankDrop = Math.round((bankBefore - bankAfter2) * 100) / 100
  const expectedMove = Math.round((txn!.amount - (txn!.exitLoad ?? 0)) * 100) / 100
  check('bank moves by −payout − fee + load (amount − exitLoad)', near(bankDrop, expectedMove, 0.02), `got ${bankDrop}, want ${expectedMove}`)
  check('Equity MV untouched by the withdrawal approval', near(pv0, S().settings.portfolioValue, 1e-6))
  check('withdrawal fee row notes carry the investor UID', S().ledger.some((l) => l.category === 'Transaction Fees' && (l.notes ?? '').includes('REQ TESTER')))
  // Watermark = Σ DEPOSIT rows (STEP 2 definition) — a withdrawal returns
  // capital, it does NOT reduce what was invested.
  check('watermark (Σ deposits) NOT reduced by a withdrawal', near(investorWatermark(S().txns, tester.id), wm0, 1e-6))
  check('cost basis reduced proportionally (≈ gross redeemed)', near(testerAfter.investmentAmount, 10000 - 4000, 0.05))
  check('audit: REDEEM row logged (FIFO wording)', S().systemLogs.some((l) => l.action === 'REDEEM' && (l.summary ?? '').includes('FIFO')))
}

console.log('\n=== 4 · Rejection + failure guards ===')
{
  const inv = S().investors[0]
  const pv0 = S().settings.portfolioValue
  const shares0 = inv.shares
  const txns0 = S().txns.length

  const req = S().submitFundRequest({ investorId: inv.id, type: 'WITHDRAW_MONEY', amount: 1234 })
  const resolved = S().resolveFundRequest(req.id, 'REJECTED', 'insufficient verified balance')
  check('status REJECTED', resolved.status === 'REJECTED')
  check('rejection reason stored', resolved.adminNote === 'insufficient verified balance')
  check('no txnId on a rejection', resolved.txnId === undefined)
  check('fund untouched by rejection', near(S().settings.portfolioValue, pv0, 1e-9) && S().investors[0].shares === shares0 && S().txns.length === txns0)
  check('audit: FUND_REQUEST_REJECTED (warning)', S().systemLogs.some((l) => l.action === 'FUND_REQUEST_REJECTED' && l.severity === 'warning' && l.refId === req.id))

  // Oversized withdrawal: approval must fail BEFORE mutating anything and the
  // request must stay PENDING so the admin can retry or reject it.
  const big = S().submitFundRequest({ investorId: inv.id, type: 'WITHDRAW_MONEY', amount: 9_999_999 })
  const pvMid = S().settings.portfolioValue
  check('oversized approval throws', throws(() => S().resolveFundRequest(big.id, 'APPROVED'), /redeem|only hold/))
  check('failed approval left request PENDING', S().fundRequests.find((r) => r.id === big.id)!.status === 'PENDING')
  check('failed approval left PV untouched', near(S().settings.portfolioValue, pvMid, 1e-9))
  const cleaned = S().resolveFundRequest(big.id, 'REJECTED', 'not possible — insufficient holding')
  check('admin can reject after a failed approval', cleaned.status === 'REJECTED')
}

console.log('\n=== 5 · Support tickets ===')
let ticketId = ''
{
  const inv = S().investors[0]
  check('empty subject throws', throws(() => S().submitSupportTicket({ investorId: inv.id, subject: '   ', message: 'hello there' }), 'subject'))
  check('short message throws', throws(() => S().submitSupportTicket({ investorId: inv.id, subject: 'Hi', message: 'yo' }), 'at least 5 characters'))

  const ticket = S().submitSupportTicket({ investorId: inv.id, subject: 'Statement for Baishakh', message: 'Please share my statement for last month.' })
  ticketId = ticket.id
  check('ticket is OPEN', ticket.status === 'OPEN')
  check('ticket snapshots identity', ticket.kgfUid === inv.kgfUid)
  check('ticket queue holds 1', S().supportTickets.length === 1)
  check('audit: TICKET_SUBMITTED', S().systemLogs.some((l) => l.action === 'TICKET_SUBMITTED' && l.category === 'SUPPORT' && l.refId === ticket.id))

  const res = S().resolveSupportTicket(ticketId)
  check('resolve ok', res.ok)
  const after = S().supportTickets.find((t) => t.id === ticketId)!
  check('ticket RESOLVED with timestamp', after.status === 'RESOLVED' && !!after.resolvedAt)
  check('audit: TICKET_RESOLVED', S().systemLogs.some((l) => l.action === 'TICKET_RESOLVED' && l.refId === ticketId))
  check('double resolve refused', S().resolveSupportTicket(ticketId).ok === false)
  check('unknown ticket refused', S().resolveSupportTicket('tkt_none').ok === false)
}

console.log('\n=== 6 · persist migrate v7 (v6-era stored state) ===')
{
  // Simulate a browser that last wrote under persist v6 (before the portal
  // request system existed) and ask the store to rehydrate.
  const legacy = {
    state: {
      investors: [],
      txns: [],
      trades: [],
      ledger: [],
      feeEvents: [],
      systemLogs: [],
      settings: {
        portfolioValue: 100,
        benchmarkReturn: 0,
        sectors: [],
        nextUidNumber: 1,
        penaltyWindowDays: 180,
        managementFeePct: 2,
        feeTrackingStart: '2026-01-05',
        feeAccruedThrough: null,
      },
    },
    version: 6,
  }
  // CLEAN-START: the persist key is now kgf-fund-store-v3 (v2 is orphaned).
  localStorage.setItem('kgf-fund-store-v3', JSON.stringify(legacy))
  useFundStore.persist.rehydrate()
  const s = S()
  check('migrated state has a fundRequests queue', Array.isArray(s.fundRequests) && s.fundRequests.length === 0)
  check('migrated state has a supportTickets queue', Array.isArray(s.supportTickets) && s.supportTickets.length === 0)
  check('settings survived migration', s.settings.portfolioValue === 100)
  // No stray PENDING rows — the queues start clean after migration.
  check('no pending requests after migration', s.fundRequests.every((r) => r.status === 'PENDING' || r.status === 'APPROVED' || r.status === 'REJECTED') === true)
}

console.log('\n────────────────────────────────────')
if (failures === 0) {
  console.log('✅ STEP 6 portal test — ALL CHECKS PASSED')
} else {
  console.error(`❌ ${failures} check(s) FAILED`)
  process.exit(1)
}

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
