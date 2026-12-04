'use client'

// ============================================================================
// ADMIN MODULE: Investor Data
// - KGF UID is the primary identifier (KGF-001 style)
// - Name Collision modal on duplicate names (explicit confirm — see
//   investor-form.tsx for the exact trigger point)
// - Row actions: Money History · Add Money · Withdraw Shares · Edit ·
//   Reset Password · Delete
// - Excel/CSV import (12-column exact mapping) + CSV export
// ============================================================================

import { useMemo, useState } from 'react'
import {
  Clock,
  Download,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Wallet,
  ArrowDownToLine,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { computeFundMetrics, investorPlPct, investorValue, investorWatermark } from '@/lib/metrics'
import { exportToCsv, kgfDate, pct, rs } from '@/lib/format'
import type { Investor } from '@/lib/types'
import { SectionCard, useHydrated } from '@/components/kgf/shared'
import { InvestorFormDialog } from './investor-form'
import { InvestorHistoryDialog } from './investor-history-dialog'
import { AddMoneyDialog } from './investor-money-dialogs'
import { WithdrawSharesDialog } from './investor-money-dialogs'
import { InvestorImportDialog } from './investor-import-dialog'
import { MassDeleteDangerZone } from './mass-delete-dialog'

export function InvestorsModule() {
  useHydrated()
  const investors = useFundStore((s) => s.investors)
  const txns = useFundStore((s) => s.txns)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)
  const deleteInvestor = useFundStore((s) => s.deleteInvestor)
  const resetInvestorPassword = useFundStore((s) => s.resetInvestorPassword)
  const { toast } = useToast()

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })

  const [search, setSearch] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Investor | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [addMoneyId, setAddMoneyId] = useState<string | null>(null)
  const [withdrawId, setWithdrawId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<Investor | null>(null)
  const [resetTarget, setResetTarget] = useState<Investor | null>(null)
  const [newTempPw, setNewTempPw] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return investors
    return investors.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.kgfUid.toLowerCase().includes(q) ||
        (i.phone ?? '').toLowerCase().includes(q) ||
        (i.email ?? '').toLowerCase().includes(q) ||
        (i.affiliation ?? '').toLowerCase().includes(q)
    )
  }, [investors, search])

  function openAdd() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(inv: Investor) {
    setEditing(inv)
    setFormOpen(true)
  }

  function exportCsv() {
    exportToCsv(
      `kgf-investors-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'SN', 'Entry Date', 'KGF UID', 'Name', 'Phone', 'Email', 'Affiliation',
        'Investment Amount', 'Entry NAV', 'No. of Shares', 'Watermark',
        'Current Portfolio Value', 'P/L (%)',
      ],
      filtered.map((i, idx) => {
        const value = investorValue(i, metrics.navPerShare)
        const pl = investorPlPct(i, metrics.navPerShare)
        return [
          idx + 1, i.entryDate, i.kgfUid, i.name, i.phone ?? '', i.email ?? '', i.affiliation ?? '',
          i.investmentAmount.toFixed(2), i.entryNav.toFixed(2),
          i.shares.toFixed(4), investorWatermark(txns, i.id).toFixed(2),
          value.toFixed(2), pl.toFixed(2),
        ]
      })
    )
    toast({ title: 'Exported', description: `${filtered.length} investors exported to CSV (template order + SN).` })
  }

  function handleResetPassword() {
    if (!resetTarget) return
    const temp = resetInvestorPassword(resetTarget.id)
    setNewTempPw(temp)
    setResetTarget(null)
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionCard
        title={`Investor Data (${investors.length})`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
              className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
            >
              <Upload className="mr-1.5 h-3.5 w-3.5" /> Import
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
            >
              <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button
              size="sm"
              onClick={openAdd}
              className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Investor
            </Button>
          </>
        }
      >
        <div className="relative mb-3 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, KGF UID, phone, email…"
            className="border-white/15 bg-white/5 pl-8 text-white placeholder:text-slate-500"
          />
        </div>

        <div className="kgf-scroll max-h-[62vh] overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">SN</TableHead>
                <TableHead className="text-slate-300">KGF UID</TableHead>
                <TableHead className="text-slate-300">Name</TableHead>
                <TableHead className="text-slate-300">Email (Login UID)</TableHead>
                <TableHead className="text-slate-300">Phone</TableHead>
                <TableHead className="text-slate-300">Affiliation</TableHead>
                <TableHead className="text-slate-300">Entry Date</TableHead>
                <TableHead className="text-right text-slate-300">Investment</TableHead>
                <TableHead className="text-right text-slate-300">Entry NAV</TableHead>
                <TableHead className="text-right text-slate-300">Shares</TableHead>
                <TableHead className="text-right text-slate-300">Watermark</TableHead>
                <TableHead className="text-right text-slate-300">Current Value</TableHead>
                <TableHead className="text-right text-slate-300">P/L (%)</TableHead>
                <TableHead className="text-right text-slate-300">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={14} className="py-8 text-center text-slate-400">
                    No investors match your search.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((i, idx) => {
                  const value = investorValue(i, metrics.navPerShare)
                  const pl = investorPlPct(i, metrics.navPerShare)
                  return (
                    <TableRow key={`${i.id}::${i.kgfUid}`} className="border-white/5 hover:bg-white/5">
                      <TableCell className="tabular-nums text-slate-400">{idx + 1}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs font-bold text-[#FDBA74]">
                        {i.kgfUid}
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate font-semibold text-white" title={i.name}>
                        {i.name}
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate text-slate-300" title={i.email ?? 'No email set'}>
                        {i.email ?? '—'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-slate-300">{i.phone ?? '—'}</TableCell>
                      <TableCell className="text-slate-300">{i.affiliation ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-slate-300">{kgfDate(i.entryDate)}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-100">{rs(i.investmentAmount)}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-300">{rs(i.entryNav)}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-100">
                        {i.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-slate-300">
                        {rs(investorWatermark(txns, i.id, i.watermarkOverride))}
                        {i.watermarkOverride ? (
                          <span className="ml-1 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold text-amber-300">OVR</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-white">{rs(value)}</TableCell>
                      <TableCell className={`text-right tabular-nums font-semibold ${pl > 0.005 ? 'text-emerald-400' : pl < -0.005 ? 'text-rose-400' : 'text-slate-300'}`}>
                        {pct(pl)}
                      </TableCell>
                      <TableCell>
                        <TooltipProvider delayDuration={200}>
                          <div className="flex items-center justify-end gap-0.5">
                            <RowAction label="Money History" onClick={() => setHistoryId(i.id)}>
                              <Clock className="h-3.5 w-3.5" />
                            </RowAction>
                            <RowAction label="Add Money" onClick={() => setAddMoneyId(i.id)}>
                              <Wallet className="h-3.5 w-3.5" />
                            </RowAction>
                            <RowAction label="Withdraw Shares" onClick={() => setWithdrawId(i.id)}>
                              <ArrowDownToLine className="h-3.5 w-3.5" />
                            </RowAction>
                            <RowAction label="Edit" onClick={() => openEdit(i)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </RowAction>
                            <RowAction label="Reset password" onClick={() => setResetTarget(i)}>
                              <KeyRound className="h-3.5 w-3.5" />
                            </RowAction>
                            <RowAction label="Delete investor" onClick={() => setConfirmDelete(i)} danger>
                              <Trash2 className="h-3.5 w-3.5" />
                            </RowAction>
                          </div>
                        </TooltipProvider>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Current Value = Shares × Fund NAV/Share ({rs(metrics.navPerShare)}). UIDs are PERMANENT —
          deleting an investor never renumbers anyone else (login = Email or KGF UID). A watermark
          marked <b>OVR</b> is manually overridden; others derive from the Money History journal.
        </p>
      </SectionCard>

      {/* FEATURE (DANGER ZONE) — mass delete ALL investor data with strict phrase verification */}
      <MassDeleteDangerZone />

      {/* Add / Edit with Name Collision flow */}
      <InvestorFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        onSwitchToExisting={(inv) => {
          setFormOpen(false)
          setEditing(inv)
          // reopen as edit after the add form closes
          window.setTimeout(() => setFormOpen(true), 10)
        }}
      />

      {/* Money history */}
      <InvestorHistoryDialog
        investorId={historyId}
        open={historyId != null}
        onOpenChange={(o) => !o && setHistoryId(null)}
        onAddMoney={(id) => {
          setHistoryId(null)
          setAddMoneyId(id)
        }}
        onWithdraw={(id) => {
          setHistoryId(null)
          setWithdrawId(id)
        }}
      />

      {/* Add money / withdraw shares */}
      <AddMoneyDialog investorId={addMoneyId} open={addMoneyId != null} onOpenChange={(o) => !o && setAddMoneyId(null)} />
      <WithdrawSharesDialog investorId={withdrawId} open={withdrawId != null} onOpenChange={(o) => !o && setWithdrawId(null)} />

      {/* Import */}
      <InvestorImportDialog open={importOpen} onOpenChange={setImportOpen} />

      {/* Delete confirm — PERMANENT UIDs (spec update): no re-sequencing */}
      <AlertDialog open={confirmDelete != null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent className="border-white/10 bg-[#0F3054] text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {confirmDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300">
              This permanently removes {confirmDelete?.kgfUid} and their entire Money History
              journal. Trades attributed to this KGF UID are kept. This cannot be undone.
              <span className="mt-2 block text-emerald-300">
                Permanent IDs: every other investor KEEPS their KGF UID and email login — nothing
                is renumbered (the old shift-on-delete bug is fixed). The UID counter only moves
                forward, so freed numbers are never re-issued.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-transparent text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
              onClick={() => {
                if (confirmDelete) {
                  deleteInvestor(confirmDelete.id)
                  toast({
                    title: 'Investor deleted',
                    description: `${confirmDelete.kgfUid} — ${confirmDelete.name}. All other UIDs kept their serials (permanent IDs).`,
                  })
                }
                setConfirmDelete(null)
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reset password confirm */}
      <AlertDialog open={resetTarget != null} onOpenChange={(o) => !o && setResetTarget(null)}>
        <AlertDialogContent className="border-white/10 bg-[#0F3054] text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Reset password for {resetTarget?.kgfUid}?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300">
              A new random temporary password will be generated. The investor will be forced to
              change it on their next login.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-transparent text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]" onClick={handleResetPassword}>
              Generate Temp Password
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* New temp password reveal */}
      <Dialog open={newTempPw != null} onOpenChange={(o) => !o && setNewTempPw(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Temporary password generated</DialogTitle>
            <DialogDescription className="text-slate-400">
              Share this one-time password with the investor. They must change it at first login.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-[#F97316]/40 bg-[#F97316]/10 px-4 py-3 text-center">
            <p className="font-mono text-2xl font-bold tracking-widest text-[#FDBA74]">{newTempPw}</p>
          </div>
          <DialogFooter>
            <Button
              className="w-full bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
              onClick={() => {
                if (newTempPw) navigator.clipboard?.writeText(newTempPw).catch(() => {})
                toast({ title: 'Copied', description: 'Temporary password copied to clipboard.' })
              }}
            >
              Copy Password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function RowAction({
  label,
  onClick,
  children,
  danger,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
  danger?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className={`rounded p-1.5 transition-colors ${
            danger
              ? 'text-rose-400 hover:bg-rose-500/15 hover:text-rose-300'
              : 'text-slate-400 hover:bg-white/10 hover:text-white'
          }`}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="border-white/10 bg-[#0A2540] text-white">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
