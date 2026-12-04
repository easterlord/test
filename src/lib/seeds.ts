// ============================================================================
// KGF FY 83/84 — Seed data (authentic subset of the KGF operations workbook)
// Internally consistent: NAV/share seeds to ≈ 8.66 exactly like the workbook.
// Demo credentials are documented in DOCS.md / IMPLEMENTATION_GUIDE.md.
// ============================================================================

import { hashPassword, round2 } from './format'
import { DEFAULT_MANAGEMENT_FEE_PCT } from './fees'
import { averageEntryNav } from './txn-math'
import { DEFAULT_SECTORS } from './types'
import type { FundState, Investor, InvestorTxn, LedgerEntry, SocialLink, Trade } from './types'

const ENTRY_DATE = 'Magh 15, 2082' // raw Bikram-Sambat string — displayed as-is
const ENTRY_NAV = 9.98
/** STEP 5: fee tracking starts on the day the fund ledger opens (no back-charging). */
const FEE_TRACKING_START = '2026-01-05'

// FEATURE (market data): the KGF workbook's own "IMPORTANT DATA" strip —
// INITIAL NEPSE INDEX 2599.43 (Shrawan 01, 2083), CURRENT NEPSE INDEX 2664.06
// and "NAV FY 83/84 START" 8.86. These seed the three performance formulas;
// every value stays admin-editable afterwards.
export const SEED_NEPSE_OPENING_INDEX = 2599.43
export const SEED_NEPSE_LATEST_INDEX = 2664.06
export const SEED_FY_OPENING_NAV = 8.86

/**
 * FEATURE (admin control panel): the six official KGF platforms pre-seeded so
 * the investor portal's socials card is never empty. hrefs are '#'
 * placeholders — the admin replaces them with the real URLs from the
 * Dashboard's Social Media manager (nothing here is invented).
 */
const SEED_SOCIAL_LINKS: SocialLink[] = [
  { id: 'soc_web', platform: 'Website', url: '#', handle: 'KGF FY 83/84 — official site', createdAt: '2026-01-05T00:00:00.000Z' },
  { id: 'soc_fb', platform: 'Facebook', url: '#', handle: 'KGF FY 83/84 — official page', createdAt: '2026-01-05T00:00:00.000Z' },
  { id: 'soc_ig', platform: 'Instagram', url: '#', handle: 'KGF FY 83/84 — official account', createdAt: '2026-01-05T00:00:00.000Z' },
  { id: 'soc_x', platform: 'X / Twitter', url: '#', handle: 'KGF FY 83/84 — official account', createdAt: '2026-01-05T00:00:00.000Z' },
  { id: 'soc_tg', platform: 'Telegram', url: '#', handle: 'KGF investor announcements', createdAt: '2026-01-05T00:00:00.000Z' },
  { id: 'soc_mail', platform: 'Email', url: '#', handle: 'KGF admin desk', createdAt: '2026-01-05T00:00:00.000Z' },
]

interface SeedRow {
  name: string
  phone?: string
  email?: string
  affiliation?: string
  amount: number
  shares: number
}

const SEED_INVESTORS: SeedRow[] = [
  { name: 'AAGYA NEUPANE', phone: '9840033007', email: 'neupaneaagya02@gmail.com', affiliation: 'BBA', amount: 14614.09, shares: 1464.337356 },
  { name: 'AASTHA GURAGAIN', phone: '9823300627', email: 'Asthaguragain0304@gmail.com', affiliation: 'FACULTY', amount: 7987.72, shares: 800.372413 },
  { name: 'ABHISHEK BISTA', phone: '9843419455', email: 'kgbista8@gmail.com', affiliation: 'FACULTY', amount: 38970.9, shares: 3904.89995 },
  { name: 'ADARSH KHANAL', phone: '9841017319', email: 'adarsh.khanal@westcliff.edu', affiliation: 'BBA', amount: 19969.29, shares: 2000.931033 },
  { name: 'AESANA SHRESTHA', phone: '9841259148', email: 'aesananashr@gmail.com', affiliation: 'BBA', amount: 4992.32, shares: 500.232758 },
  { name: 'ALSON SHRESTHA', phone: '984-4076043', email: 'elsanshrestha1@gmail.com', affiliation: 'BSIT', amount: 4992.32, shares: 500.232758 },
  { name: 'ANKIT KUMAR SHAH', phone: '9819024361', email: 'a.shah.8561@westcliff.edu', affiliation: 'BBA', amount: 4992.32, shares: 500.232758 },
  { name: 'ANSU GROUP PVT. LTD.', affiliation: 'INSTITUTION', amount: 99846.46, shares: 10004.65517 },
  { name: 'ANUP ACHARYA', phone: '9843651184', email: 'a.acharya.103@westcliff.edu', affiliation: 'MBA', amount: 23933.2, shares: 2398.115843 },
  { name: 'ANUSKA PARAJULI', phone: '9708623910', email: 'a.parajuli.8836@westcliff.edu', affiliation: 'MBA', amount: 4992.32, shares: 500.232758 },
  { name: 'ARJUN THAPA', phone: '9840117064', email: 'arjun23thapa@gmail.com', affiliation: 'BBA', amount: 9984.65, shares: 1000.465517 },
  { name: 'ASHIM ACHARYA', phone: '9840254735', email: 'acharyaashim13@gmail.com', affiliation: 'BSIT', amount: 4992.32, shares: 500.232758 },
  { name: 'AVAY RUMBA', phone: '9803593040', email: 'avayrumbakv@gmail.com', affiliation: 'BBA', amount: 4992.32, shares: 500.232758 },
]

