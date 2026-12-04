'use client'

// ============================================================================
// ADMIN MODULE: Executive Dashboard
// - KPI cards (white header / orange body)
// - ★ SPEC UPDATE — CARD HIERARCHY: only NAV/Share, Fund ROI, Alpha and
//   Remaining Investable Funds get the primary spotlight (large cards);
//   every other KPI renders compact. New cards: TOTAL SHARES and REMAINING
//   INVESTABLE FUNDS (Bank + Broker). "PORTFOLIO VALUE" is renamed
//   "MARKET VALUE OF EQUITY INVESTMENTS".
// - PERFORMANCE FORMULAS (strict, 2dp %):
//     NEPSE Return (%) = (Latest Index − Opening Index) / Opening Index × 100
//     Fund ROI (%)     = (Latest NAV − FY Opening NAV) / FY Opening NAV × 100
//     Alpha (%)        = Fund ROI − NEPSE Return
// - ★ SPEC UPDATE — LOCKED BENCHMARK INPUTS: BOTH the NEPSE Opening Index and
//   the Fiscal Year Opening NAV sit behind edit toggles (yearly-only inputs).
// - ★ SPEC UPDATE — FUND NAV BREAKDOWN (Net Asset formula):
//     Net Asset = Market Value of Equity Investments + Broker + Bank
//               + Cash Dividend Receivables + Other Assets − Payables
//   The management fee is NOT subtracted here — fees are tracked separately
//   in Accounts → Management Fee. Payables / receivables / other assets are
//   first-class manual inputs.
// - Management-fee management moved to Accounts → Management Fee tab.
// - Admin Control Panel: Social Media manager.
// ============================================================================

import { useState } from 'react'
import {
  Info,
  Lock,
  LockOpen,
  Save,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useFundStore } from '@/lib/store'
import { computeFundMetrics } from '@/lib/metrics'
import { dateInputValue, kgfDate, pct, rs } from '@/lib/format'
import type { SocialLink } from '@/lib/types'
import { KgfBanner, KpiCard, SectionCard, SocialIcon, StatChip, useHydrated } from '@/components/kgf/shared'
import { SignUpContentManager } from '@/components/kgf/dashboard/signup-content-manager'
import { useToast } from '@/hooks/use-toast'

