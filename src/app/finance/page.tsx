'use client'

// ============================================================================
// Route: /finance — ADMIN PORTAL (hidden; no link exists anywhere else).
// Intercepts unauthenticated visitors with the strict admin login screen
// (password "Original"). Once unlocked, hosts the admin modules:
// Dashboard · Requests · Investor Data · Trade Log · Portfolio Analysis ·
// Accounts · System Logs.
// ★ SPEC UPDATE — Portfolio Analysis added (holdings table + allocation pies).
// ============================================================================

import { useState } from 'react'
import { BarChart3, History, LogOut, PieChart, RefreshCcw, Users, Wallet, ScrollText, Inbox } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAdminAuth } from '@/lib/auth-store'
import { useFundStore } from '@/lib/store'
import { useHydrated } from '@/components/kgf/shared'
import { AdminLogin } from '@/components/kgf/admin-login'
import { DashboardModule } from '@/components/kgf/dashboard/dashboard-module'
import { InvestorsModule } from '@/components/kgf/investors/investors-module'
import { TradesModule } from '@/components/kgf/trades/trades-module'
import { PortfolioAnalysisModule } from '@/components/kgf/portfolio/portfolio-analysis-module'
import { LedgerModule } from '@/components/kgf/ledger/ledger-module'
import { SystemLogsModule } from '@/components/kgf/logs/system-logs-module'
import { RequestsModule } from '@/components/kgf/requests/requests-module'
import { cn } from '@/lib/utils'

type ModuleKey = 'dashboard' | 'requests' | 'investors' | 'trades' | 'analysis' | 'ledger' | 'logs'

const MODULES: { key: ModuleKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: BarChart3 },
  { key: 'requests', label: 'Requests', icon: Inbox },
  { key: 'investors', label: 'Investor Data', icon: Users },
  { key: 'trades', label: 'Trade Log', icon: ScrollText },
  { key: 'analysis', label: 'Portfolio Analysis', icon: PieChart },
  { key: 'ledger', label: 'Accounts', icon: Wallet },
  { key: 'logs', label: 'System Logs', icon: History },
]

export default function FinanceAdminPage() {
  const hydrated = useHydrated()
  const adminAuthed = useAdminAuth((s) => s.adminAuthed)
  const logoutAdmin = useAdminAuth((s) => s.logoutAdmin)
  const [active, setActive] = useState<ModuleKey>('dashboard')
  // STEP 6 overhaul: badge = pending fund requests + open support tickets
  // (primitive selector — never returns a fresh array/object).
  const inboxCount = useFundStore(
    (s) => s.fundRequests.filter((r) => r.status === 'PENDING').length + s.supportTickets.filter((t) => t.status === 'OPEN').length
  )

  if (!hydrated) {
    return (
      <main className="kgf-auth-bg flex min-h-screen items-center justify-center">
        <RefreshCcw className="h-5 w-5 animate-spin text-amber-400" />
      </main>
    )
  }

  // Strict interception — no admin session → nothing but the login screen.
  if (!adminAuthed) {
    return <AdminLogin />
  }

  return (
    <main className="min-h-screen px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto flex max-w-7xl flex-col gap-4">
        {/* Module bar */}
        <nav
          aria-label="Admin modules"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0F3054]/70 px-2 py-2 shadow-lg shadow-black/20"
        >
          <div className="flex flex-wrap items-center gap-1">
            {MODULES.map((m) => {
              const Icon = m.icon
              const isActive = active === m.key
              return (
                <button
                  key={m.key}
                  onClick={() => setActive(m.key)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-[#F97316] text-white shadow'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {m.label}
                  {m.key === 'requests' && inboxCount > 0 ? (
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                        isActive ? 'bg-black/25 text-white' : 'bg-amber-500/20 text-amber-300'
                      )}
                    >
                      {inboxCount}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
          <div className="flex items-center gap-2 pr-1">
            <span className="hidden rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold tracking-widest text-amber-300 sm:inline">
              ADMIN
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={logoutAdmin}
              className="text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="mr-1.5 h-3.5 w-3.5" /> Lock
            </Button>
          </div>
        </nav>

        {active === 'dashboard' && <DashboardModule />}
        {active === 'requests' && <RequestsModule />}
        {active === 'investors' && <InvestorsModule />}
        {active === 'trades' && <TradesModule />}
        {active === 'analysis' && <PortfolioAnalysisModule />}
        {active === 'ledger' && <LedgerModule />}
        {active === 'logs' && <SystemLogsModule />}
      </div>
    </main>
  )
}
