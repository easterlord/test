'use client'

// ============================================================================
// ★ SPEC UPDATE — MANUAL MANAGEMENT FEE dialog (Cash Inflow / Cash Outflow).
// Inside Accounts → Management Fee the admin records a manual fee entry by
// hand: a typed amount + date + note + entry type:
//   • CASH INFLOW — INCREASES the management fee (fee income / charge
//     recorded by hand).
//   • CASH OUTFLOW — DECREASES the management fee (a fee refund /
//     correction).
// Manual entries are FEE-LEDGER RECORDS ONLY — they never create a bank row
// and never move the Bank or Broker balance. Only the automated daily-accrual
// deduction (FeeDeductDialog → deductManagementFee) debits the Bank account.
// The daily accrual clock is never moved by manual entries.
// ============================================================================

import { useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Coins } from 'lucide-react'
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
import { dateInputValue, rs } from '@/lib/format'

type FeeDirection = 'IN' | 'OUT'

export function ManualFeeDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const recordManualManagementFee = useFundStore((s) => s.recordManualManagementFee)
  const { toast } = useToast()

  const [date, setDate] = useState(dateInputValue())
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [direction, setDirection] = useState<FeeDirection>('IN')
  const [error, setError] = useState<string | null>(null)

  // Render-time dialog reset when the dialog opens (project pattern).
  const [wasOpen, setWasOpen] = useState(false)
  if (open && !wasOpen) {
    setWasOpen(true)
    setError(null)
    setAmount('')
    setNote('')
    setDirection('IN')
    setDate(dateInputValue())
  } else if (!open && wasOpen) {
    setWasOpen(false)
  }

  function submit() {
    setError(null)
    const n = Number(amount)
    if (!Number.isFinite(n) || n <= 0) {
      setError('Enter a fee amount greater than zero.')
      return
    }
    try {
      const event = recordManualManagementFee({
        date,
        amount: n,
        direction,
        note: note.trim() || undefined,
      })
      toast({
        title: direction === 'IN' ? 'Management fee increased (Cash Inflow)' : 'Management fee decreased (Cash Outflow)',
        description: `${rs(event.amount)} ${direction === 'IN' ? 'added to' : 'deducted from'} the management fee on ${event.date} — fee-ledger record only (Bank account untouched).`,
      })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the fee.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Coins className="h-5 w-5 text-[#F97316]" /> Record Manual Management Fee
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Record a manual fee entry as a <b>Cash Inflow</b> (increases the management fee) or a{' '}
            <b>Cash Outflow</b> (decreases the management fee). Manual entries never touch the
            Bank account and never move the daily accrual clock.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* ★ Entry type — Cash Inflow increases the fee · Cash Outflow decreases it */}
          <div className="space-y-1.5">
            <Label className="text-slate-200">Entry type *</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDirection('IN')}
                className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-3 py-2.5 text-sm font-bold transition-colors ${
                  direction === 'IN'
                    ? 'border-emerald-400/60 bg-emerald-600 text-white shadow-lg shadow-emerald-900/30'
                    : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <ArrowUpRight className="h-4 w-4" /> Cash Inflow
                </span>
                <span className={`text-[10px] font-semibold uppercase tracking-wider ${direction === 'IN' ? 'text-emerald-100' : 'text-slate-500'}`}>
                  increases the management fee
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDirection('OUT')}
                className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-3 py-2.5 text-sm font-bold transition-colors ${
                  direction === 'OUT'
                    ? 'border-rose-400/60 bg-rose-600 text-white shadow-lg shadow-rose-900/30'
                    : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <ArrowDownRight className="h-4 w-4" /> Cash Outflow
                </span>
                <span className={`text-[10px] font-semibold uppercase tracking-wider ${direction === 'OUT' ? 'text-rose-100' : 'text-slate-500'}`}>
                  decreases the management fee
                </span>
              </button>
            </div>
            <p className="text-[11px] leading-snug text-slate-500">
              Cash Inflow records fee income KGF has earned (the fee goes up). Cash Outflow records
              a fee refund or correction (the fee comes down).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-slate-200">Fee date *</Label>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="border-white/15 bg-white/5 text-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Amount (Rs) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="5000.00"
                className="border-white/15 bg-white/5 text-white"
                autoFocus
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-200">Note</Label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. FY 83/84 H1 fee settlement"
              className="border-white/15 bg-white/5 text-white"
            />
          </div>
          <div className="rounded-md border border-[#F97316]/25 bg-[#F97316]/10 px-3 py-2 text-xs text-orange-200">
            On confirmation the entry joins the Fee Earnings ledger as a{' '}
            <b>{direction === 'IN' ? 'Cash Inflow (+) — the management fee increases' : 'Cash Outflow (−) — the management fee decreases'}</b>
            . It is a bookkeeping record only: the <b>Bank account is NOT touched</b> and the
            accrual status stays exactly as it is. Delete the entry in the fee history to reverse it.
          </div>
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
          <Button onClick={submit} className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
            Record {direction === 'IN' ? 'Cash Inflow' : 'Cash Outflow'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
