'use client'

// ============================================================================
// Investor Portal — post-login dashboard (read-only view of own data).
// STEP 6 OVERHAUL:
//   • Distinct tab navigation: Dashboard | Money History | Trade Log.
//   • Stat cards: 1. My Shares | 2. NAV | 3. Current Value | 4. P/L.
//   • Prominent "Request to Add/Withdraw Money" buttons (FundRequestsPanel).
//   • A Dark/Light theme toggle sits in the banner (light mode only restyles
//     .kgf-portal / .kgf-dialog — never the hidden admin portal).
//   • Support tickets + Official KGF Socials live at the bottom of the
//     Dashboard tab (top-heavy content moved lower).
// FEATURE (navigation cleanup): the "My Holding" view (cards grid + circle
// view) was REMOVED COMPLETELY from the investor navigation/view — the four
// KPI cards above carry the position summary now.
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import {
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Moon,
  ScrollText,
  Sun,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { useInvestorSession } from '@/lib/auth-store'
import { computeFundMetrics, investorPlPct, investorValue } from '@/lib/metrics'
import { kgfDate, pct, rs } from '@/lib/format'
import { tradeTotal } from '@/lib/types'
import { KgfBanner, KpiCard, SectionCard, useHydrated } from '@/components/kgf/shared'
import { FundRequestsPanel } from '@/components/investor-portal/fund-requests'
import { SupportSocialsPanel } from '@/components/investor-portal/support-socials'
import { cn } from '@/lib/utils'

type PortalTab = 'dashboard' | 'money' | 'trades'

const THEME_KEY = 'kgf-portal-theme'

/**
 * Client-only localStorage read (the dashboard only renders post-hydration,
 * gated by useHydrated() in page.tsx — so a lazy useState initializer is
 * SSR-safe and needs no setState-in-effect).
 */
function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null // private mode — defaults are fine
  }
}

