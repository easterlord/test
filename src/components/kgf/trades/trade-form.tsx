'use client'

// ============================================================================
// Trade add/edit form.
//
// ★ RISK:REWARD UI & BUG FIX (CRITICAL — see IMPLEMENTATION_GUIDE.md §4.3):
//   Old bug: the ratio sometimes displayed "0" or vanished (uncoerced inputs,
//   division by zero, blank strings). The fix:
//     1. All inputs coerced via Number() and validated by suggestRiskReward()
//        (metrics.ts) which returns null instead of a bogus 0.
//     2. The input box is EDITABLE — a manual ratio always wins until the
//        Take Profit / Stop Loss / Entry changes, then a fresh suggestion is
//        auto-filled.
//     3. Below the input, the helper text renders the EXACT required format:
//        `Suggested 1 : [X] — from Take Profit & Stop Loss (Rs [R] vs Rs [S]) · editable`
//        with graceful guidance text when a suggestion is impossible.
// ============================================================================

import { useMemo, useState } from 'react'
import { FolderTree, RotateCcw, TriangleAlert } from 'lucide-react'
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { formatRatio, riskRewardHelperText, suggestRiskReward } from '@/lib/metrics'
import { isCorporateActionSide } from '@/lib/types'
import { oversellError as oversellErrorSafe, unitsHeld } from '@/lib/holdings'
import { dateInputValue, rs } from '@/lib/format'
import {
  DECISION_OPTIONS,
  DEFAULT_TRADE_DECISION,
  tradeTotal,
} from '@/lib/types'
import type { Trade, TradeDecision, TradeSide } from '@/lib/types'

interface FormState {
  date: string
  manager: string
  decisionMaking: TradeDecision
  symbol: string
  sector: string
  side: TradeSide
  quantity: string
  entryPrice: string
  takeProfit: string
  stopLoss: string
  riskReward: string
  notes: string
}

const EMPTY: FormState = {
  date: dateInputValue(),
  manager: '',
  decisionMaking: DEFAULT_TRADE_DECISION,
  symbol: '',
  sector: '',
  side: 'BUY',
  quantity: '',
  entryPrice: '',
  takeProfit: '',
  stopLoss: '',
  riskReward: '',
  notes: '',
}

/** Accepts "2.5", "1:2.5", "1 : 2.5" → 2.5. Returns undefined when invalid. */
export function parseRiskRewardInput(raw: string): number | undefined {
  const s = String(raw ?? '').trim()
  if (!s) return undefined
  const m = s.match(/^1\s*:\s*([0-9.]+)$/i) ?? s.match(/^([0-9.]+)$/i)
  const n = Number(m ? m[1] : s)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined
}

