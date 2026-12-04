'use client'

// ============================================================================
// Money event dialogs:
//  • AddMoneyDialog      — investor cash in → shares issued at CURRENT NAV/share
//  • WithdrawSharesDialog— v3 REPLACEMENT for "Take Out Money": redeem SHARES
//                          at the CURRENT NAV/share (flow-neutral).
// ============================================================================

import { useMemo, useState } from 'react'
import { ArrowDownToLine, Info, Wallet } from 'lucide-react'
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
import { computeFundMetrics } from '@/lib/metrics'
import { buildFifoLots, planFifoRedemption } from '@/lib/fifo'
import { dateInputValue, kgfDate, round2, rs } from '@/lib/format'
import { WITHDRAWAL_TX_FEE } from '@/lib/types'
import { cn } from '@/lib/utils'

function useInvestorContext(investorId: string | null) {
  const investor = useFundStore((s) => s.investors.find((i) => i.id === investorId))
  const investors = useFundStore((s) => s.investors)
  const txns = useFundStore((s) => s.txns)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)
  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })
  return { investor, metrics }
}

export function AddMoneyDialog({
  investorId,
  open,
  onOpenChange,
}: {
  investorId: string | null
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const { investor, metrics } = useInvestorContext(investorId)
  const addMoney = useFundStore((s) => s.addMoney)
  const { toast } = useToast()

  const [amount, setAmount] = useState('')
  const [manualNav, setManualNav] = useState('')
  const [date, setDate] = useState(dateInputValue())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const amountNum = Number(amount)
  // ★ STEP 3 — Manual Entry NAV: optional; when valid (> 0) it replaces the
  // system NAV/share for THIS deposit. Shares preview mirrors the store.
  const manualNavNum = Number(manualNav)
  const manualNavActive = manualNav.trim() !== '' && Number.isFinite(manualNavNum) && manualNavNum > 0
  const effectiveNav = manualNavActive ? manualNavNum : metrics.navPerShare
  const sharesIssued =
    Number.isFinite(amountNum) && amountNum > 0 && effectiveNav > 0 ? amountNum / effectiveNav : 0

  const canSubmit = useMemo(
    () => Boolean(investor) && Number.isFinite(amountNum) && amountNum > 0,
    [investor, amountNum]
  )

  function submit() {
    if (!investor) return
    setError(null)
    // Manual NAV typed but unusable → hard stop (never silently fall back).
    if (manualNav.trim() !== '' && !manualNavActive) {
      setError('Manual Entry NAV must be a positive number.')
      return
    }
    try {
      const txn = addMoney(
        investor.id,
        amountNum,
        date || dateInputValue(),
        note.trim() || undefined,
        manualNavActive ? { manualEntryNav: manualNavNum } : undefined
      )
      toast({
        title: `Money added — ${investor.kgfUid}`,
        description: `${rs(txn.amount)} → ${txn.sharesDelta.toLocaleString('en-US', { maximumFractionDigits: 3 })} shares issued at NAV/share ${rs(txn.navAtTxn)}${manualNavActive ? ' (manual override)' : ''}. Bank ledger credited automatically (Accounts → Bank Account).`,
      })
      setAmount('')
      setManualNav('')
      setNote('')
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the deposit.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-[#F97316]" /> Add Money
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            {investor ? `${investor.kgfUid} — ${investor.name}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-slate-200">Amount (Rs) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                autoFocus
                className="border-white/15 bg-white/5 text-white"
                placeholder="5000.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Date</Label>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="border-white/15 bg-white/5 text-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-slate-200">Manual Entry NAV (optional)</Label>
            <Input
              type="number"
              step="0.0001"
              min="0"
              value={manualNav}
              onChange={(e) => setManualNav(e.target.value)}
              className="border-white/15 bg-white/5 text-white"
              placeholder={metrics.navPerShare > 0 ? `blank = system ${metrics.navPerShare.toFixed(2)}` : 'system NAV unavailable — enter a NAV'}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-slate-200">Note</Label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="border-white/15 bg-white/5 text-white"
              placeholder="e.g. top-up via eSewa"
            />
          </div>

          {manualNavActive ? (
            <div className="rounded-md border border-[#F97316]/30 bg-[#F97316]/10 px-3 py-2 text-xs text-orange-200">
              ⚠ Manual override: <b>{sharesIssued.toLocaleString('en-US', { maximumFractionDigits: 3 })}</b> shares will be issued
              at your manual NAV <b>{rs(manualNavNum)}</b> — the system NAV/share ({rs(metrics.navPerShare)}) is
              ignored for this deposit. Fund NAV/share will shift accordingly.
            </div>
          ) : (
            <div className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              {metrics.navPerShare > 0 ? (
                <>
                  Shares to be issued: <b>{sharesIssued.toLocaleString('en-US', { maximumFractionDigits: 3 })}</b>{' '}
                  at current fund NAV/share <b>{rs(metrics.navPerShare)}</b>. The cash is credited
                  to the <b>Bank Account</b> ledger automatically (with your name in Notes).
                </>
              ) : (
                'Fund NAV/share is not available yet — set Market Value of Equity Investments / accounts first, or enter a Manual Entry NAV above.'
              )}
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
          <Button onClick={submit} disabled={!canSubmit} className="bg-emerald-600 font-bold text-white hover:bg-emerald-500">
            Record Deposit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function WithdrawSharesDialog({
  investorId,
  open,
  onOpenChange,
}: {
  investorId: string | null
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const { investor, metrics } = useInvestorContext(investorId)
  const withdrawShares = useFundStore((s) => s.withdrawShares)
  const txns = useFundStore((s) => s.txns)
  const penaltyWindowDays = useFundStore((s) => s.settings.penaltyWindowDays)
  const { toast } = useToast()

  const [shares, setShares] = useState('')
  const [date, setDate] = useState(dateInputValue())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const sharesNum = Number(shares)
  const valid = investor != null && Number.isFinite(sharesNum) && sharesNum > 0 && sharesNum <= investor.shares + 1e-9

  // ★ STEP 4 — live FIFO plan: which lots are consumed, which pay the 2% exit
  // load. Mirrors exactly what withdrawShares() will execute (same pure planner).
  const plan = useMemo(() => {
    if (!investor || !Number.isFinite(sharesNum) || sharesNum <= 0 || sharesNum > investor.shares + 1e-9) {
      return null
    }
    try {
      return planFifoRedemption(
        buildFifoLots(txns, investor.id),
        sharesNum,
        metrics.navPerShare,
        date || dateInputValue(),
        penaltyWindowDays
      )
    } catch {
      return null
    }
  }, [investor, sharesNum, txns, metrics.navPerShare, date, penaltyWindowDays])

  function submit() {
    if (!investor) return
    setError(null)
    try {
      const txn = withdrawShares(investor.id, sharesNum, date || dateInputValue(), note.trim() || 'Share redemption')
      toast({
        title: `Shares withdrawn — ${investor.kgfUid}`,
        description: `${Math.abs(txn.sharesDelta).toLocaleString('en-US', { maximumFractionDigits: 3 })} shares redeemed for ${rs(txn.amount)} at NAV/share ${rs(txn.navAtTxn)}. Bank rows: net payout −${rs(txn.netPaid ?? txn.amount)} + transaction fee −${rs(WITHDRAWAL_TX_FEE)} − exit load +${rs(txn.exitLoad ?? 0)} credited (+) to the bank (gross = payout + fee + load).`,
      })
      setShares('')
      setNote('')
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the withdrawal.')
    }
  }

  if (!investor) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowDownToLine className="h-5 w-5 text-rose-400" /> Withdraw Shares
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            {investor.kgfUid} — {investor.name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-md border border-white/10 bg-white/5 px-2 py-1.5">
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Holds</p>
              <p className="text-sm font-bold tabular-nums text-white">
                {investor.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </p>
            </div>
            <div className="rounded-md border border-white/10 bg-white/5 px-2 py-1.5">
              <p className="text-[10px] uppercase tracking-wider text-slate-400">NAV/Share</p>
              <p className="text-sm font-bold tabular-nums text-white">{rs(metrics.navPerShare)}</p>
            </div>
            <div className="rounded-md border border-white/10 bg-white/5 px-2 py-1.5">
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Stake Value</p>
              <p className="text-sm font-bold tabular-nums text-white">
                {rs(investor.shares * metrics.navPerShare)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-slate-200">Shares to withdraw *</Label>
              <Input
                type="number"
                step="0.0001"
                min="0"
                max={investor.shares}
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                autoFocus
                className="border-white/15 bg-white/5 text-white"
                placeholder={`max ${investor.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })}`}
              />
              <div className="flex gap-1">
                {[0.25, 0.5, 1].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setShares(String(Math.floor(investor.shares * f * 1e4) / 1e4))}
                    className={cn(
                      'flex-1 rounded border border-white/15 bg-white/5 px-1 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/10 hover:text-white',
                      f === 1 && 'text-rose-300'
                    )}
                  >
                    {f === 1 ? 'All' : `${f * 100}%`}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="border-white/15 bg-white/5 text-white" />
              <div className="space-y-1.5">
                <Label className="text-slate-200">Note</Label>
                <Input value={note} onChange={(e) => setNote(e.target.value)} className="border-white/15 bg-white/5 text-white" placeholder="redemption reason" />
              </div>
            </div>
          </div>

          {valid && plan && !plan.insufficient ? (
            <div className="rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <p className="mb-1.5 font-semibold uppercase tracking-wider">
                FIFO lot breakdown — oldest lots redeemed first
              </p>
              <div className="space-y-1">
                {plan.slices.map((s) => (
                  <div key={s.lotTxnId} className="flex items-start justify-between gap-2">
                    <span>
                      {s.shares.toLocaleString('en-US', { maximumFractionDigits: 3 })} sh · lot{' '}
                      {kgfDate(s.lotDate)}
                      {s.dateUnparseable
                        ? ' — date unparseable, no penalty charged'
                        : s.penalized
                          ? ` — held ${s.heldDays}d < ${penaltyWindowDays}d window`
                          : ` — held ${s.heldDays}d (penalty-free)`}
                    </span>
                    <span className={`shrink-0 font-semibold ${s.penalized ? 'text-rose-300' : 'text-slate-300'}`}>
                      {s.penalized ? `⚠ 2% = ${rs(s.penalty)}` : 'no load'}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-1.5 space-y-1 border-t border-white/10 pt-1.5">
                <div className="flex justify-between">
                  <span>Gross redemption value ({plan.totalShares.toLocaleString('en-US', { maximumFractionDigits: 3 })} × {rs(metrics.navPerShare)})</span>
                  <b className="tabular-nums">{rs(plan.totalAmount)}</b>
                </div>
                <div className="flex justify-between">
                  <span>Exit load — 2% on penalized lots only (CREDITED (+) to the bank as income)</span>
                  <b className="tabular-nums text-rose-300">−{rs(plan.totalPenalty)}</b>
                </div>
                <div className="flex justify-between">
                  <span>Transaction fee — deducted (−) from the bank as a transaction cost</span>
                  <b className="tabular-nums text-rose-300">−{rs(WITHDRAWAL_TX_FEE)}</b>
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold">Net payout to investor (in hand)</span>
                  <b className="tabular-nums text-emerald-300">{rs(round2(plan.netPayable - WITHDRAWAL_TX_FEE))}</b>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-300">
                Remaining after: <b>{plan.remainingShares.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b> shares.
                Bank ledger rows are written automatically: Cash Outflow {rs(round2(plan.netPayable - WITHDRAWAL_TX_FEE))} (net payout) +
                Cash Outflow {rs(WITHDRAWAL_TX_FEE)} (transaction cost) − Cash Inflow exit load {rs(plan.totalPenalty)} (+).
                Reconciliation: gross {rs(plan.totalAmount)} = payout {rs(round2(plan.netPayable - WITHDRAWAL_TX_FEE))} + fee {rs(WITHDRAWAL_TX_FEE)} + load {rs(plan.totalPenalty)}.
                Equity Market Value is not touched.
              </p>
            </div>
          ) : (
            <div className="rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <span className="flex items-start gap-1.5">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Shares are redeemed FIFO (oldest lots first) at the current fund NAV/share. Enter a
                share quantity between 0 and {investor.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })} — lots
                held fewer than {penaltyWindowDays} days pay a 2% exit load.
              </span>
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
          <Button onClick={submit} disabled={!valid} className="bg-rose-600 font-bold text-white hover:bg-rose-500">
            Redeem Shares
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
