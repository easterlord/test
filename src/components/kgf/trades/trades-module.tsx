'use client'

// ============================================================================
// ADMIN MODULE: Trade Log
// STEP 5 (overhaul) — trade logs are FUND-LEVEL stock records. The "attributed
// investor" (KGF UID) was removed entirely, together with Status and Exit
// Price. The table shows the EXACT workbook columns:
//   SN · Portfolio Manager · Decision Making · Stock Ticker · Sector · Action ·
//   Date · Share Quantity · Stock Price per Share · Total · Thesis ·
//   Take profit · Stop Loss · Risk:Reward
// "Total" is ALWAYS derived (Share Quantity × Stock Price per Share).
// SN is derived from chronological order (oldest trade = 1) so it stays stable
// across edits/imports and always matches the workbook's serial numbering.
// - Sector dropdown managed dynamically: add new + delete unused (see
//   sector-manager-dialog.tsx)
// - Risk:Reward is editable with dynamic helper text (see trade-form.tsx)
// - Excel/CSV import + CSV export
// ============================================================================

import { useMemo, useState } from 'react'
import { Download, FolderTree, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { exportToCsv, kgfDate, rs } from '@/lib/format'
import { tradeTotal } from '@/lib/types'
import type { Trade, TradeSide } from '@/lib/types'
import { SectionCard, useHydrated } from '@/components/kgf/shared'
import { TradeFormDialog } from './trade-form'
import { SectorManagerDialog } from './sector-manager-dialog'
import { TradeImportDialog } from './trade-import-dialog'

export function TradesModule() {
  useHydrated()
  const trades = useFundStore((s) => s.trades)
  const deleteTrade = useFundStore((s) => s.deleteTrade)
  const { toast } = useToast()

  const [search, setSearch] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Trade | null>(null)
  const [sectorMgrOpen, setSectorMgrOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<Trade | null>(null)

  /** Chronological order (date asc, ties by id) — SN = index + 1, like the workbook. */
  const chronological = useMemo(
    () =>
      [...trades].sort(
        (a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id)
      ),
    [trades]
  )

  /** trade id → workbook SN (1-based), stable regardless of the table's sort order. */
  const snById = useMemo(() => {
    const m = new Map<string, number>()
    chronological.forEach((t, i) => m.set(t.id, i + 1))
    return m
  }, [chronological])

  // Newest first for display, with each row carrying its chronological SN.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return chronological
      .filter((t) =>
        q
          ? [t.symbol, t.sector, t.manager, t.decisionMaking, t.notes ?? '']
              .join(' ')
              .toLowerCase()
              .includes(q)
          : true
      )
      .reverse()
  }, [chronological, search])

  function openAdd() {
    setEditing(null)
    setFormOpen(true)
  }

  function exportCsv() {
    exportToCsv(
      `kgf-trades-${new Date().toISOString().slice(0, 10)}.csv`,
      ['SN', 'Portfolio Manager', 'Decision Making', 'Stock Ticker', 'Sector', 'Action', 'Date', 'Share Quantity', 'Stock Price per Share', 'Total', 'Thesis', 'Take profit', 'Stop Loss', 'Risk:Reward'],
      chronological
        .filter((t) =>
          search.trim()
            ? [t.symbol, t.sector, t.manager, t.decisionMaking, t.notes ?? '']
                .join(' ')
                .toLowerCase()
                .includes(search.trim().toLowerCase())
            : true
        )
        .map((t) => [
          snById.get(t.id) ?? '',
          t.manager,
          t.decisionMaking,
          t.symbol,
          t.sector,
          t.side,
          t.date,
          t.quantity,
          t.entryPrice,
          tradeTotal(t),
          t.notes ?? '',
          t.takeProfit ?? '',
          t.stopLoss ?? '',
          t.riskReward ? `1:${t.riskReward}` : '',
        ])
    )
    toast({ title: 'Exported', description: `${filtered.length} trades exported to CSV.` })
  }

  /** Badge style per action side (BUY/SELL/BONUS/DIVIDEND). */
  const sideBadge = (side: TradeSide): string =>
    side === 'BUY'
      ? 'bg-emerald-500/15 text-emerald-300'
      : side === 'SELL'
        ? 'bg-amber-500/15 text-amber-300'
        : side === 'BONUS'
          ? 'bg-sky-500/15 text-sky-300'
          : 'bg-fuchsia-500/15 text-fuchsia-300'

  return (
    <div className="flex flex-col gap-4">
      <SectionCard
        title={`Trade Log (${filtered.length}${search.trim() ? ' filtered' : ''})`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setSectorMgrOpen(true)} className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white">
              <FolderTree className="mr-1.5 h-3.5 w-3.5" /> Sectors
            </Button>
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)} className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white">
              <Upload className="mr-1.5 h-3.5 w-3.5" /> Import
            </Button>
            <Button variant="outline" size="sm" onClick={exportCsv} className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white">
              <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button size="sm" onClick={openAdd} className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Trade
            </Button>
          </>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticker, sector, manager, thesis…"
              className="border-white/15 bg-white/5 pl-8 text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        <div className="kgf-scroll max-h-[60vh] overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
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
                <TableHead className="text-right text-slate-300">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={15} className="py-8 text-center text-slate-400">
                    No trades found.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((t) => (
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
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${sideBadge(t.side)}`}>
                        {t.side}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-slate-200">{kgfDate(t.date)}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-200">{t.quantity}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-200">{rs(t.entryPrice)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-white">{rs(tradeTotal(t))}</TableCell>
                    <TableCell className="max-w-[220px] truncate text-slate-400" title={t.notes}>
                      {t.notes ?? '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-300">{t.takeProfit != null ? rs(t.takeProfit) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-300">{t.stopLoss != null ? rs(t.stopLoss) : '—'}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-[#FDBA74]">
                      {t.riskReward != null && Number.isFinite(t.riskReward) ? `1 : ${t.riskReward}` : '—'}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          aria-label="Edit trade"
                          onClick={() => {
                            setEditing(t)
                            setFormOpen(true)
                          }}
                          className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete trade"
                          onClick={() => setConfirmDelete(t)}
                          className="rounded p-1.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </SectionCard>

      <TradeFormDialog open={formOpen} onOpenChange={setFormOpen} editing={editing} onManageSectors={() => setSectorMgrOpen(true)} />
      <SectorManagerDialog open={sectorMgrOpen} onOpenChange={setSectorMgrOpen} />
      <TradeImportDialog open={importOpen} onOpenChange={setImportOpen} />

      <AlertDialog open={confirmDelete != null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent className="border-white/10 bg-[#0F3054] text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete trade?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300">
              {confirmDelete ? `${confirmDelete.side} ${confirmDelete.quantity} ${confirmDelete.symbol} — ${kgfDate(confirmDelete.date)}` : ''} This
              removes the trade log entry permanently.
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
                  deleteTrade(confirmDelete.id)
                  toast({ title: 'Trade deleted' })
                }
                setConfirmDelete(null)
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
