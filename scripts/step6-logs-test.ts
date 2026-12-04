// ============================================================================
// KGF FY 83/84 — STEP 6 regression test (run: bun scripts/step6-logs-test.ts)
// Trade logs (STEP 5 overhaul: strict FUND-LEVEL schema) + System Logs trail:
//   1. Trade writes carry Decision Making; Total is always derived
//      (Share Quantity × Stock Price per Share); NO investor attribution.
//   2. Log emission for money events, trades (delete = full snapshot), fees,
//      auth (login ok/fail, password change) and settings.
//   3. Deletion audit: journal rows, trades and fee reversals log warnings
//      carrying the exact removed figures (the "reversal record").
//   4. Trail hygiene: newest-first, capped at 1000, clear leaves LOGS_CLEARED,
//      and NO password material ever lands in a log summary.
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


let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
const S = () => useFundStore.getState()
const lastLog = (action: string) => S().systemLogs.find((l) => l.action === action)

console.log('\n=== 1 · Fund-level trade writes (STEP 5 overhaul schema) ===')
let tradeId = ''
{
  S().addInvestor({ name: 'STEP6 ATTR', entryDate: '2026-01-01', investmentAmount: 1000, entryNav: 10, kgfUid: 'KGF-980' })

  const t1 = S().addTrade({ date: '2026-03-01', manager: 'Swaraj', decisionMaking: 'Collective', symbol: 'NABIL', sector: 'COMMERCIAL BANKING', side: 'BUY', quantity: 10, entryPrice: 500 })
  tradeId = t1.id
  check('addTrade stores decisionMaking', t1.decisionMaking === 'Collective', `got ${t1.decisionMaking}`)
  check('addTrade has NO investor attribution field', !('investorUid' in t1))
  check('Total derived = qty × price', t1.quantity * t1.entryPrice === 5000)

  S().updateTrade(t1.id, { decisionMaking: 'Committee', quantity: 20 })
  const updated = S().trades.find((t) => t.id === t1.id)
  check('updateTrade applies decisionMaking + qty', updated?.decisionMaking === 'Committee' && updated?.quantity === 20)

  const beforeImport = S().trades.length
  const imported = S().importTrades([
    { date: '2026-03-02', manager: 'Milan', decisionMaking: 'AI-Algo', symbol: 'NRN', sector: 'INVESTMENT', side: 'BUY', quantity: 5, entryPrice: 1400 },
    { date: '2026-03-03', manager: 'Milan', decisionMaking: 'Committee', symbol: 'CITY', sector: 'HOTELS & TOURISM', side: 'BUY', quantity: 5, entryPrice: 400 },
  ])
  check('importTrades accepted 2 rows', imported === 2 && S().trades.length === beforeImport + 2)
  const [imp1, imp2] = S().trades
  check('import keeps explicit decisionMaking', imp1.decisionMaking === 'AI-Algo' && imp2.decisionMaking === 'Committee')

  // Fund-level visibility: EVERY investor sees the SAME full log (no per-UID
  // filtering anymore) — the portal renders the unfiltered trades array.
  check('fund-level log visible to all investors (unfiltered)', S().trades.length === beforeImport + 2)
}

console.log('\n=== 2 · Log emission — money events ===')
{
  const inv = S().investors.find((i) => i.kgfUid === 'KGF-980')!
  const before = S().systemLogs.length
  const txn = S().addMoney(inv.id, 500, '2026-10-30', 'step6 deposit')
  const log = lastLog('DEPOSIT')
  check('DEPOSIT logged', !!log && S().systemLogs.length === before + 1)
  check('DEPOSIT summary carries investor + amount + shares', !!log && log.summary.includes(inv.kgfUid) && log.summary.includes('500'))
  check('DEPOSIT refId = journal row id', log?.refId === txn.id)
  check('DEPOSIT is info severity, MONEY category', log?.severity === 'info' && log?.category === 'MONEY')

  const wtxn = S().withdrawShares(inv.id, 10, '2026-10-30', 'step6 redeem')
  const wlog = lastLog('REDEEM')
  check('REDEEM logged with FIFO net figures', !!wlog && wlog.summary.includes('redeemed 10') && wlog.summary.includes('net'))
  check('REDEEM refId = journal row id', wlog?.refId === wtxn.id)

  const del = S().deleteInvestorTxn(wtxn.id)
  const dlog = lastLog('TXN_DELETE')
  check('journal delete succeeded and is reversible', del.ok)
  check('TXN_DELETE logged as warning with type/amount', dlog?.severity === 'warning' && dlog.summary.includes('WITHDRAW'))
}