export function InvestorDashboard({ investorId }: { investorId: string }) {
  useHydrated()
  const investor = useFundStore((s) => s.investors.find((i) => i.id === investorId))
  const allTxns = useFundStore((s) => s.txns)
  const txns = useMemo(
    () => allTxns.filter((t) => t.investorId === investorId),
    [allTxns, investorId]
  )
  const trades = useFundStore((s) => s.trades)
  const settings = useFundStore((s) => s.settings)
  const ledger = useFundStore((s) => s.ledger)
  const investors = useFundStore((s) => s.investors)
  const endInvestorSession = useInvestorSession((s) => s.endInvestorSession)
  const changeInvestorPassword = useFundStore((s) => s.changeInvestorPassword)

  const [activeTab, setActiveTab] = useState<PortalTab>('dashboard')
  const [light, setLight] = useState(() => readPref(THEME_KEY) === 'light')
  const [changeOpen, setChangeOpen] = useState(false)
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwError, setPwError] = useState<string | null>(null)

  // Persisted portal preference (theme). Applied to <html> so Radix-portal
  // dialogs can restyle too; scoped overrides in globals.css keep the
  // /finance admin portal untouched.
  useEffect(() => {
    document.documentElement.classList.toggle('kgf-light', light)
    try {
      window.localStorage.setItem(THEME_KEY, light ? 'light' : 'dark')
    } catch {
      /* ignore */
    }
  }, [light])

  // Hooks MUST run before any early return — these memos depend only on the
  // trades journal, never on the (possibly missing) investor record.
  // STEP 5 (overhaul): trade logs are FUND-LEVEL records with no investor
  // attribution — the FULL log is globally visible to every investor here.
  // SN mirrors the admin table: chronological order (oldest = 1).
  const snById = useMemo(() => {
    const m = new Map<string, number>()
    ;[...trades]
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id))
      .forEach((t, i) => m.set(t.id, i + 1))
    return m
  }, [trades])
  const fundTrades = useMemo(
    () =>
      [...trades].sort(
        (a, b) => String(b.date).localeCompare(String(a.date)) || b.id.localeCompare(a.id)
      ),
    [trades]
  )

  if (!investor) return null

  // Fund metrics must see the FULL journal (allTxns). The per-investor filter
  // above is only for the "My Money History" table; feeding it into
  // computeFundMetrics would corrupt any journal-derived metric.
  const state = { investors, txns: allTxns, trades, ledger, settings }
  const metrics = computeFundMetrics(state)
  const value = investorValue(investor, metrics.navPerShare)
  const plPct = investorPlPct(investor, metrics.navPerShare)
  const myTxns = [...txns].sort((a, b) => String(a.date).localeCompare(String(b.date)))

  function submitPassword(e: React.FormEvent) {
    e.preventDefault()
    setPwError(null)
    if (newPw.length < 8) {
      setPwError('Password must be at least 8 characters.')
      return
    }
    if (newPw !== confirmPw) {
      setPwError('Passwords do not match.')
      return
    }
    changeInvestorPassword(investorId, newPw)
    setChangeOpen(false)
    setNewPw('')
    setConfirmPw('')
  }

  const TABS: { key: PortalTab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { key: 'money', label: 'Money History', icon: History, count: myTxns.length },
    { key: 'trades', label: 'Trade Log', icon: ScrollText, count: fundTrades.length },
  ]

  return (
    <main className="kgf-portal min-h-screen px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 sm:gap-5">
        <KgfBanner
          title="KGF FY 83/84"
          subtitle="Investor Portal — your holdings with the fund"
          right={
            <>
              <span className="rounded-md border border-[#F97316]/50 bg-[#F97316]/15 px-2.5 py-1 text-xs font-bold tracking-wider text-[#FDBA74]">
                {investor.kgfUid}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLight((v) => !v)}
                aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'}
                title={light ? 'Switch to dark mode' : 'Switch to light mode'}
                className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              >
                {light ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setChangeOpen(true)}
                className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              >
                <KeyRound className="mr-1.5 h-3.5 w-3.5" /> Password
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={endInvestorSession}
                className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              >
                <LogOut className="mr-1.5 h-3.5 w-3.5" /> Sign Out
              </Button>
            </>
          }
        />

        {/* Portal tab navigation */}
        <nav
          aria-label="Portal sections"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#0F3054]/70 px-2 py-2 shadow-lg shadow-black/20"
        >
          {TABS.map((t) => {
            const Icon = t.icon
            const isActive = activeTab === t.key
            return (
              <button
                key={t.key}
                onClick={() => setActiveTab(t.key)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors',
                  isActive
                    ? 'bg-[#F97316] text-white shadow'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                )}
              >
                <Icon className="h-4 w-4" />
                {t.label}
                {typeof t.count === 'number' ? (
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                      isActive ? 'bg-black/20 text-white' : 'bg-white/10 text-slate-300'
                    )}
                  >
                    {t.count}
                  </span>
                ) : null}
              </button>
            )
          })}
        </nav>

        {activeTab === 'dashboard' ? (
          <>
            {/* 1. My Shares · 2. NAV · 3. Current Value · 4. P/L — strict order */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                label="My Shares"
                value={investor.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                sub={`entered at NAV ${rs(investor.entryNav)}`}
              />
              <KpiCard label="Fund NAV / Share" value={rs(metrics.navPerShare)} sub="single pooled NAV" />
              <KpiCard label="Current Value" value={rs(value)} sub={`cost ${rs(investor.investmentAmount)}`} />
              <KpiCard
                label="P / L (%)"
                value={pct(plPct)}
                sub={plPct >= 0 ? 'unrealized gain' : 'unrealized loss'}
              />
            </div>

            {/* Requests — send to admin, never instant */}
            <FundRequestsPanel investorId={investorId} navPerShare={metrics.navPerShare} />

            {/* Support & socials — bottom of the dashboard */}
            <SupportSocialsPanel investorId={investorId} />
          </>
        ) : null}

        {activeTab === 'money' ? (
          <SectionCard title="My Money History">
            {myTxns.length === 0 ? (
              <p className="text-sm text-slate-400">No transactions recorded yet.</p>
            ) : (
              <div className="kgf-scroll max-h-[65vh] overflow-y-auto rounded-lg border border-white/10">
                <Table>
                  <TableHeader>
                    <TableRow className="border-white/10 hover:bg-transparent">
                      <TableHead className="text-slate-300">Date</TableHead>
                      <TableHead className="text-slate-300">Type</TableHead>
                      <TableHead className="text-right text-slate-300">Amount</TableHead>
                      <TableHead className="text-right text-slate-300">Shares</TableHead>
                      <TableHead className="text-right text-slate-300">NAV at Txn</TableHead>
                      <TableHead className="text-slate-300">Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {myTxns.map((t) => (
                      <TableRow key={t.id} className="border-white/5 hover:bg-white/5">
                        <TableCell className="whitespace-nowrap text-slate-200">{kgfDate(t.date)}</TableCell>
                        <TableCell>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                              t.type === 'DEPOSIT'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {t.type === 'DEPOSIT' ? 'ADDED' : 'WITHDRAWN'}
                          </span>
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-slate-100">
                          {rs(t.amount)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate-300">
                          {t.sharesDelta >= 0 ? '+' : ''}
                          {t.sharesDelta.toLocaleString('en-US', { maximumFractionDigits: 3 })}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate-400">
                          {rs(t.navAtTxn)}
                        </TableCell>
                        <TableCell className="max-w-[240px] truncate text-slate-400" title={t.note}>
                          {t.note ?? '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionCard>
        ) : null}

        {activeTab === 'trades' ? (
          <SectionCard title="Fund Trade Log">
            {fundTrades.length === 0 ? (
              <p className="text-sm text-slate-400">
                No trades recorded yet. Fund-level portfolio decisions made by the KGF portfolio
                managers will appear here for every investor.
              </p>
            ) : (
              <div className="kgf-scroll max-h-[65vh] overflow-auto rounded-lg border border-white/10">
                <Table>
                  <TableHeader>
                    <TableRow className="border-white/10 hover:bg-transparent">
                      <TableHead className="text-slate-300">SN</TableHead>
                      <TableHead className="text-slate-300">Portfolio Manager</TableHead>
                      <TableHead className="text-slate-300">Decision Making</TableHead>
                      <TableHead className="text-slate-300">Stock Ticker</TableHead>
                      <TableHead className="text-slate-300">Sector</TableHead>
                      <TableHead className="text-slate-300">Action</TableHead>
                      <TableHead className="text-slate-300">Date</TableHead>
                      <TableHead className="text-right text-slate-300">Share Quantity</TableHead>
                      <TableHead className="text-right text-slate-300">Stock Price per Share</TableHead>
                      <TableHead className="text-right text-slate-300">Total</TableHead>
                      <TableHead className="text-slate-300">Thesis</TableHead>
                      <TableHead className="text-right text-slate-300">Take profit</TableHead>
                      <TableHead className="text-right text-slate-300">Stop Loss</TableHead>
                      <TableHead className="text-right text-slate-300">Risk:Reward</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fundTrades.map((t) => (
                      <TableRow key={t.id} className="border-white/5 hover:bg-white/5">
                        <TableCell className="tabular-nums text-slate-400">{snById.get(t.id)}</TableCell>
                        <TableCell className="text-slate-300">{t.manager || '—'}</TableCell>
                        <TableCell>
                          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-bold text-violet-300">
                            {t.decisionMaking || 'Individual'}
                          </span>
                        </TableCell>
                        <TableCell className="font-bold text-white">{t.symbol}</TableCell>
                        <TableCell className="text-slate-300">{t.sector}</TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${
                              t.side === 'BUY'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {t.side === 'BUY' ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {t.side}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-slate-200">{kgfDate(t.date)}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-200">{t.quantity}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-200">{rs(t.entryPrice)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-white">{rs(tradeTotal(t))}</TableCell>
                        <TableCell className="max-w-[200px] truncate text-slate-400" title={t.notes}>
                          {t.notes ?? '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate-300">{t.takeProfit != null ? rs(t.takeProfit) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-300">{t.stopLoss != null ? rs(t.stopLoss) : '—'}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-[#FDBA74]">
                          {t.riskReward != null && Number.isFinite(t.riskReward) ? `1 : ${t.riskReward}` : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </SectionCard>
        ) : null}

        <p className="pb-4 text-center text-[11px] text-slate-500">
          KGF FY 83/84 · Shares are managed entirely internally by KGF · Figures update as the
          administrators record fund events.
        </p>
      </div>

      {/* Optional password change (post-first-login) */}
      <Dialog open={changeOpen} onOpenChange={setChangeOpen}>
        <DialogContent className="kgf-dialog border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription className="text-slate-400">
              Choose a strong password of at least 8 characters.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitPassword} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="cur-new" className="text-slate-200">New password</Label>
              <Input
                id="cur-new"
                type="password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                className="border-white/15 bg-white/5 text-white"
                autoComplete="new-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cur-conf" className="text-slate-200">Confirm password</Label>
              <Input
                id="cur-conf"
                type="password"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
                className="border-white/15 bg-white/5 text-white"
                autoComplete="new-password"
              />
            </div>
            {pwError ? (
              <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                {pwError}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setChangeOpen(false)}
                className="text-slate-300 hover:bg-white/10 hover:text-white"
              >
                Cancel
              </Button>
              <Button type="submit" className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
                Update Password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  )
}
