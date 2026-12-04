// ============================================================================
// KGF FY 83/84 — Share movement math (PURE functions, flow-neutral)
//
// CORE RULE (do not regress — see IMPLEMENTATION_GUIDE.md §6):
//   Shares are ALWAYS issued/redeemed at the CURRENT fund NAV/share, and the
//   cash moved simultaneously adjusts the fund's Portfolio Value. This makes
//   every money event flow-neutral: NAV/share, ROI and Alpha are mathematically
//   unchanged by redemptions/subscriptions (only by market moves, which the
//   admin records via the manual Portfolio Value input).
//
//   Issuing at the investor's ORIGINAL Entry NAV instead would dilute NAV/share
//   and crash Alpha — that bug was fixed and must stay fixed.
// ============================================================================

import { round2, round6 } from './format'
import type { Investor, InvestorTxn, RedeemSlice, TxnKind, TxnType } from './types'

/**
 * STEP 4 — precomputed FIFO redemption plan (from fifo.ts) applied to a WITHDRAW
 * row. The investor receives `netPayable` (gross − exit load); the load is
 * retained by the fund, so the fund's Portfolio Value only drops by the NET
 * payout. Cost-basis reduction stays proportional to the shares redeemed.
 */
export interface WithdrawFifoPlan {
  netPayable: number
  totalPenalty: number
  slices: RedeemSlice[]
}

export interface InvestorShareState {
  shares: number
  investmentAmount: number
}

export interface TxnDeltaInput {
  investorId: string
  date: string
  type: TxnType
  kind: TxnKind
  /** DEPOSIT: cash added by investor. WITHDRAW: number of shares redeemed. */
  quantity: number
  /** Fund NAV/share BEFORE the transaction. */
  navPerShare: number
  note?: string
  /** STEP 4: FIFO plan for a WITHDRAW (net payout + exit load + lot slices). */
  fifoPlan?: WithdrawFifoPlan
}

export interface TxnDeltaResult {
  txn: Omit<InvestorTxn, 'id'>
  investorAfter: InvestorShareState
  /** Signed change to settings.portfolioValue (fund cash effect). */
  fundDelta: number
  warnings: string[]
}

// ---------------------------------------------------------------------------
// ★ STRICT GLOBAL SHARE RULE (Task 1 spec — single source of truth):
//
//     shares = investment_amount / entry_nav
//
//   Every code path that creates or edits an investor MUST satisfy this
//   equation. The only permitted inverse solve is `entryNavFromShares`, used
//   when a historical sheet provides shares without an Entry NAV.
// ---------------------------------------------------------------------------

/** shares = investment_amount / entry_nav, rounded to 6dp. Throws on bad inputs. */
export function sharesFromInvestment(investmentAmount: number, entryNav: number): number {
  const amount = Number(investmentAmount)
  const nav = Number(entryNav)
  if (!Number.isFinite(nav) || nav <= 0) {
    throw new Error('Entry NAV must be a positive number to calculate shares.')
  }
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Investment amount must be a non-negative number.')
  }
  return round6(amount / nav)
}

/** Inverse solve: entry NAV implied by cash + shares (historical sheet rows). 0 when unusable. */
export function entryNavFromShares(investmentAmount: number, shares: number): number {
  const s = Number(shares)
  if (!Number.isFinite(s) || s <= 0) return 0
  const amount = Number(investmentAmount)
  if (!Number.isFinite(amount) || amount <= 0) return 0
  // FULL float precision — rounding here would break the strict round-trip
  // `sharesFromInvestment(amount, entryNavFromShares(amount, shares)) === shares`.
  return amount / s
}

/**
 * Live average cost NAV: entryNav = investmentAmount ÷ shares.
 * Recomputed after EVERY money event / edit so the strict rule
 * `shares = investment_amount / entry_nav` holds at all times.
 * Stored at FULL float precision (never rounded — display formats to 2dp via
 * `rs()`); the ORIGINAL first-entry NAV remains preserved on the investor's
 * 'initial' Money History row (navAtTxn) for audit purposes.
 */
export function averageEntryNav(investmentAmount: number, shares: number, fallback: number): number {
  const amount = Number(investmentAmount)
  const s = Number(shares)
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(s) || s <= 1e-9) return fallback
  return amount / s
}

/**
 * ★ STRICT EDIT PARSER (Task 1 — "Edit Investor" payload fix).
 * Coerces the incoming patch defensively and then ENFORCES the strict share
 * rule: `shares` is always recomputed as investmentAmount ÷ entryNav and can
 * never drift into an inconsistent state again.
 *
 * Behavior on garbage payloads:
 *  - non-finite / negative amount  → keeps the current amount (never NaN-poisons)
 *  - non-finite / ≤ 0 entryNav     → keeps the current entryNav
 *  - amount = 0                    → shares = 0 (full-exit semantics)
 *  - amount > 0 but entryNav ≤ 0 (legacy bad record) → keeps current shares
 *
 * A `shares` key in the patch is intentionally IGNORED — the strict rule makes
 * it a derived value, never an input.
 */
export function applyInvestorEdit(current: Investor, patch: Partial<Investor>): Investor {
  const next: Investor = { ...current, ...patch }

  const rawAmount = patch.investmentAmount !== undefined ? Number(patch.investmentAmount) : current.investmentAmount
  const amount = Number.isFinite(rawAmount) && rawAmount >= 0 ? round2(rawAmount) : current.investmentAmount

  const rawNav = patch.entryNav !== undefined ? Number(patch.entryNav) : current.entryNav
  // Kept at FULL precision — entryNav is the average cost NAV and any rounding
  // here would visibly shift the derived shares on an unrelated field edit.
  const entryNav = Number.isFinite(rawNav) && rawNav > 0 ? rawNav : current.entryNav

  next.investmentAmount = amount
  next.entryNav = entryNav
  next.shares =
    amount <= 0 ? 0 : entryNav > 0 ? sharesFromInvestment(amount, entryNav) : current.shares

  return next
}

