// ============================================================================
// KGF FY 83/84 — Stock holdings engine (SPEC UPDATE — pure functions)
//
// Rebuilds the fund's CURRENT stock holdings from the Trade Log journal:
//   BUY     → units += q,  cost += q × price
//   BONUS   → units += q,  cost unchanged  (free shares → avg cost falls)
//   SELL    → units −= q,  cost −= avgCost × q   (average-cost method)
//   DIVIDEND→ cash income only, never touches units/cost
//
// Two consumers:
//  1. Portfolio Analysis — per-symbol table (units, avg cost, market price,
//     total cost, current value, P/L) + stock-wise / sector-wise allocation.
//  2. Oversell validation — a SELL can never exceed the units held at that
//     point in time (requirement: warning/validation alert on the Trade Log).
// ============================================================================

import { round2, round6 } from './format'
import { tradeTotal } from './types'
import type { Trade, TradeSide } from './types'

/** Normalized side guard for persisted legacy rows. */
function normalizeSide(side: TradeSide | string | undefined): TradeSide {
  return side === 'SELL' || side === 'BONUS' || side === 'DIVIDEND' ? side : 'BUY'
}

/** Chronological order: date asc, ties broken by journal order (a.id fallback). */
function chronological(trades: Trade[]): Trade[] {
  return [...trades].sort(
    (a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id)
  )
}

/** One symbol's rebuilt holding. */
export interface StockHolding {
  symbol: string
  /** Current units held (BUY + BONUS − SELL). */
  units: number
  /** Remaining cost basis of the units still held (average-cost method). */
  totalCost: number
  /** totalCost ÷ units (0 when units is 0). */
  averageCost: number
  /** Latest BUY/SELL trade price of the symbol (fallback market price). */
  lastTradePrice: number
  /** Sector of the most recent trade carrying the symbol (for sector allocation). */
  sector: string
}

/**
 * Simulate the journal for ONE symbol (optionally excluding a trade id — used
 * when validating an edit) and return the resulting holding plus whether any
 * SELL went below the units held at that moment.
 */
function simulateSymbol(
  trades: Trade[],
  symbol: string,
  excludeId?: string
): { holding: StockHolding; oversellAt: Trade | null } {
  const rows = chronological(trades).filter(
    (t) => t.symbol.toUpperCase() === symbol.toUpperCase() && t.id !== excludeId
  )
  let units = 0
  let cost = 0
  let lastTradePrice = 0
  let sector = ''
  let oversellAt: Trade | null = null

  for (const t of rows) {
    const side = normalizeSide(t.side)
    const q = Number(t.quantity) || 0
    const p = Number(t.entryPrice) || 0
    if (side === 'BUY') {
      units = round6(units + q)
      cost = round2(cost + q * p)
      lastTradePrice = p
      sector = t.sector || sector
    } else if (side === 'BONUS') {
      units = round6(units + q)
      cost = round2(cost) // zero-cost shares — average cost falls
      sector = t.sector || sector
    } else if (side === 'SELL') {
      const avg = units > 1e-9 ? cost / units : 0
      if (q > units + 1e-9) {
        oversellAt = t // attempted to sell more than held
      }
      const take = Math.min(q, Math.max(0, units)) // cost leaves only for units actually held
      cost = round2(Math.max(0, cost - avg * take))
      units = round6(Math.max(0, units - q))
      lastTradePrice = p
      sector = t.sector || sector
    } else {
      // DIVIDEND — cash income; no unit/cost movement.
      sector = t.sector || sector
    }
  }

  return {
    holding: {
      symbol: symbol.toUpperCase(),
      units,
      totalCost: cost,
      averageCost: units > 1e-9 ? round6(cost / units) : 0,
      lastTradePrice,
      sector,
    },
    oversellAt,
  }
}

/** All symbols present in the journal, each rebuilt to its current holding. */
export function computeHoldings(trades: Trade[]): StockHolding[] {
  const symbols = new Set(trades.map((t) => t.symbol.toUpperCase()))
  return [...symbols]
    .map((s) => simulateSymbol(trades, s).holding)
    .filter((h) => h.units > 1e-9 || h.totalCost > 0.005)
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
}

