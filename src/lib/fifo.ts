// ============================================================================
// KGF FY 83/84 — FIFO lot tracking & exit-load planning (STEP 4, PURE functions)
//
// SPEC:
//   • Redemption consumes the OLDEST lots first (FIFO).
//   • A 2% exit load applies to the redemption amount AFTER management fees —
//     i.e. on the CURRENT NAV/share, which already reflects any management-fee
//     deductions taken (STEP 5 events lower the NAV before redemption).
//   • The load ONLY hits lots still inside the penalty window
//     (settings.penaltyWindowDays, default 180 days). Example from the spec:
//     redeem 600 units in August → 500 bought in Jan (held 226d) are free,
//     100 bought in June (held 75d) pay 2% — ONLY on that slice's value.
//   • The load is retained by the fund: the investor receives
//     net = gross − load, and the fund's Portfolio Value drops by net only.
//
// DATE POLICY (no guessing): lot dates may be raw Bikram-Sambat strings
// ("Magh 15, 2082") that JS cannot parse. Such lots sort OLDEST for FIFO
// ordering but are charged NO penalty and flagged `dateUnparseable` so the
// admin sees the caveat in the redemption preview.
// ============================================================================

import { round2, round6 } from './format'
import type { InvestorTxn, RedeemSlice } from './types'

/** Exit load rate: 2% of the penalized slices' market value. */
export const EXIT_LOAD_RATE = 0.02

/** Default penalty window: 180 days (6 months) — matches the spec example. */
export const DEFAULT_PENALTY_WINDOW_DAYS = 180

const DAY_MS = 86_400_000

export interface FifoLot {
  /** Money History DEPOSIT row this lot came from. */
  txnId: string
  /** Raw journal date (as recorded — may be non-ISO). */
  date: string
  /** Parsed epoch ms; null when the date is unparseable. */
  timestamp: number | null
  /** Shares still held from this lot (after prior redemptions consumed FIFO). */
  shares: number
  /** Lot entry NAV (cost per share) — audit snapshot. */
  entryNavPerShare: number
}

export interface FifoRedemptionPlan {
  slices: RedeemSlice[]
  /** Total shares consumed across slices (≈ requested). */
  totalShares: number
  /** Gross redemption value: totalShares × NAV/share. */
  totalAmount: number
  /** Total 2% exit load (Rs) — sum of penalized slices only. */
  totalPenalty: number
  /** Cash the investor actually receives: totalAmount − totalPenalty. */
  netPayable: number
  /** Requested more shares than the investor holds. */
  insufficient: boolean
  /** Shares still held after the redemption. */
  remainingShares: number
}

/** Sort key: unparseable dates sort OLDEST (FIFO-safe for imported history). */
function lotTimestamp(raw: string): number | null {
  const ts = Date.parse(raw)
  return Number.isFinite(ts) ? ts : null
}

/**
 * Rebuild the investor's remaining FIFO lots from the Money History journal.
 * DEPOSIT rows open lots; WITHDRAW rows consume them FIFO — so the derived
 * lots always reflect every past redemption without any extra stored state.
 */
export function buildFifoLots(txns: InvestorTxn[], investorId: string): FifoLot[] {
  const rows = txns
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => t.investorId === investorId)

  rows.sort((a, b) => {
    const ta = lotTimestamp(a.t.date)
    const tb = lotTimestamp(b.t.date)
    // Unparseable → oldest (null sorts first); stable by journal order.
    if (ta === null && tb === null) return a.idx - b.idx
    if (ta === null) return -1
    if (tb === null) return 1
    if (ta !== tb) return ta - tb
    return a.idx - b.idx
  })

  const lots: FifoLot[] = []
  for (const { t } of rows) {
    if (t.type === 'DEPOSIT') {
      const shares = round6(t.sharesDelta)
      if (shares <= 1e-9) continue
      const perShare = t.sharesDelta > 0 ? t.amount / t.sharesDelta : 0
      lots.push({
        txnId: t.id,
        date: t.date,
        timestamp: lotTimestamp(t.date),
        shares,
        entryNavPerShare: Number.isFinite(perShare) && perShare > 0 ? perShare : t.navAtTxn,
      })
    } else {
      // WITHDRAW — consume from the front (FIFO), mirroring past redemptions.
      let need = round6(Math.abs(t.sharesDelta))
      while (need > 1e-9 && lots.length > 0) {
        const lot = lots[0]
        const take = Math.min(lot.shares, need)
        lot.shares = round6(lot.shares - take)
        need = round6(need - take)
        if (lot.shares <= 1e-9) lots.shift()
      }
    }
  }
  return lots
}

/**
 * Plan a FIFO redemption: split `sharesToRedeem` across the lots, value every
 * slice at the CURRENT NAV/share, and charge the exit load only on slices from
 * lots younger than `penaltyWindowDays` (age < window ⇒ penalized; a lot held
 * exactly `windowDays` is penalty-free).
 */
export function planFifoRedemption(
  lots: FifoLot[],
  sharesToRedeem: number,
  navPerShare: number,
  redeemDate: string,
  penaltyWindowDays: number,
  exitLoadRate: number = EXIT_LOAD_RATE
): FifoRedemptionPlan {
  const nav = Number(navPerShare)
  const want = round6(Number(sharesToRedeem))
  const windowDays = Number(penaltyWindowDays)

  if (!Number.isFinite(nav) || nav <= 0) {
    throw new Error('Fund NAV/share must be a positive number before redeeming.')
  }
  if (!Number.isFinite(want) || want <= 0) {
    throw new Error('Shares to redeem must be greater than zero.')
  }

  const available = round6(lots.reduce((a, l) => a + l.shares, 0))
  if (want > available + 1e-9) {
    return {
      slices: [],
      totalShares: 0,
      totalAmount: 0,
      totalPenalty: 0,
      netPayable: 0,
      insufficient: true,
      remainingShares: available,
    }
  }

  const parsedRedeem = Date.parse(redeemDate)
  // Redemption date should always be a valid yyyy-mm-dd from the UI; fall back
  // to "now" defensively so age math can never produce NaN.
  const redeemTs = Number.isFinite(parsedRedeem) ? parsedRedeem : Date.now()

  const slices: RedeemSlice[] = []
  let need = want
  for (const lot of lots) {
    if (need <= 1e-9) break
    const take = round6(Math.min(lot.shares, need))
    if (take <= 0) continue

    const amount = round2(take * nav)
    let penalized = false
    let heldDays = 0
    let dateUnparseable = false
    if (lot.timestamp === null) {
      dateUnparseable = true // policy: unparseable lot dates are never penalized
    } else {
      heldDays = Math.max(0, Math.floor((redeemTs - lot.timestamp) / DAY_MS))
      penalized = heldDays < windowDays
    }
    const penalty = penalized ? round2(amount * exitLoadRate) : 0

    slices.push({
      lotTxnId: lot.txnId,
      lotDate: lot.date,
      shares: take,
      amount,
      penalized,
      penalty,
      heldDays,
      ...(dateUnparseable ? { dateUnparseable: true } : {}),
    })
    need = round6(need - take)
  }

  const totalShares = round6(slices.reduce((a, s) => a + s.shares, 0))
  const totalAmount = round2(slices.reduce((a, s) => a + s.amount, 0))
  const totalPenalty = round2(slices.reduce((a, s) => a + s.penalty, 0))
  const netPayable = round2(totalAmount - totalPenalty)

  return {
    slices,
    totalShares,
    totalAmount,
    totalPenalty,
    netPayable,
    insufficient: false,
    remainingShares: round6(available - totalShares),
  }
}
