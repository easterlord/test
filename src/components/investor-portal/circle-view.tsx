'use client'

// ============================================================================
// Investor Portal — STEP 6 "circle view": a secondary, toggle-able radial
// summary of the investor's holding (share of fund + unrealized P/L gauge).
// Pure inline SVG — no chart dependency. It is OPT-IN: the default dashboard
// view is the plain cards/stat-chip grid.
// ============================================================================

import { rs, pct } from '@/lib/format'

interface CircleViewProps {
  investorName: string
  /** Investor's current market value (shares × NAV/share). */
  value: number
  /** Whole-fund NAV (PV + Bank + Broker). */
  fundNav: number
  /** Unrealized P/L in percent. */
  plPct: number
  /** Unrealized P/L in Rs. */
  plAmount: number
}

function polarToCartesian(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }
}

/** Clockwise arc from startDeg to endDeg (0° = 12 o'clock). */
function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = polarToCartesian(cx, cy, r, startDeg)
  const end = polarToCartesian(cx, cy, r, endDeg)
  const largeArc = endDeg - startDeg <= 180 ? 0 : 1
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y}`
}

export function InvestorCircleView({ investorName, value, fundNav, plPct, plAmount }: CircleViewProps) {
  const sharePct = fundNav > 0 ? Math.min(100, Math.max(0, (value / fundNav) * 100)) : 0
  const sweep = (sharePct / 100) * 359.99
  const plSweep = (Math.min(Math.abs(plPct), 100) / 100) * 359.99
  const plColor = plPct >= 0 ? '#34d399' : '#fb7185'
  const others = Math.max(0, fundNav - value)

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-center sm:gap-8">
      <svg viewBox="0 0 220 220" className="h-52 w-52 shrink-0" role="img" aria-label="Holding circle view">
        {/* tracks */}
        <circle cx="110" cy="110" r="92" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="18" />
        <circle cx="110" cy="110" r="66" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="13" />
        {/* outer ring — my share of the fund */}
        {sharePct >= 99.95 ? (
          <circle cx="110" cy="110" r="92" fill="none" stroke="#F97316" strokeWidth="18" strokeLinecap="round" />
        ) : (
          <path d={describeArc(110, 110, 92, 0, sweep)} fill="none" stroke="#F97316" strokeWidth="18" strokeLinecap="round" />
        )}
        {/* inner ring — unrealized P/L gauge */}
        {Math.abs(plPct) > 0.05 ? (
          <path d={describeArc(110, 110, 66, 0, plSweep)} fill="none" stroke={plColor} strokeWidth="13" strokeLinecap="round" />
        ) : null}
        {/* center labels */}
        <text x="110" y="104" textAnchor="middle" className="fill-white text-[26px] font-bold tabular-nums">
          {pct(sharePct, 2)}
        </text>
        <text x="110" y="124" textAnchor="middle" className="fill-slate-400 text-[10px] font-semibold uppercase tracking-widest">
          of fund NAV
        </text>
        <text x="110" y="142" textAnchor="middle" className="text-[11px] font-bold" fill={plColor}>
          {pct(plPct, 2)} P/L
        </text>
      </svg>

      <div className="w-full max-w-xs space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Legend</p>
        <div className="flex items-center justify-between rounded-md border border-white/10 bg-white/5 px-3 py-2">
          <span className="flex items-center gap-2 text-sm text-slate-200">
            <span className="h-2.5 w-2.5 rounded-full bg-[#F97316]" /> {investorName.split(' ')[0]}&apos;s value
          </span>
          <span className="text-sm font-bold tabular-nums text-white">{rs(value)}</span>
        </div>
        <div className="flex items-center justify-between rounded-md border border-white/10 bg-white/5 px-3 py-2">
          <span className="flex items-center gap-2 text-sm text-slate-200">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Other investors
          </span>
          <span className="text-sm font-bold tabular-nums text-white">{rs(others)}</span>
        </div>
        <div className="flex items-center justify-between rounded-md border border-white/10 bg-white/5 px-3 py-2">
          <span className="flex items-center gap-2 text-sm text-slate-200">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: plColor }} /> Unrealized P/L
          </span>
          <span className="text-sm font-bold tabular-nums" style={{ color: plColor }}>
            {plAmount >= 0 ? '+' : ''}
            {rs(plAmount)}
          </span>
        </div>
        <p className="pt-1 text-[11px] text-slate-500">
          Outer ring: your slice of the fund NAV. Inner ring: unrealized P/L gauge (full circle ≈
          +100%).
        </p>
      </div>
    </div>
  )
}