export function TradeFormDialog({
  open,
  onOpenChange,
  editing,
  onManageSectors,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  editing: Trade | null
  onManageSectors: () => void
}) {
  const sectors = useFundStore((s) => s.settings.sectors)
  const trades = useFundStore((s) => s.trades)
  const addTrade = useFundStore((s) => s.addTrade)
  const updateTrade = useFundStore((s) => s.updateTrade)
  const addSector = useFundStore((s) => s.addSector)
  const { toast } = useToast()

  const [form, setForm] = useState<FormState>(EMPTY)
  const [newSector, setNewSector] = useState('')
  const [error, setError] = useState<string | null>(null)

  const entry = Number(form.entryPrice)
  const tp = Number(form.takeProfit)
  const sl = Number(form.stopLoss)
  const qty = Number(form.quantity)
  const symbolUpper = form.symbol.trim().toUpperCase()

  // ★ SPEC UPDATE — corporate actions (BONUS / DIVIDEND) use dedicated fields.
  const corporate = isCorporateActionSide(form.side)
  const isDividend = form.side === 'DIVIDEND'
  const isBonus = form.side === 'BONUS'

  // ★ SPEC UPDATE — OVERSELL VALIDATION: live holdings of the typed symbol and
  // a friendly error BEFORE the store is even asked.
  const held = useMemo(() => (symbolUpper ? unitsHeld(trades, symbolUpper) : 0), [trades, symbolUpper])
  const oversellMsg = useMemo(() => {
    if (form.side !== 'SELL' || !symbolUpper) return null
    // Validate the hypothetical journal (this trade replaced when editing).
    const probe: Trade = {
      id: editing?.id ?? '__form_probe__',
      date: form.date,
      manager: form.manager,
      decisionMaking: form.decisionMaking,
      symbol: symbolUpper,
      sector: form.sector,
      side: 'SELL',
      quantity: Number.isFinite(qty) && qty > 0 ? qty : 0,
      entryPrice: Number.isFinite(entry) && entry > 0 ? entry : 0,
    }
    const others = trades.filter((t) => t.id !== (editing?.id ?? '__form_probe__'))
    return oversellErrorSafe([...others, probe], symbolUpper)
  }, [form.side, form.date, form.manager, form.decisionMaking, form.sector, symbolUpper, qty, entry, trades, editing])

  // Fresh suggestion from TP & SL — null when impossible (fixes the "0" bug).
  const suggestion = useMemo(
    () => suggestRiskReward({ entryPrice: entry, takeProfit: tp, stopLoss: sl }),
    [entry, tp, sl]
  )

  // ── R:R source of truth (no effect needed) ──
  // The displayed ratio is the manual override ONLY while the prices that were
  // on screen when it was typed are unchanged (rrSig). The moment Entry/TP/SL
  // change, the fresh suggestion auto-fills again. Manual values always win
  // over the suggestion — the input is genuinely editable.
  const [rrManual, setRRManual] = useState<{ sig: string; value: string } | null>(null)
  const rrSig = `${entry}|${tp}|${sl}`
  const suggestedStr = suggestion ? formatRatio(suggestion.ratio) : ''
  const rrValue = rrManual && rrManual.sig === rrSig ? rrManual.value : suggestedStr
  const isManualRR = Boolean(rrManual && rrManual.sig === rrSig)

  // Render-time dialog reset: seed form state when the dialog opens.
  const [wasOpen, setWasOpen] = useState(false)
  if (open && !wasOpen) {
    setWasOpen(true)
    setError(null)
    setNewSector('')
    setRRManual(null)
    if (editing) {
      setForm({
        date: editing.date?.slice(0, 10) ?? dateInputValue(),
        manager: editing.manager ?? '',
        decisionMaking: editing.decisionMaking ?? DEFAULT_TRADE_DECISION,
        symbol: editing.symbol,
        sector: editing.sector,
        side: editing.side,
        quantity: String(editing.quantity),
        entryPrice: String(editing.entryPrice),
        takeProfit: editing.takeProfit != null ? String(editing.takeProfit) : '',
        stopLoss: editing.stopLoss != null ? String(editing.stopLoss) : '',
        riskReward: '',
        notes: editing.notes ?? '',
      })
    } else {
      setForm(EMPTY)
    }
  } else if (!open && wasOpen) {
    setWasOpen(false)
  }

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const totalValue = Number.isFinite(qty) && Number.isFinite(entry) && qty > 0 ? tradeTotal({ quantity: qty, entryPrice: entry }) : undefined

  function handleAddSector() {
    const name = newSector.trim().toUpperCase()
    if (!name) return
    const res = addSector(name)
    if (res.ok) {
      setForm((f) => ({ ...f, sector: name }))
      setNewSector('')
      toast({ title: 'Sector added', description: name })
    } else {
      toast({ title: 'Could not add sector', description: res.error, variant: 'destructive' })
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (!form.symbol.trim()) return setError('Stock Ticker is required.')
    if (!form.sector) return setError('Sector is required.')
    if (!Number.isFinite(qty) || qty <= 0) return setError('Share Quantity must be a positive number.')
    if (!corporate && (!Number.isFinite(entry) || entry <= 0))
      return setError('Entry Price must be a positive number.')
    if (isBonus && entry > 0) {
      // Bonus shares are free — keep the workbook semantics consistent.
      return setError('Bonus Shares are recorded at price 0 (free shares). Leave the price blank.')
    }
    if (isDividend && (!Number.isFinite(entry) || entry <= 0)) {
      return setError('Enter the dividend PER SHARE — total = quantity × dividend per share.')
    }
    // ★ SPEC UPDATE — oversell validation alert (requirement 5).
    if (form.side === 'SELL' && oversellMsg) return setError(oversellMsg)

    const rr = parseRiskRewardInput(rrValue)
    const data = {
      date: form.date || dateInputValue(),
      manager: form.manager.trim(),
      decisionMaking: form.decisionMaking,
      symbol: form.symbol.trim().toUpperCase(),
      sector: form.sector,
      side: form.side,
      quantity: qty,
      // BONUS rows are priced at 0 (free shares) by workbook semantics.
      entryPrice: isBonus ? 0 : entry,
      takeProfit: corporate ? undefined : tp > 0 ? tp : undefined,
      stopLoss: corporate ? undefined : sl > 0 ? sl : undefined,
      riskReward: corporate ? undefined : rr,
      notes: form.notes.trim() || undefined,
    }

    if (editing) {
      try {
        updateTrade(editing.id, data)
        toast({ title: 'Trade updated', description: `${data.symbol} ${data.side} ${data.quantity}` })
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not update the trade.')
        return
      }
    } else {
      try {
        addTrade(data)
        toast({ title: 'Trade logged', description: `${data.symbol} ${data.side} ${data.quantity}` })
      } catch (err) {
        // e.g. oversell rejected by the store — show the validation alert.
        setError(err instanceof Error ? err.message : 'Could not log the trade.')
        return
      }
    }
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-white/10 bg-[#0F3054] text-white sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit Trade' : 'Log New Trade'}</DialogTitle>
          <DialogDescription className="text-slate-400">
            Internal KGF trade record — no external market data is fetched.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-slate-200">Date *</Label>
            <Input type="date" value={form.date} onChange={set('date')} className="border-white/15 bg-white/5 text-white" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-200">Action *</Label>
            <Select value={form.side} onValueChange={(v) => setForm((f) => ({ ...f, side: v as TradeSide }))}>
              <SelectTrigger className="border-white/15 bg-white/5 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-white/10 bg-[#0F3054] text-white">
                <SelectItem value="BUY">BUY</SelectItem>
                <SelectItem value="SELL">SELL</SelectItem>
                {/* ★ SPEC UPDATE — corporate-action transaction types */}
                <SelectItem value="BONUS">BONUS SHARES</SelectItem>
                <SelectItem value="DIVIDEND">CASH DIVIDEND</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-slate-200">Stock Ticker *</Label>
            <Input value={form.symbol} onChange={set('symbol')} placeholder="NLIC" className="border-white/15 bg-white/5 text-white uppercase placeholder:text-slate-500" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-200">Portfolio Manager</Label>
            <Input value={form.manager} onChange={set('manager')} placeholder="Swaraj" className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
          </div>

          {/* Sector: dynamic dropdown + inline add + manage */}
          <div className="space-y-1.5">
            <Label className="text-slate-200">Sector *</Label>
            <div className="flex gap-1.5">
              <Select value={form.sector} onValueChange={(v) => setForm((f) => ({ ...f, sector: v }))}>
                <SelectTrigger className="w-full border-white/15 bg-white/5 text-white">
                  <SelectValue placeholder="Select sector" />
                </SelectTrigger>
                <SelectContent className="border-white/10 bg-[#0F3054] text-white">
                  {sectors.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                onClick={onManageSectors}
                title="Add new / delete unused sectors"
                className="shrink-0 border-white/20 bg-white/5 px-2.5 text-white hover:bg-white/10 hover:text-white"
              >
                <FolderTree className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex gap-1.5">
              <Input
                value={newSector}
                onChange={(e) => setNewSector(e.target.value)}
                placeholder="Add new sector…"
                className="h-8 border-white/15 bg-white/5 text-xs text-white placeholder:text-slate-500"
              />
              <Button type="button" size="sm" variant="outline" onClick={handleAddSector} className="h-8 shrink-0 border-[#F97316]/40 bg-[#F97316]/10 px-2.5 text-[11px] font-bold text-[#FDBA74] hover:bg-[#F97316]/20">
                + Add
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-slate-200">Decision Making</Label>
            <Select
              value={form.decisionMaking}
              onValueChange={(v) => setForm((f) => ({ ...f, decisionMaking: v as TradeDecision }))}
            >
              <SelectTrigger className="w-full border-white/15 bg-white/5 text-white">
                <SelectValue placeholder="Select decision mode" />
              </SelectTrigger>
              <SelectContent className="border-white/10 bg-[#0F3054] text-white">
                {DECISION_OPTIONS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-slate-200">Share Quantity *</Label>
            <Input type="number" step="1" min="0" value={form.quantity} onChange={set('quantity')} className="border-white/15 bg-white/5 text-white" placeholder={isDividend ? 'entitled shares (e.g. 100)' : '100'} />
            {form.side === 'SELL' && symbolUpper ? (
              <p className="text-[11px] text-slate-400">
                Currently held: <b className="tabular-nums text-slate-200">{held.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b> {symbolUpper} units
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-200">
              {isDividend
                ? 'Dividend per Share (Rs) *'
                : isBonus
                  ? 'Stock Price per Share — BONUS = 0 (free)'
                  : 'Stock Price per Share *'}
            </Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={form.entryPrice}
              onChange={set('entryPrice')}
              disabled={isBonus}
              className="border-white/15 bg-white/5 text-white disabled:opacity-50"
              placeholder={isBonus ? '0 — bonus shares are free' : '765.50'}
            />
          </div>

          {/* ★ OVERSELL VALIDATION ALERT (requirement 5) — live, before submit */}
          {form.side === 'SELL' && oversellMsg ? (
            <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 sm:col-span-2">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{oversellMsg}</span>
            </div>
          ) : null}

          {/* Total — ALWAYS auto-calculated (Share Quantity × Stock Price per Share) */}
          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex items-center justify-between rounded-md border border-[#F97316]/25 bg-[#F97316]/10 px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-orange-200">
                {isDividend ? 'Cash Dividend Total (auto-calculated)' : 'Total (auto-calculated)'}
              </span>
              <span className="text-sm font-bold tabular-nums text-white">
                {totalValue != null ? rs(totalValue) : '—'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {isDividend
                ? 'Cash dividend = entitled shares × dividend per share. Recording it automatically credits the Bank ledger (“Cash Dividend”).'
                : isBonus
                  ? 'Bonus shares are free: quantity ADJUSTS upward at zero cost, so the average cost per share falls. No cash moves.'
                  : 'Total = Share Quantity × Stock Price per Share. It is derived automatically and cannot be edited.'}
            </p>
          </div>

          {isBonus ? null : (
            <>
              <div className="space-y-1.5">
                <Label className="text-slate-200">Take Profit (Rs)</Label>
                <Input type="number" step="0.01" min="0" value={form.takeProfit} onChange={set('takeProfit')} className="border-white/15 bg-white/5 text-white" placeholder="900" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-slate-200">Stop Loss (Rs)</Label>
                <Input type="number" step="0.01" min="0" value={form.stopLoss} onChange={set('stopLoss')} className="border-white/15 bg-white/5 text-white" placeholder="725" />
              </div>
            </>
          )}

          {/* ── Risk:Reward editable input + EXACT helper text ─────────────── */}
          {!corporate ? (
          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="rr-input" className="text-slate-200">
                Risk : Reward
              </Label>
              {isManualRR && suggestion ? (
                <button
                  type="button"
                  onClick={() => setRRManual(null)}
                  className="flex items-center gap-1 text-xs text-[#FDBA74] hover:text-[#F97316]"
                >
                  <RotateCcw className="h-3 w-3" /> Reset to suggestion
                </button>
              ) : null}
            </div>
            <Input
              id="rr-input"
              value={rrValue}
              onChange={(e) => setRRManual({ sig: rrSig, value: e.target.value })}
              placeholder={suggestion ? `Suggested 1 : ${formatRatio(suggestion.ratio)}` : 'e.g. 1:2 or 2'}
              className="border-white/15 bg-white/5 font-semibold text-white placeholder:text-slate-500"
              inputMode="decimal"
            />
            {/* Dynamic helper text — exact required format, or graceful guidance. */}
            {suggestion ? (
              <p className="rounded-md border border-[#F97316]/25 bg-[#F97316]/10 px-3 py-1.5 text-xs font-medium text-orange-200">
                {riskRewardHelperText(suggestion)}
              </p>
            ) : (
              <p className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-400">
                Enter Entry Price, Take Profit &amp; Stop Loss above to see the suggested Risk :
                Reward here. The ratio is editable — type any value (e.g. 1:2 or 2).
              </p>
            )}
          </div>
          ) : null}

          <div className="space-y-1.5 sm:col-span-2">
            <Label className="text-slate-200">Thesis / Notes</Label>
            <textarea
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              rows={2}
              placeholder="Investment thesis, technicals…"
              className="w-full rounded-md border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316]"
            />
          </div>

          {error ? (
            <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300 sm:col-span-2">
              {error}
            </p>
          ) : null}

          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} className="text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </Button>
            <Button type="submit" className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
              {editing ? 'Save Changes' : 'Log Trade'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