const SEED_LEDGER: LedgerEntry[] = [
  { id: 'led_open_bank', date: '2026-01-05', account: 'BANK', direction: 'OPENING', label: 'Starting Balance', notes: 'EBL operating account', amount: 55000 },
  { id: 'led_open_broker', date: '2026-01-05', account: 'BROKER', direction: 'OPENING', label: 'Starting Balance', notes: 'Broker settlement account', amount: 200000 },
  { id: 'led_w1', date: '2026-07-17', account: 'BANK', direction: 'OUT', label: 'Investor Withdrawal', notes: 'Pranjila Thapa (501 units redeemed @ 8.86 NAV)', amount: 4441.31 },
  { id: 'led_w2', date: '2026-07-17', account: 'BANK', direction: 'OUT', label: 'Investor Withdrawal', notes: 'Chirag GC (partial: 4515 shares redeemed @ 8.86 NAV)', amount: 40002.9 },
  { id: 'led_f1', date: '2026-07-17', account: 'BANK', direction: 'OUT', label: 'Miscellaneous Expenses', notes: 'Bank-to-bank transfer fee', amount: 8 },
  { id: 'led_s1', date: '2026-07-17', account: 'BROKER', direction: 'IN', label: 'Securities Sales', notes: 'SCB 30 units @ 660 and EBL 25 units @ 703', amount: 37155.68 },
  { id: 'led_p1', date: '2026-07-21', account: 'BROKER', direction: 'OUT', label: 'Securities Purchases', notes: 'CLI 87 kitta @ 456.8, HATHY 83 kitta @ 765, HRL 172 kitta @ 645.08', amount: 215033.46 },
]

// STEP 5 (overhaul): fund-level records only — no investorUid / status /
// exitPrice. "Decision Making" mirrors the workbook ("Individual" on every
// seeded row). Total = quantity × entryPrice is always derived (tradeTotal()).
const SEED_TRADES: Trade[] = [
  { id: 'trd_1', date: '2026-02-03', manager: 'Swaraj', decisionMaking: 'Individual', symbol: 'NLIC', sector: 'LIFE INSURANCE', side: 'BUY', quantity: 198, entryPrice: 765.5, takeProfit: 900, stopLoss: 725, riskReward: 3, notes: 'Highest market share in Life Insurance with strong fundamentals; technically at strong support with rising volume.' },
  { id: 'trd_2', date: '2026-03-10', manager: 'Swaraj', decisionMaking: 'Individual', symbol: 'SICL', sector: 'NON-LIFE INSURANCE', side: 'BUY', quantity: 330, entryPrice: 640, takeProfit: 770, stopLoss: 550, riskReward: 2, notes: 'Leading non-life insurer at a good support region.' },
  { id: 'trd_3', date: '2026-03-17', manager: 'Animesh', decisionMaking: 'Individual', symbol: 'RSDC', sector: 'MICROFINANCE', side: 'BUY', quantity: 100, entryPrice: 671.5, takeProfit: 790, stopLoss: 620, notes: 'Seasonality bet on the microfinance sector.' },
  { id: 'trd_4', date: '2026-04-10', manager: 'Swaraj', decisionMaking: 'Individual', symbol: 'SCB', sector: 'COMMERCIAL BANKING', side: 'BUY', quantity: 100, entryPrice: 649, takeProfit: 730, stopLoss: 615, riskReward: 2, notes: 'Different business model — short-term lending focus, higher NIM, low NPL, conservative provisioning.' },
  { id: 'trd_5', date: '2026-06-04', manager: 'Swaraj', decisionMaking: 'Individual', symbol: 'SICL', sector: 'LIFE INSURANCE', side: 'SELL', quantity: 30, entryPrice: 660, notes: 'Partial profit booking.' },
  { id: 'trd_6', date: '2026-06-08', manager: 'Swaraj', decisionMaking: 'Individual', symbol: 'NLIC', sector: 'LIFE INSURANCE', side: 'BUY', quantity: 52, entryPrice: 765, takeProfit: 900, stopLoss: 725, notes: 'Add-on at support with volume confirmation.' },
  { id: 'trd_7', date: '2026-06-30', manager: 'Milan', decisionMaking: 'Individual', symbol: 'NRN', sector: 'INVESTMENT', side: 'BUY', quantity: 20, entryPrice: 1400, takeProfit: 1500, stopLoss: 1300, notes: 'Floorsheet momentum seen.' },
  { id: 'trd_8', date: '2026-06-30', manager: 'Milan', decisionMaking: 'Individual', symbol: 'CITY', sector: 'HOTELS & TOURISM', side: 'BUY', quantity: 100, entryPrice: 400, takeProfit: 450, stopLoss: 380, notes: 'Floorsheet momentum seen.' },
  { id: 'trd_9', date: '2026-07-06', manager: 'Swaraj', decisionMaking: 'Individual', symbol: 'CBBL', sector: 'MICROFINANCE', side: 'BUY', quantity: 26, entryPrice: 910, takeProfit: 975, stopLoss: 850, notes: 'Strong microfinance company with high dividend capacity; capturing post-monetary-policy momentum.' },
  { id: 'trd_10', date: '2026-07-06', manager: 'Prachin', decisionMaking: 'Individual', symbol: 'CIT', sector: 'INVESTMENT', side: 'BUY', quantity: 30, entryPrice: 1700, takeProfit: 1760, stopLoss: 1650, notes: 'Good technical position seen.' },
]