/** Convenience: current units held of ONE symbol. */
export function unitsHeld(trades: Trade[], symbol: string): number {
  return simulateSymbol(trades, symbol).holding.units
}

/**
 * ★ OVERSELL VALIDATION (requirement 5). Returns an error message when the
 * journal (with `excludeId` removed — the trade currently being edited) leaves
 * any SELL uncovered for `symbol`. Pure — the trade form calls this with the
 * hypothetical outcome of the add/edit before committing.
 */
export function oversellError(trades: Trade[], symbol: string, excludeId?: string): string | null {
  const { oversellAt, holding } = simulateSymbol(trades, symbol, excludeId)
  if (oversellAt) {
    return `Cannot sell more units than currently held — the Trade Log shows fewer ${symbol.toUpperCase()} units than this SELL needs. Check the share quantity or record a BUY / BONUS first.`
  }
  if (holding.units < -1e-9) {
    return `This entry would leave ${symbol.toUpperCase()} holdings negative.`
  }
  return null
}

// ---------------------------------------------------------------------------
// Portfolio Analysis rows (requirement 5 — summary table + pie data)
// ---------------------------------------------------------------------------

export interface AnalysisRow {
  symbol: string
  sector: string
  units: number
  averageCost: number
  /** Manual price from settings.stockPrices, else the latest trade price, else avg cost. */
  marketPrice: number
  totalCost: number
  currentValue: number
  plAmount: number
  plPct: number
  /** Weight of this stock in the portfolio's total current value (%). */
  weightPct: number
}

export interface PortfolioAnalysis {
  rows: AnalysisRow[]
  /** Aggregated by sector (sector-wise allocation pie). */
  sectorRows: { sector: string; value: number; weightPct: number }[]
  totalCost: number
  totalValue: number
  totalPl: number
  totalPlPct: number
}

/**
 * Build the full Portfolio Analysis. `manualPrices` is settings.stockPrices
 * (symbol → admin-entered current market price). A symbol without a manual
 * price falls back to its latest BUY/SELL trade price, then to average cost.
 */
export function computePortfolioAnalysis(
  trades: Trade[],
  manualPrices: Record<string, number> | undefined
): PortfolioAnalysis {
  const prices = manualPrices ?? {}
  const holdings = computeHoldings(trades)

  const rows: AnalysisRow[] = holdings.map((h) => {
    const manual = Number(prices[h.symbol])
    const marketPrice =
      Number.isFinite(manual) && manual > 0 ? manual : h.lastTradePrice > 0 ? h.lastTradePrice : h.averageCost
    const currentValue = round2(h.units * marketPrice)
    const plAmount = round2(currentValue - h.totalCost)
    return {
      symbol: h.symbol,
      sector: h.sector || 'OTHERS',
      units: h.units,
      averageCost: round2(h.averageCost),
      marketPrice: round2(marketPrice),
      totalCost: h.totalCost,
      currentValue,
      plAmount,
      plPct: h.totalCost > 0.005 ? round2((plAmount / h.totalCost) * 100) : 0,
      weightPct: 0, // filled below once the total is known
    }
  })

  const totalValue = round2(rows.reduce((a, r) => a + r.currentValue, 0))
  const totalCost = round2(rows.reduce((a, r) => a + r.totalCost, 0))
  for (const r of rows) {
    r.weightPct = totalValue > 0.005 ? round2((r.currentValue / totalValue) * 100) : 0
  }

  // Sector-wise aggregation (by current value).
  const sectorMap = new Map<string, number>()
  for (const r of rows) sectorMap.set(r.sector, round2((sectorMap.get(r.sector) ?? 0) + r.currentValue))
  const sectorRows = [...sectorMap.entries()]
    .map(([sector, value]) => ({
      sector,
      value,
      weightPct: totalValue > 0.005 ? round2((value / totalValue) * 100) : 0,
    }))
    .sort((a, b) => b.value - a.value)

  const totalPl = round2(totalValue - totalCost)
  return {
    rows,
    sectorRows,
    totalCost,
    totalValue,
    totalPl,
    totalPlPct: totalCost > 0.005 ? round2((totalPl / totalCost) * 100) : 0,
  }
}

/** Re-export for convenience so UI code has one import site. */
export { tradeTotal, normalizeSide as normalizeTradeSide }