export function DashboardModule() {
  useHydrated()
  const investors = useFundStore((s) => s.investors)
  const txns = useFundStore((s) => s.txns)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)
  const setPortfolioValue = useFundStore((s) => s.setPortfolioValue)
  const setPenaltyWindowDays = useFundStore((s) => s.setPenaltyWindowDays)
  const setNepseOpeningIndex = useFundStore((s) => s.setNepseOpeningIndex)
  const setNepseOpeningIndexLocked = useFundStore((s) => s.setNepseOpeningIndexLocked)
  const setLatestNepseIndex = useFundStore((s) => s.setLatestNepseIndex)
  const setFyOpeningNav = useFundStore((s) => s.setFyOpeningNav)
  const setFyOpeningNavLocked = useFundStore((s) => s.setFyOpeningNavLocked)
  const setPayables = useFundStore((s) => s.setPayables)
  const setCashDividendReceivables = useFundStore((s) => s.setCashDividendReceivables)
  const setOtherAssets = useFundStore((s) => s.setOtherAssets)
  const { toast } = useToast()

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })

  const [pvInput, setPvInput] = useState(String(settings.portfolioValue))
  const [windowInput, setWindowInput] = useState(String(settings.penaltyWindowDays))
  const [openIdxInput, setOpenIdxInput] = useState(String(settings.nepseOpeningIndex))
  const [latestIdxInput, setLatestIdxInput] = useState(String(settings.latestNepseIndex))
  const [fyNavInput, setFyNavInput] = useState(String(settings.fyOpeningNav))
  // NAV-formula manual components (receivables / other assets / payables).
  const [recvInput, setRecvInput] = useState(String(settings.cashDividendReceivables))
  const [otherInput, setOtherInput] = useState(String(settings.otherAssets))
  const [payInput, setPayInput] = useState(String(settings.payables))
  // Render-time sync: when money events or loads change store values, refresh inputs.
  const [synced, setSynced] = useState({
    pv: settings.portfolioValue,
    window: settings.penaltyWindowDays,
    openIdx: settings.nepseOpeningIndex,
    latestIdx: settings.latestNepseIndex,
    fyNav: settings.fyOpeningNav,
    recv: settings.cashDividendReceivables,
    other: settings.otherAssets,
    pay: settings.payables,
  })
  if (synced.pv !== settings.portfolioValue) {
    setSynced((s) => ({ ...s, pv: settings.portfolioValue }))
    setPvInput(String(settings.portfolioValue))
  }
  if (synced.window !== settings.penaltyWindowDays) {
    setSynced((s) => ({ ...s, window: settings.penaltyWindowDays }))
    setWindowInput(String(settings.penaltyWindowDays))
  }
  if (synced.openIdx !== settings.nepseOpeningIndex) {
    setSynced((s) => ({ ...s, openIdx: settings.nepseOpeningIndex }))
    setOpenIdxInput(String(settings.nepseOpeningIndex))
  }
  if (synced.latestIdx !== settings.latestNepseIndex) {
    setSynced((s) => ({ ...s, latestIdx: settings.latestNepseIndex }))
    setLatestIdxInput(String(settings.latestNepseIndex))
  }
  if (synced.fyNav !== settings.fyOpeningNav) {
    setSynced((s) => ({ ...s, fyNav: settings.fyOpeningNav }))
    setFyNavInput(String(settings.fyOpeningNav))
  }
  if (synced.recv !== settings.cashDividendReceivables) {
    setSynced((s) => ({ ...s, recv: settings.cashDividendReceivables }))
    setRecvInput(String(settings.cashDividendReceivables))
  }
  if (synced.other !== settings.otherAssets) {
    setSynced((s) => ({ ...s, other: settings.otherAssets }))
    setOtherInput(String(settings.otherAssets))
  }
  if (synced.pay !== settings.payables) {
    setSynced((s) => ({ ...s, pay: settings.payables }))
    setPayInput(String(settings.payables))
  }

  function saveMarketValueOfEquity() {
    const v = Number(pvInput)
    if (!Number.isFinite(v) || v < 0) {
      toast({ title: 'Invalid value', description: 'Market Value of Equity Investments must be a positive number.', variant: 'destructive' })
      return
    }
    setPortfolioValue(v)
    toast({
      title: 'Market Value of Equity Investments updated',
      description: `Set to ${rs(v)}. This value is MANUAL-ONLY — investor deposits/withdrawals flow through the Bank ledger instead. Fund ROI, Alpha and NAV recalculated automatically.`,
    })
  }

  function saveOpeningIndex() {
    const v = Number(openIdxInput)
    try {
      setNepseOpeningIndex(v)
      toast({
        title: 'NEPSE Opening Index updated',
        description: `Opening index set to ${rs(v)} — NEPSE Return recalculated. Lock it again when done.`,
      })
    } catch (err) {
      toast({
        title: 'Opening index is locked',
        description: err instanceof Error ? err.message : 'Unlock the NEPSE Opening Index before editing it.',
        variant: 'destructive',
      })
    }
  }

  function saveLatestIndex() {
    const v = Number(latestIdxInput)
    try {
      setLatestNepseIndex(v)
      toast({
        title: 'Latest NEPSE Index updated',
        description: `Latest index set to ${rs(v)} — NEPSE Return & Alpha recalculated.`,
      })
    } catch (err) {
      toast({ title: 'Invalid value', description: err instanceof Error ? err.message : 'Enter a positive number.', variant: 'destructive' })
    }
  }

  function saveFyOpeningNav() {
    const v = Number(fyNavInput)
    try {
      setFyOpeningNav(v)
      toast({
        title: 'Fiscal Year Opening NAV updated',
        description: `FY Opening NAV set to ${rs(v)} — Fund ROI & Alpha recalculated. Lock it again when done.`,
      })
    } catch (err) {
      toast({ title: 'Opening NAV is locked', description: err instanceof Error ? err.message : 'Unlock the Fiscal Year Opening NAV before editing it.', variant: 'destructive' })
    }
  }

  function savePayables() {
    const v = Number(payInput)
    try {
      setPayables(v)
      toast({ title: 'Payables updated', description: `Payables set to ${rs(v)} — Fund NAV recalculated.` })
    } catch (err) {
      toast({ title: 'Invalid value', description: err instanceof Error ? err.message : 'Enter a non-negative number.', variant: 'destructive' })
    }
  }

  function saveReceivables() {
    const v = Number(recvInput)
    try {
      setCashDividendReceivables(v)
      toast({ title: 'Cash Dividend Receivables updated', description: `Set to ${rs(v)} — Fund NAV recalculated.` })
    } catch (err) {
      toast({ title: 'Invalid value', description: err instanceof Error ? err.message : 'Enter a non-negative number.', variant: 'destructive' })
    }
  }

  function saveOtherAssets() {
    const v = Number(otherInput)
    try {
      setOtherAssets(v)
      toast({ title: 'Other Assets updated', description: `Set to ${rs(v)} — Fund NAV recalculated.` })
    } catch (err) {
      toast({ title: 'Invalid value', description: err instanceof Error ? err.message : 'Enter a non-negative number.', variant: 'destructive' })
    }
  }

  function savePenaltyWindow() {
    const v = Number(windowInput)
    if (!Number.isFinite(v) || v < 0) {
      toast({ title: 'Invalid value', description: 'Penalty window must be a non-negative number of days.', variant: 'destructive' })
      return
    }
    setPenaltyWindowDays(v)
    toast({
      title: 'Exit load window updated',
      description: `Lots held fewer than ${Math.floor(v)} days now pay the 2% exit load on redemption.`,
    })
  }

  const asOfDate = kgfDate(dateInputValue())

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <KgfBanner
        title="KGF FY 83/84 DASHBOARD"
        subtitle="Fund administration · shares managed entirely internally by KGF"
        right={
          <span className="rounded border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold tracking-wider text-slate-300">
            {metrics.investorCount} INVESTORS · {metrics.totalShares.toLocaleString('en-US', { maximumFractionDigits: 2 })} SHARES
          </span>
        }
      />

      {/* ---------------------------------------------------------------
          ★ KPI HIERARCHY — primary spotlight row (4 big cards), then the
          compact row (everything else, noticeably smaller).
         --------------------------------------------------------------- */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard variant="primary" label="NAV / Share" value={rs(metrics.navPerShare)} sub="single pooled NAV" />
        <KpiCard variant="primary" label="Fund ROI (%)" value={pct(metrics.fundRoi)} sub={`NAV/share vs FY opening ${rs(settings.fyOpeningNav)}`} />
        <KpiCard variant="primary" label="Alpha (%)" value={pct(metrics.alpha)} sub={`Fund ROI ${pct(metrics.fundRoi)} − NEPSE ${pct(metrics.nepseReturn)}`} />
        <KpiCard variant="primary" label="Remaining Investable Funds" value={rs(metrics.investableFunds, 0)} sub={`bank ${rs(metrics.bankBalance, 0)} + broker ${rs(metrics.brokerBalance, 0)}`} />
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard label="Total Invested" value={rs(metrics.totalInvested, 0)} sub={`watermark ${rs(metrics.totalWatermark, 0)}`} />
        <KpiCard label="Total No. of Shares" value={metrics.totalShares.toLocaleString('en-US', { maximumFractionDigits: 2 })} sub="all investors combined" />
        <KpiCard label="Fund NAV (Net Asset)" value={rs(metrics.fundNav, 0)} sub={`profit ${rs(metrics.profitAmount, 0)}`} />
        <KpiCard label="NEPSE Return (%)" value={pct(metrics.nepseReturn)} sub={`opening ${settings.nepseOpeningIndex} → latest ${settings.latestNepseIndex}`} />
        <KpiCard label="Market Value of Equity Investments" value={rs(metrics.portfolioValue, 0)} sub="manual input only" />
      </div>

      {/* Controls row 1 — manual equity market value + market-data & alpha controls */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="Market Value of Equity Investments — Manual Input"
          actions={
            <Button
              size="sm"
              onClick={saveMarketValueOfEquity}
              className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
            >
              <Save className="mr-1.5 h-3.5 w-3.5" /> Update
            </Button>
          }
        >
          <div className="space-y-2">
            <Label htmlFor="pv-input" className="text-slate-300">
              Market Value of Equity Investments (Rs)
            </Label>
            <Input
              id="pv-input"
              type="number"
              step="0.01"
              min="0"
              value={pvInput}
              onChange={(e) => setPvInput(e.target.value)}
              className="h-11 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
            />
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Mark-to-market value of the EQUITY portfolio — updated STRICTLY by manual entry.
              Investor deposits, withdrawals and exit loads never touch this value: that cash
              flows through the Bank Account ledger instead (Accounts → Bank Account). Edit it
              here any time to reflect market moves.
            </p>
          </div>
        </SectionCard>

        {/* Admin control panel — manual market-data overrides + BOTH locks */}
        <SectionCard
          title="Market Data & Alpha Controls"
          actions={
            <div className="flex items-center gap-2">
              <span
                className={`rounded px-2 py-1 text-[11px] font-bold uppercase tracking-wider ${
                  settings.nepseOpeningIndexLocked && settings.fyOpeningNavLocked
                    ? 'bg-rose-500/15 text-rose-300'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {settings.nepseOpeningIndexLocked && settings.fyOpeningNavLocked
                  ? 'Both inputs locked'
                  : `${(settings.nepseOpeningIndexLocked ? 0 : 1) + (settings.fyOpeningNavLocked ? 0 : 1)} unlocked`}
              </span>
            </div>
          }
        >
          <div className="space-y-3">
            {/* NEPSE Opening Index — lock + edit */}
            <div className="space-y-1.5 rounded-md border border-white/10 bg-white/5 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="open-idx-input" className="text-slate-300">
                  NEPSE Opening Index — first trading day of the fiscal year
                </Label>
                <LockToggle
                  locked={settings.nepseOpeningIndexLocked}
                  onToggle={() => {
                    const next = !settings.nepseOpeningIndexLocked
                    setNepseOpeningIndexLocked(next)
                    toast({
                      title: next ? 'Opening index locked' : 'Opening index unlocked',
                      description: next
                        ? 'The NEPSE Opening Index can no longer be edited.'
                        : 'You can now edit the NEPSE Opening Index (yearly input).',
                    })
                  }}
                />
              </div>
              <div className="flex gap-1.5">
                <Input
                  id="open-idx-input"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={settings.nepseOpeningIndexLocked}
                  value={openIdxInput}
                  onChange={(e) => setOpenIdxInput(e.target.value)}
                  className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316] disabled:opacity-50"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={saveOpeningIndex}
                  disabled={settings.nepseOpeningIndexLocked}
                  className="h-9 shrink-0"
                >
                  <Save className="mr-1 h-3.5 w-3.5" /> Set
                </Button>
              </div>
            </div>

            {/* Fiscal Year Opening NAV — lock + edit (SPEC UPDATE) */}
            <div className="space-y-1.5 rounded-md border border-white/10 bg-white/5 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="fy-nav-input" className="text-slate-300">
                  KGF Opening NAV — Fiscal Year Opening NAV/share (Rs)
                </Label>
                <LockToggle
                  locked={settings.fyOpeningNavLocked}
                  onToggle={() => {
                    const next = !settings.fyOpeningNavLocked
                    setFyOpeningNavLocked(next)
                    toast({
                      title: next ? 'FY Opening NAV locked' : 'FY Opening NAV unlocked',
                      description: next
                        ? 'The Fiscal Year Opening NAV can no longer be edited.'
                        : 'You can now edit the Fiscal Year Opening NAV (yearly input).',
                    })
                  }}
                />
              </div>
              <div className="flex gap-1.5">
                <Input
                  id="fy-nav-input"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={settings.fyOpeningNavLocked}
                  value={fyNavInput}
                  onChange={(e) => setFyNavInput(e.target.value)}
                  className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316] disabled:opacity-50"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={saveFyOpeningNav}
                  disabled={settings.fyOpeningNavLocked}
                  className="h-9 shrink-0"
                >
                  <Save className="mr-1 h-3.5 w-3.5" /> Set
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="latest-idx-input" className="text-slate-300">
                Latest NEPSE Index — manual override
              </Label>
              <div className="flex gap-1.5">
                <Input
                  id="latest-idx-input"
                  type="number"
                  step="0.01"
                  min="0"
                  value={latestIdxInput}
                  onChange={(e) => setLatestIdxInput(e.target.value)}
                  className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
                />
                <Button size="sm" variant="secondary" onClick={saveLatestIndex} className="h-9 shrink-0">
                  <Save className="mr-1 h-3.5 w-3.5" /> Set
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <StatChip label="NEPSE Return" value={pct(metrics.nepseReturn)} />
              <StatChip label="Fund ROI" value={pct(metrics.fundRoi)} />
              <div className="rounded-md border border-[#F97316]/30 bg-[#F97316]/10 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-orange-200">ALPHA</p>
                <p className="text-sm font-bold tabular-nums text-white">{pct(metrics.alpha)}</p>
              </div>
            </div>

            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Strict formulas (all shown as % to 2 decimals): NEPSE Return = (Latest − Opening) ÷
              Opening × 100 · Fund ROI = (Latest NAV/share − FY Opening NAV) ÷ FY Opening NAV ×
              100 · Alpha = Fund ROI − NEPSE Return. BOTH the Opening Index and the FY Opening NAV
              are LOCKED by default — unlock once per fiscal year (workbook reference: Shrawan 01,
              2083), update, and lock again. The Latest NAV/share is always live from the fund
              state.
            </p>
          </div>
        </SectionCard>
      </div>

      {/* ---------------------------------------------------------------
          ★ FUND NAV BREAKDOWN — the SPEC's exact Net Asset formula:
          Market Value of Equity Investments + Broker + Bank + Cash Dividend
          Receivables + Other Assets − Payables. The management fee is tracked
          separately (Accounts → Management Fee) and is NOT subtracted here.
         --------------------------------------------------------------- */}
      <SectionCard
        title="Fund NAV Breakdown"
        actions={
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            As of date: <span className="text-slate-200">{asOfDate}</span>
          </span>
        }
      >
        <div className="overflow-hidden rounded-lg border border-white/10">
          <Table>
            <TableHeader className="bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="w-2/3 text-slate-300">Particulars</TableHead>
                <TableHead className="text-right text-slate-300">Amounts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="border-white/5 hover:bg-white/5">
                <TableCell className="text-slate-200">Market Value of Equity Investments</TableCell>
                <TableCell className="text-right tabular-nums text-slate-200">{rs(metrics.portfolioValue)}</TableCell>
              </TableRow>
              <TableRow className="border-white/5 hover:bg-white/5">
                <TableCell className="text-slate-200">Broker Balance</TableCell>
                <TableCell className="text-right tabular-nums text-slate-200">{rs(metrics.brokerBalance)}</TableCell>
              </TableRow>
              <TableRow className="border-white/5 hover:bg-white/5">
                <TableCell className="text-slate-200">Bank Balance</TableCell>
                <TableCell className="text-right tabular-nums text-slate-200">{rs(metrics.bankBalance)}</TableCell>
              </TableRow>
              <TableRow className="border-white/5 hover:bg-white/5">
                <TableCell className="text-slate-300">
                  Cash Dividend Receivables
                  <span className="ml-2 text-[10px] uppercase tracking-wider text-slate-500">manual</span>
                </TableCell>
                <TableCell className="text-right">
                  <Input
                    aria-label="Cash Dividend Receivables"
                    type="number"
                    step="0.01"
                    min="0"
                    value={recvInput}
                    onChange={(e) => setRecvInput(e.target.value)}
                    onBlur={saveReceivables}
                    className="ml-auto h-7 w-32 border-white/15 bg-white/5 text-right text-xs tabular-nums text-white focus-visible:ring-[#F97316]"
                  />
                </TableCell>
              </TableRow>
              <TableRow className="border-white/5 hover:bg-white/5">
                <TableCell className="text-slate-300">Share Receivables (Bonus + Right)</TableCell>
                <TableCell className="text-right tabular-nums text-slate-400">{rs(0)}</TableCell>
              </TableRow>
              <TableRow className="border-white/5 hover:bg-white/5">
                <TableCell className="text-slate-300">
                  Other Assets
                  <span className="ml-2 text-[10px] uppercase tracking-wider text-slate-500">manual</span>
                </TableCell>
                <TableCell className="text-right">
                  <Input
                    aria-label="Other Assets"
                    type="number"
                    step="0.01"
                    min="0"
                    value={otherInput}
                    onChange={(e) => setOtherInput(e.target.value)}
                    onBlur={saveOtherAssets}
                    className="ml-auto h-7 w-32 border-white/15 bg-white/5 text-right text-xs tabular-nums text-white focus-visible:ring-[#F97316]"
                  />
                </TableCell>
              </TableRow>
              <TableRow className="border-white/5 hover:bg-white/5">
                <TableCell className="text-slate-300">
                  Less: Payables
                  <span className="ml-2 text-[10px] uppercase tracking-wider text-slate-500">manual · separate from management fees</span>
                </TableCell>
                <TableCell className="text-right">
                  <Input
                    aria-label="Payables"
                    type="number"
                    step="0.01"
                    min="0"
                    value={payInput}
                    onChange={(e) => setPayInput(e.target.value)}
                    onBlur={savePayables}
                    className="ml-auto h-7 w-32 border-white/15 bg-white/5 text-right text-xs tabular-nums text-amber-300 focus-visible:ring-[#F97316]"
                  />
                </TableCell>
              </TableRow>
              <TableRow className="border-t-2 border-white/20 bg-white/5 hover:bg-white/5">
                <TableCell className="font-bold uppercase tracking-wider text-white">Net Asset (Fund NAV)</TableCell>
                <TableCell className="text-right text-base font-bold tabular-nums text-[#FDBA74]">{rs(metrics.fundNav)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-400">
          Exact spec formula: <b className="text-slate-300">Net Asset (Fund NAV) = Market Value of Equity Investments +
          Broker Balance + Bank Balance + Cash Dividend Receivables + Other Assets − Payables</b>. The management fee is
          NOT part of this formula — fee accruals are tracked separately (Accounts → Management Fee) and a deducted fee
          already left through the Bank balance. Payables, receivables and other assets are manual inputs (edit inline
          above).
        </p>
      </SectionCard>

      {/* Exit Load — penalty window (fund policy, stays on the Dashboard) */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="Exit Load — Penalty Window"
          actions={
            <Button
              size="sm"
              onClick={savePenaltyWindow}
              className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
            >
              <Save className="mr-1.5 h-3.5 w-3.5" /> Apply
            </Button>
          }
        >
          <div className="space-y-2">
            <Label htmlFor="window-input" className="text-slate-300">
              Penalty window (days)
            </Label>
            <Input
              id="window-input"
              type="number"
              step="1"
              min="0"
              value={windowInput}
              onChange={(e) => setWindowInput(e.target.value)}
              className="h-11 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
            />
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              STEP 4 rule: redemptions consume the OLDEST lots first (FIFO) and the 2% exit load is
              charged ONLY on the value of lots held fewer than this many days. Every withdrawal also
              carries a flat NPR 10 transaction fee, and the payout is bank-debited automatically
              (Accounts → Bank Account). Set 0 to disable the load.
            </p>
          </div>
        </SectionCard>

        <SectionCard title="Management Fee — where to find it">
          <div className="space-y-2 text-sm leading-relaxed text-slate-300">
            <p>
              The full Management Fee workspace lives in <b className="text-[#FDBA74]">Accounts → Management Fee</b>:
              the daily accrual at {settings.managementFeePct.toFixed(2)}% p.a., the &ldquo;Deduct Accrued
              Fee&rdquo; second-confirmation modal, manual fee recording, and the Fee Earnings ledger.
            </p>
            <p className="text-xs text-slate-400">
              A deducted fee debits the Bank (EBL) account automatically, so the Fund NAV above already
              reflects every charge actually taken — the accrual itself is never subtracted from the NAV
              formula.
            </p>
          </div>
        </SectionCard>
      </div>

      {/* Admin Control Panel — social media management */}
      <SocialMediaManager />

      {/* ★ SPEC UPDATE — sign-up page & onboarding admin controls (contact,
          prospectus PDF, management team) */}
      <SignUpContentManager />
    </div>
  )
}

/** The lock/unlock pill used by both benchmark inputs (SPEC UPDATE). */
function LockToggle({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  return (
    <Button
      size="sm"
      variant={locked ? 'outline' : 'secondary'}
      onClick={onToggle}
      className={
        locked
          ? 'h-7 shrink-0 border-amber-500/40 bg-amber-500/10 px-2 font-bold text-amber-300 hover:bg-amber-500/20 hover:text-amber-200'
          : 'h-7 shrink-0 bg-slate-700 px-2 font-bold text-white hover:bg-slate-600'
      }
    >
      {locked ? <LockOpen className="mr-1 h-3 w-3" /> : <Lock className="mr-1 h-3 w-3" />}
      {locked ? 'Unlock' : 'Lock'}
    </Button>
  )
}

// ============================================================================
// FEATURE — SOCIAL MEDIA MANAGEMENT (Admin Control Panel).
// Admins dynamically add, edit or remove the platforms/links shown on the
// investor portal's "Official KGF Socials" card. Every row is editable inline;
// the store keeps the single list and the portal renders it live.
// ============================================================================

function SocialLinkEditor({ link }: { link: SocialLink }) {
  const updateSocialLink = useFundStore((s) => s.updateSocialLink)
  const removeSocialLink = useFundStore((s) => s.removeSocialLink)
  const { toast } = useToast()
  const [platform, setPlatform] = useState(link.platform)
  const [url, setUrl] = useState(link.url)
  const [handle, setHandle] = useState(link.handle ?? '')

  function save() {
    if (!platform.trim() || !url.trim()) {
      toast({ title: 'Missing fields', description: 'Platform and URL are both required.', variant: 'destructive' })
      return
    }
    updateSocialLink(link.id, { platform, url, handle })
    toast({ title: 'Social link updated', description: `${platform.trim()} now points to ${url.trim()}.` })
  }

  function remove() {
    removeSocialLink(link.id)
    toast({ title: 'Social link removed', description: `${link.platform} is no longer shown in the portal.` })
  }

  return (
    <div className="rounded-md border border-white/10 bg-white/5 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#F97316]/15 text-[#FDBA74]">
          <SocialIcon platform={platform || link.platform} className="h-4 w-4" />
        </span>
        <p className="text-sm font-bold text-slate-100">{link.platform}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          aria-label="Platform name"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          placeholder="Platform (e.g. Facebook)"
          className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
        />
        <Input
          aria-label="Link URL"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://… or mailto:…"
          className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
        />
        <Input
          aria-label="Caption"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder="Caption shown under the label"
          className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
        />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] text-slate-500" title={link.url}>
          Current: {link.url}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={save} className="h-8">
            <Save className="mr-1 h-3.5 w-3.5" /> Save
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={remove}
            className="h-8 border-rose-500/40 bg-rose-500/10 font-bold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
          </Button>
        </div>
      </div>
    </div>
  )
}

function SocialMediaManager() {
  useHydrated()
  const socialLinks = useFundStore((s) => s.socialLinks)
  const addSocialLink = useFundStore((s) => s.addSocialLink)
  const { toast } = useToast()

  const [platform, setPlatform] = useState('')
  const [url, setUrl] = useState('')
  const [handle, setHandle] = useState('')

  function add() {
    try {
      const link = addSocialLink({ platform, url, handle })
      toast({ title: 'Social link added', description: `${link.platform} is now live in the investor portal.` })
      setPlatform('')
      setUrl('')
      setHandle('')
    } catch (err) {
      toast({ title: 'Could not add', description: err instanceof Error ? err.message : 'Check the fields.', variant: 'destructive' })
    }
  }

  return (
    <SectionCard title="Social Media Management">
      <p className="mb-3 text-xs leading-relaxed text-slate-400">
        Admin control panel: the platforms below are EXACTLY what investors see in the portal&apos;s
        “Official KGF Socials” card. Add, edit or remove entries — changes go live immediately and
        every change is recorded in the System Log.
      </p>

      <div className="grid gap-2 md:grid-cols-2">
        {socialLinks.length === 0 ? (
          <p className="text-sm text-slate-400 md:col-span-2">
            No platforms yet — add the first official link below.
          </p>
        ) : (
          socialLinks.map((l) => <SocialLinkEditor key={l.id} link={l} />)
        )}
      </div>

      <div className="mt-4 rounded-md border border-[#F97316]/30 bg-[#F97316]/5 p-3">
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-orange-200">
          Add a platform
        </p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input
            aria-label="New platform name"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            placeholder="Platform (e.g. WhatsApp)"
            className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
          />
          <Input
            aria-label="New platform URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://… or mailto:…"
            className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
          />
          <Input
            aria-label="New platform caption"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="Caption (optional)"
            className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
          />
        </div>
        <Button
          size="sm"
          onClick={add}
          className="mt-2 bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
        >
          + Add Platform
        </Button>
      </div>
    </SectionCard>
  )
}
