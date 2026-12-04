'use client'

// ============================================================================
// Money History dialog — full share-movement journal for one investor.
// Every row records exact deltas (amount, sharesDelta, costDelta, fundDelta),
// so any ADJUSTMENT row can be deleted and reversed precisely. Opening rows
// are anchored to the investor record and cannot be deleted.
// ============================================================================

import { ArrowDownToLine, Info, Trash2, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { computeFundMetrics, investorValue } from '@/lib/metrics'
import { kgfDate, rs } from '@/lib/format'
import type { InvestorTxn } from '@/lib/types'

/** One chronological passbook row of the investor's bank-style statement. */
interface StatementRow {
  txn: InvestorTxn
  sn: number
  moneyIn: number
  moneyOut: number
  closing: number
}

export function InvestorHistoryDialog({
  investorId,
  open,
  onOpenChange,
  onAddMoney,
  onWithdraw,
}: {
  investorId: string | null
  open: boolean
  onOpenChange: (o: boolean) => void
  onAddMoney: (investorId: string) => void
  onWithdraw: (investorId: string) => void
}) {
  const investor = useFundStore((s) => s.investors.find((i) => i.id === investorId))
  const txns = useFundStore((s) => s.txns)
  const investors = useFundStore((s) => s.investors)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)
  const deleteInvestorTxn = useFundStore((s) => s.deleteInvestorTxn)
  const { toast } = useToast()

  if (!investor) return null

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })
  const mine = txns
    .filter((t) => t.investorId === investor.id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))

  const deposits = mine.filter((t) => t.type === 'DEPOSIT')
  const withdraws = mine.filter((t) => t.type === 'WITHDRAW')
  const totalIn = deposits.reduce((a, t) => a + t.amount, 0)
  const totalOut = withdraws.reduce((a, t) => a + t.amount, 0)
  const value = investorValue(investor, metrics.navPerShare)

  // ---------------------------------------------------------------------------
  // STEP 7 (audit trails) — BANK-STYLE ACCOUNT STATEMENT: every transaction of
  // THIS investor from first to last (chronological), with a running "Closing
  // Balance" — the investor's net position with the fund after each row
  // (deposits in, withdrawals out). Same math as the admin bank statement,
  // scoped to one investor's account.
  // ---------------------------------------------------------------------------
  const statement = mine.reduce<{ list: StatementRow[]; running: number }>(
    ({ list, running }, t, i) => {
      const moneyIn = t.type === 'DEPOSIT' ? Math.round(t.amount * 100) / 100 : 0
      const moneyOut = t.type === 'WITHDRAW' ? Math.round(t.amount * 100) / 100 : 0
      const closing = Math.round((running + moneyIn - moneyOut) * 100) / 100
      return { list: [...list, { txn: t, sn: i + 1, moneyIn, moneyOut, closing }], running: closing }
    },
    { list: [], running: 0 }
  ).list

  function handleDelete(txnId: string) {
    const res = deleteInvestorTxn(txnId)
    if (res.ok) {
      toast({ title: 'Entry deleted', description: 'Shares, cost basis and Portfolio Value were reversed exactly.' })
    } else {
      toast({ title: 'Cannot delete', description: res.error, variant: 'destructive' })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto border-white/10 bg-[#0F3054] text-white sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            Money History — {investor.kgfUid} · {investor.name}
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Shares are issued/redeemed at the current fund NAV/share ({rs(metrics.navPerShare)}).
            Current stake: {investor.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })} shares ={' '}
            {rs(value)}.
          </DialogDescription>
        </DialogHeader>

        {/* counters */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-center">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Money In (×{deposits.length})</p>
            <p className="text-sm font-bold tabular-nums text-emerald-300">{rs(totalIn)}</p>
          </div>
          <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-center">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Redeemed (×{withdraws.length})</p>
            <p className="text-sm font-bold tabular-nums text-rose-300">{rs(totalOut)}</p>
          </div>
          <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-center">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Cost Basis</p>
            <p className="text-sm font-bold tabular-nums text-white">{rs(investor.investmentAmount)}</p>
          </div>
          <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-center">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Current Value</p>
            <p className="text-sm font-bold tabular-nums text-white">{rs(value)}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onAddMoney(investor.id)} className="bg-emerald-600 font-bold text-white hover:bg-emerald-500">
            <Wallet className="mr-1.5 h-3.5 w-3.5" /> Add Money
          </Button>
          <Button size="sm" onClick={() => onWithdraw(investor.id)} className="bg-rose-600 font-bold text-white hover:bg-rose-500">
            <ArrowDownToLine className="mr-1.5 h-3.5 w-3.5" /> Withdraw Shares
          </Button>
        </div>

        <div className="kgf-scroll max-h-[46vh] overflow-y-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">Date</TableHead>
                <TableHead className="text-slate-300">Type</TableHead>
                <TableHead className="text-right text-slate-300">Amount</TableHead>
                <TableHead className="text-right text-slate-300">Shares Δ</TableHead>
                <TableHead className="text-right text-slate-300">NAV at Txn</TableHead>
                <TableHead className="text-slate-300">Note</TableHead>
                <TableHead className="text-right text-slate-300"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mine.map((t) => (
                <TableRow key={t.id} className="border-white/5 hover:bg-white/5">
                  <TableCell className="whitespace-nowrap text-slate-200">{kgfDate(t.date)}</TableCell>
                  <TableCell>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                        t.type === 'DEPOSIT' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {t.type === 'DEPOSIT' ? 'DEPOSIT' : 'WITHDRAW'}
                    </span>
                    {t.kind === 'initial' ? (
                      <span className="ml-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold text-sky-300">
                        OPENING
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums text-slate-100">{rs(t.amount)}</TableCell>
                  <TableCell className="text-right tabular-nums text-slate-300">
                    {t.sharesDelta >= 0 ? '+' : ''}
                    {t.sharesDelta.toLocaleString('en-US', { maximumFractionDigits: 3 })}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-slate-400">{rs(t.navAtTxn)}</TableCell>
                  <TableCell className="max-w-[220px] truncate text-slate-400" title={t.note}>
                    {t.note ?? '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    {t.kind === 'initial' ? (
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex cursor-not-allowed items-center rounded p-1.5 text-slate-600">
                              <Trash2 className="h-3.5 w-3.5" />
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="left" className="border-white/10 bg-[#0A2540] text-white">
                            Opening entry — cannot be deleted
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDelete(t.id)}
                        aria-label="Delete entry and reverse exactly"
                        className="rounded p-1.5 text-rose-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {mine.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-slate-400">
                    No money events recorded yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>

        {/* STEP 7 — bank-style account statement with running Closing Balance */}
        <div>
          <h3 className="mb-1 text-sm font-bold uppercase tracking-wider text-slate-200">
            Account Statement — Closing Balance
          </h3>
          <p className="mb-2 text-xs text-slate-500">
            Chronological bank-style passbook of this investor's account: every transaction from
            first to last, with the Closing Balance carried forward row by row (money in − money
            out = net position with the fund).
          </p>
          <div className="kgf-scroll max-h-[40vh] overflow-y-auto rounded-lg border border-white/10">
            <Table>
              <TableHeader className="sticky top-0 bg-[#0d2c4d]">
                <TableRow className="border-white/10 hover:bg-transparent">
                  <TableHead className="text-slate-300">SN</TableHead>
                  <TableHead className="text-slate-300">Date</TableHead>
                  <TableHead className="text-slate-300">Type</TableHead>
                  <TableHead className="text-slate-300">Transaction</TableHead>
                  <TableHead className="text-right text-slate-300">Money In</TableHead>
                  <TableHead className="text-right text-slate-300">Money Out</TableHead>
                  <TableHead className="text-right text-slate-300">Closing Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {statement.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-slate-400">
                      Nothing to state yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  statement.map(({ txn: t, sn, moneyIn, moneyOut, closing }) => (
                    <TableRow key={t.id} className="border-white/5 hover:bg-white/5">
                      <TableCell className="tabular-nums text-slate-400">{sn}</TableCell>
                      <TableCell className="whitespace-nowrap text-slate-200">{kgfDate(t.date)}</TableCell>
                      <TableCell>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                            t.type === 'DEPOSIT' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {t.type === 'DEPOSIT' ? 'DEPOSIT' : 'WITHDRAW'}
                        </span>
                        {t.kind === 'initial' ? (
                          <span className="ml-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold text-sky-300">OPENING</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate text-slate-300" title={t.note}>
                        {t.note ?? '—'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-emerald-400">{moneyIn > 0 ? rs(moneyIn) : ''}</TableCell>
                      <TableCell className="text-right tabular-nums text-rose-400">{moneyOut > 0 ? rs(moneyOut) : ''}</TableCell>
                      <TableCell className="text-right font-bold tabular-nums text-white">{rs(closing)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Deleting an adjustment row reverses its exact share/cost/cash deltas, keeping fund
          NAV/share, ROI and Alpha flow-neutral.
        </p>
      </DialogContent>
    </Dialog>
  )
}
