// ============================================================================
// KGF FY 83/84 — Management-fee accrual math (STEP 5, PURE functions)
//
// Spec formula (per day):   dailyFee = (Fund NAV × feeRate% ÷ 100) ÷ 365
//   • Fund NAV (AUM) = Portfolio Value + Bank + Broker — computed by
//     computeFundMetrics(); this module only receives the ready number.
//   • The fee ACCRUES per day (display-only, never auto-charged). Actual cash
//     leaves the fund ONLY when the admin presses "Deduct Accrued Fee" and
//     confirms the modal (deductManagementFee in store.ts).
//   • Same safety philosophy as STEP 4 lot dates: an unparseable or future
//     date can NEVER produce an accrual — the app refuses instead of guessing.
// ============================================================================

import { round2 } from './format'

export const DEFAULT_MANAGEMENT_FEE_PCT = 2
export const MS_PER_DAY = 86_400_000
export const DAYS_PER_YEAR = 365

/** Strict ISO calendar date (yyyy-mm-dd) — what <input type="date"> produces. */
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** True only for real yyyy-mm-dd strings (Bikram-Sambat strings fail on purpose). */
export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !ISO_DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime())
}

/**
 * Whole days from `throughIso` (exclusive) to `todayIso` (inclusive end),
 * i.e. the days that have accrued since the last deduction. Returns 0 when
 * either date is unparseable, empty, or in the wrong order — a fee can never
 * be computed on bad data (mirrors STEP 4's unparseable-lot-date policy).
 */
export function accruedDays(throughIso: string | null | undefined, todayIso: string): number {
  if (!isIsoDate(throughIso) || !isIsoDate(todayIso)) return 0
  const through = new Date(`${throughIso}T00:00:00Z`).getTime()
  const today = new Date(`${todayIso}T00:00:00Z`).getTime()
  const diff = Math.floor((today - through) / MS_PER_DAY)
  return diff > 0 ? diff : 0
}

/** Daily fee at the CURRENT Fund NAV: (NAV × pct/100) ÷ 365, rounded 2dp. */
export function dailyManagementFee(fundNav: number, feePct: number): number {
  const nav = Number(fundNav)
  const pctNum = Number(feePct)
  if (!Number.isFinite(nav) || nav <= 0 || !Number.isFinite(pctNum) || pctNum <= 0) return 0
  return round2((nav * (pctNum / 100)) / DAYS_PER_YEAR)
}

export interface AccruedFee {
  /** Days elapsed since the fee was last brought up to date (≥ 0). */
  days: number
  /** Daily fee at the current Fund NAV (2dp). */
  dailyFee: number
  /** Total accrued = dailyFee × days (2dp) — exactly what a deduction charges. */
  amount: number
  /** The date the accrual runs from (feeAccruedThrough ?? feeTrackingStart). */
  throughDate: string | null
}

/** Full accrual preview for the Dashboard card + the deduction confirm modal. */
export function accruedManagementFee(
  fundNav: number,
  feePct: number,
  throughIso: string | null | undefined,
  todayIso: string
): AccruedFee {
  const dailyFee = dailyManagementFee(fundNav, feePct)
  const days = accruedDays(throughIso, todayIso)
  return {
    days,
    dailyFee,
    amount: round2(dailyFee * days),
    throughDate: isIsoDate(throughIso) ? throughIso : null,
  }
}

/** Clamp the fee rate to a sane range (0–100 % p.a.). Garbage → default. */
export function clampFeePct(v: number): number {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return DEFAULT_MANAGEMENT_FEE_PCT
  return Math.min(n, 100)
}