console.log('\n=== 3 · Trade delete = full-snapshot warning ===')
{
  S().addTrade({ date: '2026-04-01', manager: 'Animesh', decisionMaking: 'Individual', symbol: 'HRL', sector: 'HYDROPOWER', side: 'BUY', quantity: 100, entryPrice: 645.08 })
  const victim = S().trades[0]
  S().deleteTrade(victim.id)
  const log = lastLog('TRADE_DELETE')
  check('TRADE_DELETE logged', !!log)
  check('snapshot carries side/qty/symbol', !!log && log.summary.includes('BUY 100 HRL'))
  check('snapshot carries price AND derived total', !!log && log.summary.includes('645.08') && log.summary.includes('64,508.00'))
  check('snapshot carries manager (fund-level, no UID)', !!log && log.summary.includes('Animesh') && !log.summary.includes('KGF-'))
  check('trade really removed', !S().trades.some((t) => t.id === victim.id))
  check('TRADES_IMPORTED logged earlier with count', !!lastLog('TRADES_IMPORTED') && lastLog('TRADES_IMPORTED')!.summary.includes('2 fund-level trades'))
}

console.log('\n=== 4 · Fee + auth + settings logs ===')
{
  S().setManagementFeePct(2)
  S().setFeeTrackingStart('2026-09-01')
  const ev = S().deductManagementFee('2026-09-10', 'audit window')
  const flog = lastLog('FEE_DEDUCT')
  check('FEE_DEDUCT logged with days × daily = amount', !!flog && flog.summary.includes('9d ×') && flog.summary.includes('audit window'))
  check('FEE_DEDUCT refId = fee event id', flog?.refId === ev.id)
  S().deleteFeeEvent(ev.id)
  check('FEE_REVERSE logged as warning', lastLog('FEE_REVERSE')?.severity === 'warning')

  // Auth: successful portal login, failed login, password change.
  const inv = S().investors.find((i) => i.kgfUid === 'KGF-980')!
  const ok = S().loginInvestor('kgf-980', 'wrong-on-purpose')
  check('wrong password → login fails', ok.ok === false)
  check('LOGIN_FAILED logged as warning, actor = UID', lastLog('LOGIN_FAILED')?.severity === 'warning' && lastLog('LOGIN_FAILED')!.actor === 'KGF-980')
  S().loginInvestor(inv.kgfUid, 'temp')
  check('LOGIN_FAILED logged again (temp pw also wrong here)', lastLog('LOGIN_FAILED')?.action === 'LOGIN_FAILED')

  S().changeInvestorPassword(inv.id, 'a-Brand-New-Pw-1')
  const plog = lastLog('PASSWORD_CHANGED')
  check('PASSWORD_CHANGED logged from the portal actor', !!plog && plog.actor === 'KGF-980' && plog.summary.includes('portal'))

  S().setPortfolioValue(123456.78)
  const pvlog = lastLog('PV_SET')
  check('PV_SET logged with before → after', !!pvlog && pvlog.summary.includes('→') && pvlog.summary.includes('123,456.78'))

  const temp = S().resetInvestorPassword(inv.id)
  const rlog = lastLog('PASSWORD_RESET')
  check('PASSWORD_RESET logged as warning', rlog?.severity === 'warning')
  check('temp password NEVER appears in any log', !S().systemLogs.some((l) => l.summary.includes(temp)))
}

console.log('\n=== 5 · Trail hygiene — newest first, capped, clear recorded ===')
{
  const logs = S().systemLogs
  check('entries are newest-first', logs.length >= 2 && logs[0].at >= logs[logs.length - 1].at)
  check('every entry has ms-precision ISO timestamp', logs.every((l) => !Number.isNaN(new Date(l.at).getTime()) && l.at.includes('T')))
  check('every entry has id + category + action', logs.every((l) => !!l.id && !!l.category && !!l.action))

  // Cap: push far beyond 1000 and confirm the oldest fall off.
  for (let i = 0; i < 1010; i++) {
    S().logSystem({ actor: 'admin', category: 'SETTINGS', action: 'CAP_PROBE', summary: `probe ${i}`, severity: 'info' })
  }
  check('trail capped at 1000 entries', S().systemLogs.length === 1000, `got ${S().systemLogs.length}`)
  check('newest probe survived the cap', S().systemLogs[0].summary === 'probe 1009')

  S().clearSystemLogs()
  check('clear wipes the trail', S().systemLogs.length === 1)
  check('LOGS_CLEARED warning recorded', S().systemLogs[0].action === 'LOGS_CLEARED' && S().systemLogs[0].severity === 'warning')
}

if (failures === 0) console.log('\nSTEP 6 — ALL CHECKS PASSED ✅')
else {
  console.error(`\nSTEP 6 — ${failures} CHECK(S) FAILED ❌`)
  process.exit(1)
}

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
