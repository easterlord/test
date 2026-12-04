// ============================================================================
// KGF FY 83/84 — Metrics engine (pure, no NEPSE / external data anywhere)
//
// ★ PERFORMANCE FORMULAS (spec — all outputs are % values rounded 2dp):
//     NEPSE Return (%) = (Latest Index − Opening Index) / Opening Index × 100
//         Latest Index  = settings.latestNepseIndex   (manual admin override)
//         Opening Index = settings.nepseOpeningIndex  (fiscal-year open, lockable)
//     Fund ROI (%)     = (Latest NAV − FY Opening NAV) / FY Opening NAV × 100
//         Latest NAV    = NAV PER SHARE (the workbook's "CURRENT NAV"),
//                         computed from state (Fund NAV ÷ total shares)
//         FY Opening NAV = settings.fyOpeningNav          (manual admin override)
//     Alpha (%)        = Fund ROI − NEPSE Return
//   Alpha therefore auto-updates the moment any underlying value changes.
//   A zero/absent denominator (opening index or FY opening NAV) yields 0 —
//   the app never divides by zero.
// ============================================================================

import type { FeeEvent, FundRequest, FundState, Investor, InvestorTxn, LedgerEntry, SignUpRequest, SocialLink, SupportTicket, SystemLogEntry, Trade } from './types'
import { round2 } from './format'

/**
 * ★ WATERMARK DEFINITION (Task 1 spec + spec-update override): the total sum
 * of the capital invested by the specific investor — every rupee they have
 * ever deposited (initial entry + all Add Money rows). Withdrawals are
 * capital RETURNED and do NOT reduce it. Derived from the Money History
 * journal — and overridable per investor via `watermark.watermarkOverride`
 * (manual value wins when set; needed for legacy investors whose initial
 * investment differs from their NAV-based entry value).
 */
export function investorWatermark(
  txns: InvestorTxn[],
  investorId: string,
  override?: number
): number {
  const o = Number(override)
  if (override !== undefined && override !== null && Number.isFinite(o) && o > 0) return round2(o)
  return round2(
    txns
      .filter((t) => t.investorId === investorId && t.type === 'DEPOSIT')
      .reduce((a, t) => a + t.amount, 0)
  )
}

export interface FundMetrics {
  totalInvested: number
  totalShares: number
  totalWatermark: number
  investorCount: number
  /** Manual MARKET VALUE OF EQUITY INVESTMENTS (renamed Portfolio Value — manual only). */
  portfolioValue: number
  bankBalance: number
  brokerBalance: number
  /** Cash dividends declared but not yet received (NAV formula component). */
  cashDividendReceivables: number
  /** Other assets outside bank/broker/equity (NAV formula component). */
  otherAssets: number
  /** Outstanding liabilities excluding management fees (subtracted in the NAV formula). */
  payables: number
  /**
   * ★ SPEC FORMULA (updated): Net Asset (Fund NAV) =
   *   Market Value of Equity Investments + Broker Balance + Bank Balance
   *   + Cash Dividend Receivables + Other Assets − Payables.
   * The management fee is NO LONGER subtracted here — fee accruals are tracked
   * separately in the Management Fee ledger (Accounts → Management Fee).
   */
  fundNav: number
  navPerShare: number
  /**
   * ★ SPEC UPDATE — Remaining Investable Funds = Bank Balance + Broker Balance
   * (the deployable cash of the fund).
   */
  investableFunds: number
  /** Cost-basis return: (Fund NAV − Total Invested) / Total Invested × 100. */
  roi: number
  /** Legacy manual benchmark (kept for persisted settings compat; not used by Alpha). */
  benchmarkReturn: number
  /** ★ SPEC: (Latest NAV − FY Opening NAV) / FY Opening NAV × 100 (2dp). */
  fundRoi: number
  /** ★ SPEC: (Latest Index − Opening Index) / Opening Index × 100 (2dp). */
  nepseReturn: number
  /** ★ SPEC: Fund ROI − NEPSE Return (2dp). */
  alpha: number
  profitAmount: number
}

export function ledgerBalance(entries: LedgerEntry[], account: LedgerEntry['account']): number {
  return round2(
    entries
      .filter((e) => e.account === account)
      .reduce((acc, e) => {
        if (e.direction === 'OPENING' || e.direction === 'IN') return acc + e.amount
        return acc - e.amount
      }, 0)
  )
}

/** Investor's current market value of their stake: shares × current fund NAV/share. */
export function investorValue(investor: Investor, navPerShare: number): number {
  return round2(investor.shares * navPerShare)
}

/** Investor unrealized P/L %: (value − cost) / cost × 100. */
export function investorPlPct(investor: Investor, navPerShare: number): number {
  if (investor.investmentAmount <= 0) return 0
  const value = investorValue(investor, navPerShare)
  return ((value - investor.investmentAmount) / investor.investmentAmount) * 100
}

/**
 * Metrics input. STEP 5: feeEvents (and trades) are accepted for call-site
 * convenience but the NAV math does not consume them — a fee deduction works
 * purely through the Portfolio Value it lowers. STEP 6 (overhaul): the portal
 * queues (fundRequests / supportTickets) are likewise not consumed here.
 * Literal call sites may omit all four fields; passing a full FundState also
 * stays valid.
 */
export type FundMetricsInput = Omit<
  FundState,
  | 'feeEvents'
  | 'trades'
  | 'fundRequests'
  | 'supportTickets'
  | 'signUpRequests'
  | 'systemLogs'
  | 'socialLinks'
  | 'teamMembers'
