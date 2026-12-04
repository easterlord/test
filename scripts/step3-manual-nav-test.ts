// ============================================================================
// KGF FY 83/84 — STEP 3 regression test (run: bun scripts/step3-manual-nav-test.ts)
// Manual Entry NAV override through the REAL Zustand store:
//   1. addInvestor (live) with manual NAV → shares = amount ÷ manualNav,
//      system NAV ignored, journal snapshots the manual NAV.
//   2. Precedence: manual NAV beats typed shares.
//   3. Default paths unchanged (no manual NAV → system NAV, flow-neutral).
//   4. addMoney with manual NAV → per-deposit override, strict rule + journal.
//   5. Invalid manual NAV (0 / negative / NaN) → safe fallback, never NaN.
// The store is exercised in-memory: a localStorage shim is installed BEFORE
// the store module is imported (persist() then hydrates from nothing).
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
const { sharesFromInvestment } = await import('../src/lib/txn-math')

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

console.log('\n=== Baseline (seed fund) ===')
const m0 = computeFundMetrics(S())
check('seed fund NAV/share > 0', m0.navPerShare > 0, `got ${m0.navPerShare}`)
console.log(`  (system NAV/share = ${m0.navPerShare.toFixed(4)})`)
const pvProbe = m0.portfolioValue

console.log('\n=== 1 · addInvestor live with Manual Entry NAV = 10 ===')
{
  const bankBefore = computeFundMetrics(S()).bankBalance
  const { investor } = S().addInvestor({
    name: 'STEP3 MANUAL',
    entryDate: '2026-10-30',
    investmentAmount: 5000,
    entryNav: 10,
    kgfUid: 'KGF-901',
  })
  check('entryNav = manual 10 (system 8.66 ignored)', investor.entryNav === 10, `got ${investor.entryNav}`)
  check('shares = 5000 ÷ 10 = 500', near(investor.shares, 500, 1e-9), `got ${investor.shares}`)
  check('strict rule holds', near(investor.shares, sharesFromInvestment(investor.investmentAmount, investor.entryNav), 1e-9))
  const row = S().txns.find((t) => t.investorId === investor.id && t.kind === 'initial')
  check('journal navAtTxn snapshots the manual NAV (10)', row?.navAtTxn === 10, `got ${row?.navAtTxn}`)
  // ★ SPEC UPDATE: cash enters the BANK ledger (auto Cash-In row), NOT PV.
  check('cash entered the BANK ledger (+5000, auto row)', near(computeFundMetrics(S()).bankBalance - bankBefore, 5000, 1e-9))
  check('auto bank row notes carry the investor name', S().ledger.some((l) => l.direction === 'IN' && l.category === 'Investor Deposit' && (l.notes ?? '').includes('STEP3 MANUAL')))
  check('Equity MV untouched by money events', near(S().settings.portfolioValue - (pvProbe ?? 0), 0, 1e-9))
  check('watermark = 5000', near(investorWatermark(S().txns, investor.id), 5000, 1e-9))
}

console.log('\n=== 2 · Precedence: manual NAV beats typed shares ===')
{
  const { investor } = S().addInvestor({
    name: 'STEP3 PRECEDENCE',
    entryDate: '2026-10-30',
    investmentAmount: 5000,
    entryNav: 10,
    shares: 999,
    kgfUid: 'KGF-902',
  })
  check('shares = 500 (999 ignored, NOT 999)', near(investor.shares, 500, 1e-9), `got ${investor.shares}`)
  check('entryNav stays the manual 10', investor.entryNav === 10)
}

console.log('\n=== 3 · Default path unchanged (no manual NAV → system NAV) ===')
{
  const mBefore = computeFundMetrics(S())
  const { investor } = S().addInvestor({
    name: 'STEP3 AUTO',
    entryDate: '2026-10-30',
    investmentAmount: 1000,
    kgfUid: 'KGF-903',
  })
  check('entryNav = system NAV/share at call time', near(investor.entryNav, mBefore.navPerShare, 1e-9), `got ${investor.entryNav} vs ${mBefore.navPerShare}`)
  check('shares = amount ÷ system NAV', near(investor.shares, sharesFromInvestment(1000, mBefore.navPerShare), 1e-6))
}

console.log('\n=== 4 · addMoney with Manual Entry NAV = 10 (per-deposit override) ===')
{
  const manualInv = S().investors.find((i) => i.kgfUid === 'KGF-901')!
  const bankBefore2 = computeFundMetrics(S()).bankBalance
  const txn = S().addMoney(manualInv.id, 866, '2026-10-30', 'step3 manual top-up', { manualEntryNav: 10 })
  check('sharesDelta = 866 ÷ 10 = 86.6', near(txn.sharesDelta, 86.6, 1e-9), `got ${txn.sharesDelta}`)
  check('journal navAtTxn = 10 (manual, auditable)', txn.navAtTxn === 10, `got ${txn.navAtTxn}`)
  const after = S().investors.find((i) => i.id === manualInv.id)!
  check('investor now holds 586.6 shares', near(after.shares, 586.6, 1e-9), `got ${after.shares}`)
  check('strict rule holds after override deposit', near(after.shares, sharesFromInvestment(after.investmentAmount, after.entryNav), 1e-9))
  // ★ SPEC UPDATE: cash enters the BANK ledger, NOT Portfolio Value.
  check('cash entered the BANK ledger (+866)', near(computeFundMetrics(S()).bankBalance - bankBefore2, 866, 1e-9))
  check('watermark grew by 866 → 5866', near(investorWatermark(S().txns, manualInv.id), 5866, 1e-9))
}

console.log('\n=== 5 · addMoney default (no opts) still uses system NAV ===')
{
  const inv = S().investors.find((i) => i.kgfUid === 'KGF-903')!
  const mBefore = computeFundMetrics(S())
  const txn = S().addMoney(inv.id, 866, '2026-10-30', 'step3 auto top-up')
  check('sharesDelta = 866 ÷ system NAV', near(txn.sharesDelta, 866 / mBefore.navPerShare, 1e-6), `got ${txn.sharesDelta}`)
  check('journal navAtTxn = system NAV (2dp snapshot)', near(txn.navAtTxn, Math.round(mBefore.navPerShare * 100) / 100, 1e-9))
}

console.log('\n=== 6 · Invalid manual NAV → safe fallback (never NaN) ===')
{
  const inv = S().investors.find((i) => i.kgfUid === 'KGF-903')!
  const mBefore = computeFundMetrics(S())
  const t1 = S().addMoney(inv.id, 100, '2026-10-30', 'nav=0', { manualEntryNav: 0 })
  check('manualNav 0 → falls back to system NAV', near(t1.sharesDelta, 100 / mBefore.navPerShare, 1e-6))
  const t2 = S().addMoney(inv.id, 100, '2026-10-30', 'nav=-5', { manualEntryNav: -5 })
  check('manualNav −5 → falls back to system NAV', near(t2.sharesDelta, 100 / mBefore.navPerShare, 1e-6))
  const { investor } = S().addInvestor({
    name: 'STEP3 NAN',
    entryDate: '2026-10-30',
    investmentAmount: 1000,
    entryNav: Number.NaN,
    kgfUid: 'KGF-904',
  })
  check('addInvestor NaN NAV → auto system-NAV path', near(investor.entryNav, mBefore.navPerShare, 1e-6))
}

console.log(failures === 0 ? '\nSTEP 3 — ALL CHECKS PASSED ✅' : `\nSTEP 3 — ${failures} CHECK(S) FAILED ❌`)
process.exit(failures === 0 ? 0 : 1)

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