function buildSeedState(): FundState {
  // Ledger balances from the seeded journal.
  const bankBalance = SEED_LEDGER
    .filter((e) => e.account === 'BANK')
    .reduce((a, e) => a + (e.direction === 'OUT' ? -e.amount : e.amount), 0)
  const brokerBalance = SEED_LEDGER
    .filter((e) => e.account === 'BROKER')
    .reduce((a, e) => a + (e.direction === 'OUT' ? -e.amount : e.amount), 0)

  const totalShares = SEED_INVESTORS.reduce((a, i) => a + i.shares, 0)

  // Choose the manual Portfolio Value so the fund seeds to NAV/share ≈ 8.66
  // (the exact "CURRENT NAV" shown in the KGF workbook).
  const targetNavPerShare = 8.66
  const portfolioValue = round2(targetNavPerShare * totalShares - bankBalance - brokerBalance)

  const now = new Date().toISOString()
  const investors: Investor[] = []
  const txns: InvestorTxn[] = []

  SEED_INVESTORS.forEach((row, idx) => {
    const id = `inv_seed_${idx + 1}`
    const kgfUid = `KGF-${String(idx + 1).padStart(3, '0')}`
    // Demo credentials:
    //   KGF-001 → kgf12345 (ready to explore)
    //   KGF-002 → Temp4567 (triggers the forced password change)
    const isOne = idx === 0
    const isTwo = idx === 1
    investors.push({
      id,
      kgfUid,
      name: row.name,
      phone: row.phone,
      email: row.email,
      affiliation: row.affiliation,
      entryDate: ENTRY_DATE,
      investmentAmount: row.amount,
      // Strict rule upkeep: entryNav = amount ÷ shares (≈ 9.98, the workbook
      // entry NAV, to within the workbook's own rounding at the 6th decimal).
      entryNav: averageEntryNav(row.amount, row.shares, ENTRY_NAV),
      shares: row.shares,
      passwordHash: hashPassword(isOne ? 'kgf12345' : isTwo ? 'Temp4567' : 'Welcome23'),
      mustChangePassword: !isOne,
      createdAt: now,
    })
    txns.push({
      id: `txn_seed_${idx + 1}`,
      investorId: id,
      date: ENTRY_DATE,
      type: 'DEPOSIT',
      kind: 'initial',
      amount: row.amount,
      sharesDelta: row.shares,
      costDelta: row.amount,
      fundDelta: 0,
      navAtTxn: ENTRY_NAV,
      note: 'Initial entry (seeded from INVESTOR DATA sheet)',
    })
  })

  return {
    investors,
    txns,
    trades: SEED_TRADES,
    ledger: SEED_LEDGER,
    feeEvents: [], // STEP 5: no fee deducted in the seed — accrual starts clean
    signUpRequests: [], // SPEC UPDATE: no sign-up requests on a fresh seed
    systemLogs: [], // STEP 6: audit trail starts empty on a fresh seed
    fundRequests: [], // STEP 6 overhaul: no investor requests on a fresh seed
    supportTickets: [], // STEP 6 overhaul: no support tickets on a fresh seed
    socialLinks: SEED_SOCIAL_LINKS, // FEATURE: admin-managed official socials
    teamMembers: [], // SPEC UPDATE (onboarding): admin adds the real team via the Dashboard
    settings: {
      portfolioValue,
      benchmarkReturn: 1.33, // mirrors the workbook's benchmark day-move; manual input in v3
      sectors: [...DEFAULT_SECTORS],
      nextUidNumber: SEED_INVESTORS.length + 1,
      penaltyWindowDays: 180, // STEP 4: exit-load window — 6 months, per spec example
      managementFeePct: DEFAULT_MANAGEMENT_FEE_PCT, // STEP 5: 2% p.a. per spec
      feeTrackingStart: FEE_TRACKING_START, // STEP 5: ledger opening day
      feeAccruedThrough: null, // STEP 5: nothing deducted yet
      // FEATURE (market data): workbook "IMPORTANT DATA" values — the opening
      // index seeds LOCKED so the fiscal-year figure cannot drift by accident.
      nepseOpeningIndex: SEED_NEPSE_OPENING_INDEX,
      nepseOpeningIndexLocked: true,
      latestNepseIndex: SEED_NEPSE_LATEST_INDEX,
      fyOpeningNav: SEED_FY_OPENING_NAV,
      // SPEC UPDATE fields — safe test-fixture defaults.
      cashDividendReceivables: 0,
      otherAssets: 0,
      payables: 0,
      fyOpeningNavLocked: true,
      stockPrices: {},
      bankQrPayload: 'KGF|EBL|0012345678|KALASH GROWTH FUND',
      bankAccountName: 'Kalash Growth Fund',
      bankAccountNumber: '0012345678',
      bankName: 'EBL',
      // SPEC UPDATE (onboarding) — sign-up landing content starts empty.
      kgfContactNumber: '',
      prospectusPdf: null,
    },
  }
}