/**
 * Rebuild the 'initial' journal row(s) after an admin edit so the journal stays
 * internally consistent:
 *   Σ costDelta  = investor.investmentAmount   (cost basis invariant)
 *   Σ sharesDelta = investor.shares            (share invariant)
 * The opening row carries ONLY the initial entry's contribution — the total
 * minus every non-initial row's delta — so later Add Money rows are never
 * double-counted into the derived Watermark (Σ DEPOSIT amounts).
 * Its NAV snapshot is refreshed to the current average entry NAV.
 */
export function syncInitialTxnRows(txns: InvestorTxn[], investor: Investor): InvestorTxn[] {
  const others = txns.filter((t) => t.investorId === investor.id && t.kind !== 'initial')
  const othersCost = round2(others.reduce((a, t) => a + t.costDelta, 0))
  const othersShares = round6(others.reduce((a, t) => a + t.sharesDelta, 0))
  const initialCost = Math.max(0, round2(investor.investmentAmount - othersCost))
  const initialShares = round6(investor.shares - othersShares)
  return txns.map((t) =>
    t.investorId === investor.id && t.kind === 'initial'
      ? {
          ...t,
          amount: initialCost,
          sharesDelta: initialShares,
          costDelta: initialCost,
          navAtTxn: investor.entryNav,
        }
      : t
  )
}

/**
 * Compute the exact deltas for a money event.
 * - DEPOSIT  : issue shares = cash / NAV/share; cost basis += cash; fund += cash.
 * - WITHDRAW : payout = sharesOut × NAV/share; cost basis reduced proportionally; fund −= payout.
 */
export function computeTxnDelta(
  before: InvestorShareState,
  input: TxnDeltaInput
): TxnDeltaResult {
  const warnings: string[] = []
  const nav = Number(input.navPerShare)

  if (!Number.isFinite(nav) || nav <= 0) {
    throw new Error('Fund NAV/share must be a positive number before recording money events.')
  }

  if (input.type === 'DEPOSIT') {
    const cash = round2(input.quantity)
    if (!Number.isFinite(cash) || cash <= 0) throw new Error('Deposit amount must be greater than zero.')

    // Strict rule: shares = cash ÷ entry NAV (entry NAV = current fund NAV/share).
    const sharesIssued = sharesFromInvestment(cash, nav)
    const investorAfter: InvestorShareState = {
      shares: round6(before.shares + sharesIssued),
      investmentAmount: round2(before.investmentAmount + cash),
    }
    return {
      txn: {
        investorId: input.investorId,
        date: input.date,
        type: 'DEPOSIT',
        kind: input.kind,
        amount: cash,
        sharesDelta: sharesIssued,
        costDelta: cash,
        fundDelta: input.kind === 'initial' ? 0 : cash,
        navAtTxn: round2(nav),
        note: input.note,
      },
      investorAfter,
      fundDelta: input.kind === 'initial' ? 0 : cash,
      warnings,
    }
  }

  // WITHDRAW — quantity is SHARES.
  const sharesOut = round6(input.quantity)
  if (!Number.isFinite(sharesOut) || sharesOut <= 0) {
    throw new Error('Shares to withdraw must be greater than zero.')
  }
  if (sharesOut > before.shares + 1e-9) {
    throw new Error(`Cannot withdraw ${sharesOut} shares — the investor only holds ${before.shares}.`)
  }

  // Payout: gross market value, or the FIFO net (gross − 2% exit load on the
  // penalized lots only) when a plan is supplied. The load is retained by the
  // fund → the fund only loses the NET cash.
  const grossPayout = round2(sharesOut * nav)
  const payout = input.fifoPlan ? input.fifoPlan.netPayable : grossPayout
  const costShare = before.shares > 0 ? sharesOut / before.shares : 0
  const costReduced = round2(before.investmentAmount * costShare)
  const remainingShares = round6(before.shares - sharesOut)
  const isFullExit = remainingShares <= 1e-6

  // Full exit — drop any float dust so the investor cleanly holds 0 shares / 0 cost.
  const investorAfter: InvestorShareState = {
    shares: isFullExit ? 0 : remainingShares,
    investmentAmount: isFullExit ? 0 : round2(before.investmentAmount - costReduced),
  }
  if (isFullExit) {
    warnings.push('Full exit: the investor now holds 0 shares and their cost basis is zeroed.')
  }

  return {
    txn: {
      investorId: input.investorId,
      date: input.date,
      type: 'WITHDRAW',
      kind: input.kind,
      amount: payout,
      sharesDelta: -sharesOut,
      costDelta: -costReduced,
      fundDelta: input.kind === 'initial' ? 0 : -payout,
      navAtTxn: round2(nav),
      note: input.note,
      ...(input.fifoPlan
        ? { exitLoad: input.fifoPlan.totalPenalty, slices: input.fifoPlan.slices }
        : {}),
    },
    investorAfter,
    fundDelta: input.kind === 'initial' ? 0 : -payout,
    warnings,
  }
}

/**
 * Exact reverse of a previously applied txn (used when deleting a Money History row).
 * Returns the investor state and fund delta to apply (negated deltas of the txn).
 */
export function reverseTxn(
  before: InvestorShareState,
  txn: InvestorTxn
): { investorAfter: InvestorShareState; fundDelta: number } {
  return {
    investorAfter: {
      shares: round6(before.shares - txn.sharesDelta),
      investmentAmount: round2(before.investmentAmount - txn.costDelta),
    },
    fundDelta: -txn.fundDelta,
  }
}