> & {
  trades?: Trade[]
  feeEvents?: FeeEvent[]
  fundRequests?: FundRequest[]
  supportTickets?: SupportTicket[]
  signUpRequests?: SignUpRequest[]
  systemLogs?: SystemLogEntry[]
  socialLinks?: SocialLink[]
}

export function computeFundMetrics(state: FundMetricsInput): FundMetrics {
  const { investors, txns, ledger, settings } = state

  const totalInvested = round2(investors.reduce((a, i) => a + i.investmentAmount, 0))
  const totalShares = investors.reduce((a, i) => a + i.shares, 0)
  // Watermark is derived from the journal (Task 1) — Σ of capital invested per
  // investor, unless the admin overrode it on the record (spec update).
  const totalWatermark = round2(
    investors.reduce((a, i) => a + investorWatermark(txns, i.id, i.watermarkOverride), 0)
  )
  const investorCount = investors.length

  const portfolioValue = round2(settings.portfolioValue)
  const bankBalance = ledgerBalance(ledger, 'BANK')
  const brokerBalance = ledgerBalance(ledger, 'BROKER')
  const cashDividendReceivables = round2(Number(settings.cashDividendReceivables) || 0)
  const otherAssets = round2(Number(settings.otherAssets) || 0)
  const payables = round2(Number(settings.payables) || 0)

  // ★ SPEC FORMULA (updated) — Net Asset (Fund NAV):
  //   Market Value of Equity Investments + Broker + Bank
  //   + Cash Dividend Receivables + Other Assets − Payables.
  // The management-fee accrual is intentionally NOT subtracted — fees are
  // tracked separately (Accounts → Management Fee) and a DEDUCTED fee already
  // lowered the Bank balance at the moment it was charged.
  const fundNav = round2(
    portfolioValue + bankBalance + brokerBalance + cashDividendReceivables + otherAssets - payables
  )

  // Remaining Investable Funds = Bank + Broker (deployable cash).
  const investableFunds = round2(bankBalance + brokerBalance)

  // Fund NAV/share — pooled across ALL shares (whole-fund basis; investor count
  // and share size are irrelevant to correctness — see guide §1.7).
  const navPerShare = totalShares > 1e-9 ? fundNav / totalShares : 0

  const profitAmount = round2(fundNav - totalInvested)
  const roi = totalInvested > 1e-9 ? (profitAmount / totalInvested) * 100 : 0
  const benchmarkReturn = Number(settings.benchmarkReturn) || 0

  // ★ SPEC FORMULAS — strict definitions, all rounded to 2 decimal places.
  const nepseReturn =
    Number(settings.nepseOpeningIndex) > 1e-9
      ? round2(
          ((Number(settings.latestNepseIndex) - Number(settings.nepseOpeningIndex)) /
            Number(settings.nepseOpeningIndex)) *
            100
        )
      : 0
  const fundRoi =
    Number(settings.fyOpeningNav) > 1e-9
      ? round2(((navPerShare - Number(settings.fyOpeningNav)) / Number(settings.fyOpeningNav)) * 100)
      : 0
  const alpha = round2(fundRoi - nepseReturn)

  return {
    totalInvested,
    totalShares,
    totalWatermark,
    investorCount,
    portfolioValue,
    bankBalance,
    brokerBalance,
    cashDividendReceivables,
    otherAssets,
    payables,
    fundNav,
    navPerShare,
    investableFunds,
    roi: round2(roi),
    benchmarkReturn,
    fundRoi,
    nepseReturn,
    alpha,
    profitAmount,
  }
}

// ---------------------------------------------------------------------------
// Risk:Reward helper — shared by the trade form UI and the importer.
// ---------------------------------------------------------------------------

export interface RiskRewardInput {
  entryPrice?: number
  takeProfit?: number
  stopLoss?: number
}

export interface RiskRewardSuggestion {
  /** The "X" in "1 : X", rounded 2dp. */
  ratio: number
  /** Reward per share (TP − entry). */
  reward: number
  /** Risk per share (entry − SL). */
  risk: number
}

/**
 * Defensive suggestion engine — fixes the historic bug where Risk:Reward
 * displayed "0" or disappeared: every input is coerced/validated and the UI
 * falls back to guidance text when a suggestion is impossible.
 */
export function suggestRiskReward(
  input: RiskRewardInput
): RiskRewardSuggestion | null {
  const entry = Number(input.entryPrice)
  const tp = Number(input.takeProfit)
  const sl = Number(input.stopLoss)

  const valid = [entry, tp, sl].every((v) => Number.isFinite(v) && v > 0)
  if (!valid) return null

  const reward = tp - entry // reward per share
  const risk = entry - sl // risk per share
  if (risk <= 0 || reward <= 0) return null

  const ratio = Math.round((reward / risk) * 100) / 100
  if (!Number.isFinite(ratio) || ratio <= 0) return null

  return { ratio, reward: Math.round(reward * 100) / 100, risk: Math.round(risk * 100) / 100 }
}

/** Format a ratio as "2.5", "2", "1.33" (trim trailing zeros). */
export function formatRatio(ratio: number): string {
  return String(Math.round(ratio * 100) / 100)
}

/** Exact helper line rendered under the Risk:Reward input. */
export function riskRewardHelperText(s: RiskRewardSuggestion): string {
  return `Suggested 1 : ${formatRatio(s.ratio)} — from Take Profit & Stop Loss (Rs ${s.reward} vs Rs ${s.risk}) · editable`
}