export const seedState: FundState = buildSeedState()

/**
 * FEATURE (clean-start boot): the app ships with ZERO data — no investors,
 * no Money History rows, no trades, no ledger journal, no requests, tickets,
 * fee events or logs. Every money figure boots at 0 and the performance
 * formulas render 0.00% (metrics.ts guards every zero denominator).
 *
 * Kept as functional CONFIGURATION (not data): the 2% p.a. management-fee
 * policy, the 180-day exit-load window and the default sector list — these
 * are the fund's operating rules, editable by the admin in the UI.
 *
 * `seedState` above is preserved ONLY as the regression-test fixture and is
 * no longer used by the store.
 */
export function createEmptyState(): FundState {
  return {
    investors: [],
    txns: [],
    trades: [],
    ledger: [],
    feeEvents: [],
    signUpRequests: [],
    systemLogs: [],
    fundRequests: [],
    supportTickets: [],
    socialLinks: [],
    teamMembers: [], // SPEC UPDATE (onboarding): sign-up landing team showcase
    settings: {
      portfolioValue: 0,
      benchmarkReturn: 0,
      sectors: [...DEFAULT_SECTORS],
      nextUidNumber: 1, // the first real investor becomes KGF-001
      penaltyWindowDays: 180,
      managementFeePct: DEFAULT_MANAGEMENT_FEE_PCT,
      // Fee accrual arms from today — nothing exists to charge yet.
      feeTrackingStart: new Date().toISOString().slice(0, 10),
      feeAccruedThrough: null,
      // Market data starts at 0 and UNLOCKED — the admin enters the real
      // fiscal-year values (NEPSE opening index, FY opening NAV) and locks.
      nepseOpeningIndex: 0,
      nepseOpeningIndexLocked: false,
      latestNepseIndex: 0,
      fyOpeningNav: 0,
      // SPEC UPDATE — new NAV-formula / analysis fields start empty.
      cashDividendReceivables: 0,
      otherAssets: 0,
      payables: 0,
      fyOpeningNavLocked: false,
      stockPrices: {},
      bankQrPayload: '',
      // Empty until the admin configures Accounts → Bank Account — the
      // onboarding Step 3 then falls back to the designated agreement details.
      bankAccountName: '',
      bankAccountNumber: '',
      bankName: '',
      // SPEC UPDATE (onboarding) — sign-up landing content starts empty.
      kgfContactNumber: '',
      prospectusPdf: null,
    },
  }
}
