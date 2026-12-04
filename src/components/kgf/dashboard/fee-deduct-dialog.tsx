'use client'

// ============================================================================
// STEP 5 — Management-fee UI pieces (used by the Dashboard fee card):
//   • FeeDeductDialog — the SECOND-CONFIRMATION modal before any cash leaves
//     the fund. Shows the exact period, days, daily fee, total, and the
//     before → after effect on Fund NAV / NAV per share / Portfolio Value.
//   • FeeEventList   — audit trail of deductions with exact reversal (delete).
// ============================================================================

import { useMemo, useState } from 'react'
import { CalendarClock, Trash2, TriangleAlert } from 'lucide-react'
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
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { computeFundMetrics, ledgerBalance } from '@/lib/metrics'
import { accruedManagementFee, isIsoDate } from '@/lib/fees'
import { dateInputValue, kgfDate, rs } from '@/lib/format'

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function FeeDeductDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const investors = useFundStore((s) => s.investors)
  const txns = useFundStore((s) => s.txns)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)
  const deductManagementFee = useFundStore((s) => s.deductManagementFee)
  const { toast } = useToast()

  const [date, setDate] = useState(dateInputValue())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })
  // ISSUE 1 — the fee is paid out of the Bank (EBL) account: show the live
  // before → after on that balance in the confirm panel.
  const bankBefore = ledgerBalance(ledger, 'BANK')

  const dateNum = isIsoDate(date) ? date : null
  const through = settings.feeAccruedThrough ?? settings.feeTrackingStart
  // Live preview — mirrors exactly what deductManagementFee() will execute.
  const accrual = useMemo(
    () => accruedManagementFee(metrics.fundNav, settings.managementFeePct, through, dateNum ?? todayIso()),
    [metrics.fundNav, settings.managementFeePct, through, dateNum]
  )
  const navAfter = metrics.fundNav - accrual.amount
  const navPerShareAfter = metrics.totalShares > 1e-9 ? navAfter / metrics.totalShares : 0
  const bankAfter = bankBefore - accrual.amount
  const canConfirm = dateNum !== null && accrual.amount > 0 && accrual.amount <= metrics.fundNav

  function submit() {
    setError(null)
    try {
      const event = deductManagementFee(date, note.trim() || undefined)
      toast({
        title: 'Management fee deducted',
        description: `${rs(event.amount)} charged for ${event.days} day${event.days === 1 ? '' : 's'} (${rs(event.dailyFee)}/day at ${event.feeRatePct}% p.a.). Bank (EBL) debited to ${rs(bankAfter)} and a "Management fee" ledger entry recorded. Fund NAV is now ${rs(metrics.fundNav - event.amount)} — NAV/share ${rs(navPerShareAfter)}.`,
      })
      setNote('')
      setDate(dateInputValue())
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not deduct the fee.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-[#F97316]" /> Deduct Management Fee
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Second confirmation — the fee leaves the fund the moment you confirm.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-slate-200">Deduction date *</Label>
              <Input
                type="date"
                value={date}
                max={todayIso()}
                onChange={(e) => setDate(e.target.value)}
                className="border-white/15 bg-white/5 text-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Note</Label>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="border-white/15 bg-white/5 text-white"
                placeholder="e.g. Q2 FY 83/84 fee"
              />
            </div>
          </div>

          {canConfirm ? (
            <div className="space-y-2 rounded-md border border-[#F97316]/30 bg-[#F97316]/10 px-3 py-2.5 text-xs text-orange-100">
              <p className="font-semibold uppercase tracking-wider text-orange-200">
                Confirm this charge
              </p>
              <div className="flex justify-between">
                <span>Period (after {kgfDate(through)})</span>
                <b className="tabular-nums">
                  {accrual.days} day{accrual.days === 1 ? '' : 's'}
                </b>
              </div>
              <div className="flex justify-between">
                <span>
                  Daily fee ({rs(metrics.fundNav)} NAV × {settings.managementFeePct}% ÷ 365)
                </span>
                <b className="tabular-nums">{rs(accrual.dailyFee)}</b>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-1.5">
                <span className="font-semibold">Total to deduct</span>
                <b className="tabular-nums text-amber-300">{rs(accrual.amount)}</b>
              </div>
              <div className="mt-1.5 space-y-1 rounded border border-white/10 bg-black/20 p-2">
                <div className="flex justify-between">
                  <span>Fund NAV</span>
                  <span className="tabular-nums">
                    {rs(metrics.fundNav)} → <b className={navAfter < metrics.fundNav ? 'text-rose-300' : ''}>{rs(navAfter)}</b>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>NAV / share</span>
                  <span className="tabular-nums">
                    {rs(metrics.navPerShare)} → <b className={navPerShareAfter < metrics.navPerShare ? 'text-rose-300' : ''}>{rs(navPerShareAfter)}</b>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Equity MV — manual only</span>
                  <span className="tabular-nums text-slate-300">{rs(metrics.portfolioValue)} (unchanged)</span>
                </div>
                <div className="flex justify-between">
                  <span>Bank (EBL) — pays this fee</span>
                  <span className="tabular-nums">
                    {rs(bankBefore)} → <b className="text-rose-300">{rs(bankAfter)}</b>
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-300">
                On confirmation the exact amount is debited from the Bank (EBL) account and a
                &ldquo;Management fee&rdquo; ledger entry carrying the deduction date and time is
                written to the journal. Every investor&apos;s stake is repriced by the lower
                NAV/share. The charge is recorded in the fee history below and can be reversed by
                deleting that entry.
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-1.5 rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {accrual.amount <= 0
                ? `Nothing to deduct — the fee is already up to date through ${kgfDate(through)} (0 accrued days).`
                : 'The accrued fee exceeds the whole Fund NAV — check the tracking start date in the fee card.'}
            </div>
          )}

          {error ? (
            <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="text-slate-300 hover:bg-white/10 hover:text-white">
            Cancel
          </Button>
          <Button onClick={submit} disabled={!canConfirm} className="bg-rose-600 font-bold text-white hover:bg-rose-500">
            Confirm Deduction
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Audit trail of fee deductions with exact one-click reversal. */
export function FeeEventList() {
  const feeEvents = useFundStore((s) => s.feeEvents)
  const deleteFeeEvent = useFundStore((s) => s.deleteFeeEvent)
  const { toast } = useToast()

  if (feeEvents.length === 0) {
    return (
      <p className="text-xs text-slate-400">
        No fee deducted yet — the accrual clock is running from the tracking start date.
      </p>
    )
  }

  return (
    <ul className="space-y-1.5">
      {feeEvents.slice(0, 5).map((e) => {
        const isManual = (e.kind ?? 'auto') === 'manual'
        // Cash Inflow ('IN') increases the fee · Cash Outflow ('OUT') decreases it.
        const isOutflow = isManual && e.direction === 'OUT'
        return (
          <li
            key={e.id}
            className="flex items-center justify-between gap-2 rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs"
          >
            <div className="min-w-0">
              <p className="font-semibold text-white">
                {kgfDate(e.date)}{' '}
                <span className="font-normal text-slate-400">
                  · {isManual ? (isOutflow ? 'Cash Outflow (fee decreased)' : 'Cash Inflow (fee increased)') : `${e.days}d × ${rs(e.dailyFee)} @ ${e.feeRatePct}%`}
                </span>
              </p>
              {e.note ? <p className="truncate text-[11px] text-slate-400">{e.note}</p> : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <b className={`tabular-nums ${isOutflow ? 'text-rose-300' : 'text-emerald-300'}`}>
                {isOutflow ? '−' : ''}
                {rs(e.amount)}
              </b>
              <button
                type="button"
                aria-label={`Reverse fee entry dated ${kgfDate(e.date)}`}
                onClick={() => {
                  const res = deleteFeeEvent(e.id)
                  if (res.ok) {
                    toast({
                      title: 'Fee entry reversed',
                      description: isManual
                        ? `${rs(e.amount)} removed from the fee ledger (manual entry — Bank and Portfolio Value were never touched); the accrual clock rolled back to ${kgfDate(
                            feeEvents.filter((x) => x.id !== e.id && (x.kind ?? 'auto') === 'auto').map((x) => x.date).sort().at(-1) ?? 'the tracking start date'
                          )}.`
                        : `${rs(e.amount)} ${e.ledgerEntryId ? 'credited back to the bank — the linked "Management fee" ledger entry was removed' : 'returned to Portfolio Value (legacy deduction)'}; the accrual clock rolled back to ${kgfDate(
                            feeEvents.filter((x) => x.id !== e.id && (x.kind ?? 'auto') === 'auto').map((x) => x.date).sort().at(-1) ?? 'the tracking start date'
                          )}.`,
                    })
                  } else {
                    toast({ title: 'Could not reverse', description: res.error, variant: 'destructive' })
                  }
                }}
                className="rounded border border-white/15 bg-white/5 p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        )
      })}
      {feeEvents.length > 5 ? (
        <li className="text-[11px] text-slate-400">+{feeEvents.length - 5} older entries…</li>
      ) : null}
    </ul>
  )
}
