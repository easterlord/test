'use client'

// ============================================================================
// ADMIN MODULE: Fee Earnings
// FEATURE — checked-and-balanced revenue ledger of the management fee.
//
// DATA ROUTING: whenever the admin executes "Management Fee Deduction"
// (Dashboard → Deduct Accrued Fee → confirm modal), the store action
// deductManagementFee() appends an immutable FeeEvent — the exact deducted
// amount, the daily fee, days charged, the NAV snapshot and the annual rate.
// This module READS that ledger; there is no second bookkeeping copy, so the
// two can never drift apart. Deleting (reversing) a deduction removes its row.
//
// ★ SPEC UPDATE — MANUAL FEE ENTRIES in Cash Inflow / Cash Outflow terms:
// a CASH INFLOW entry INCREASES the management fee (fee income recorded by
// hand); a CASH OUTFLOW entry DECREASES it (refund / correction). Manual
// entries are fee-ledger records ONLY (never touch the Bank account), so the
// accrual reconciliation (dailyFee × days) applies to AUTO events alone.
// The cumulative column runs a NET total: Cash Inflows (+) minus Cash
// Outflows (−).
//
// UI: KPI strip + per-row "✓ balanced" verification for auto events + a
// chronological list with a running cumulative net total, like a cash book.
// ============================================================================

import { useMemo } from 'react'
import { ArrowDownRight, ArrowUpRight, BadgeCheck, CircleAlert, Coins, ReceiptText, TrendingUp } from 'lucide-react'
import { SectionCard, KpiCard, useHydrated } from '@/components/kgf/shared'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useFundStore } from '@/lib/store'
import { computeFundMetrics } from '@/lib/metrics'
import { accruedManagementFee } from '@/lib/fees'
import { kgfDate, round2, rs } from '@/lib/format'
import type { FeeEvent } from '@/lib/types'

/** One chronological cash-book row of the fee ledger. */
interface FeeRow {
  event: FeeEvent
  sn: number
  recomputed: number
  /** AUTO events: amount === dailyFee × days. MANUAL events: always true (no accrual formula). */
  balanced: boolean
  /** true = Cash Outflow (fee DECREASES — refund/correction); false = fee increase (Cash Inflow / auto). */
  isDecrease: boolean
  isManual: boolean
  cumulative: number
}

export function FeeEarningsModule() {
  useHydrated()
  const feeEvents = useFundStore((s) => s.feeEvents)
  const investors = useFundStore((s) => s.investors)
  const txns = useFundStore((s) => s.txns)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })
  const todayIso = new Date().toISOString().slice(0, 10)

  // Chronological cash book (oldest → newest) with a running cumulative NET
  // total (Cash Inflows + increase the fee · Cash Outflows − decrease it) and
  // a live per-row balance check for the automated accrual deductions (amount
  // must equal dailyFee × days, 2dp).
  const rows = useMemo<FeeRow[]>(() => {
    const chrono = [...feeEvents].sort((a, b) => a.date.localeCompare(b.date))
    return chrono.reduce<{ list: FeeRow[]; running: number }>(
      ({ list, running }, event, i) => {
        const amount = round2(event.amount)
        const isManual = (event.kind ?? 'auto') === 'manual'
        // CASH OUTFLOW (manual 'OUT') decreases the fee; everything else
        // (auto accrual deductions + manual Cash Inflows) increases it.
        const isDecrease = isManual && event.direction === 'OUT'
        const recomputed = isManual ? amount : round2(event.dailyFee * event.days)
        const balanced = Math.abs(recomputed - amount) < 0.005
        const signed = isDecrease ? -amount : amount
        const cumulative = round2(running + signed)
        return {
          list: [...list, { event, sn: i + 1, recomputed, balanced, isDecrease, isManual, cumulative }],
          running: cumulative,
        }
      },
      { list: [], running: 0 }
    ).list
  }, [feeEvents])

  // ★ Direction-aware totals (Cash Inflow increases · Cash Outflow decreases).
  const feeIncreases = round2(feeEvents.filter((e) => !((e.kind ?? 'auto') === 'manual' && e.direction === 'OUT')).reduce((a, e) => a + round2(e.amount), 0))
  const feeDecreases = round2(feeEvents.filter((e) => (e.kind ?? 'auto') === 'manual' && e.direction === 'OUT').reduce((a, e) => a + round2(e.amount), 0))
  const netCollected = round2(feeIncreases - feeDecreases)

  // Accrual reconciliation applies ONLY to the automated daily deductions —
  // manual entries carry their typed amount (no dailyFee × days formula).
  const autoEvents = feeEvents.filter((e) => (e.kind ?? 'auto') === 'auto')
  const autoRecorded = round2(autoEvents.reduce((a, e) => a + round2(e.amount), 0))
  const autoRecomputed = round2(autoEvents.reduce((a, e) => a + round2(round2(e.dailyFee * e.days)), 0))
  const diff = round2(autoRecorded - autoRecomputed)
  const balanced = Math.abs(diff) < 0.005
  const latest = rows.length > 0 ? rows[rows.length - 1].event : null

  // Unbilled accrual since the last deduction (or the tracking start).
  const accrual = accruedManagementFee(
    metrics.fundNav,
    settings.managementFeePct,
    settings.feeAccruedThrough ?? settings.feeTrackingStart,
    todayIso
  )

  return (
    <div className="flex flex-col gap-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Net Fees Collected"
          value={rs(netCollected, 2)}
          sub={`inflows ${rs(feeIncreases, 0)} − outflows ${rs(feeDecreases, 0)}`}
        />
        <KpiCard
          label="Latest Fee Entry"
          value={latest ? `${latest.kind === 'manual' && latest.direction === 'OUT' ? '−' : ''}${rs(latest.amount, 2)}` : '—'}
          sub={
            latest
              ? `${kgfDate(latest.date)} · ${latest.kind === 'manual' ? (latest.direction === 'OUT' ? 'Cash Outflow (fee decreased)' : 'Cash Inflow (fee increased)') : `${latest.days}d @ ${rs(latest.dailyFee)}/day`}`
              : 'no fee recorded yet'
          }
        />
        <KpiCard
          label="Accrual Reconciliation"
          value={balanced ? 'BALANCED ✓' : `CHECK — Δ ${rs(Math.abs(diff))}`}
          sub={balanced ? 'auto deductions: recorded = dailyFee × days' : 'recorded vs recomputed mismatch (auto events)'}
        />
        <KpiCard
          label="Unbilled Accrual"
          value={rs(accrual.amount, 2)}
          sub={
            accrual.days > 0
              ? `${accrual.days}d since ${accrual.throughDate ? kgfDate(accrual.throughDate) : 'start'} — not yet deducted`
              : 'fee is up to date — nothing pending'
          }
        />
      </div>

      {/* Reconciliation strip — the "checked and balanced" proof (auto events) */}
      <SectionCard
        title="Accrual Reconciliation"
        actions={
          <span
            className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-bold uppercase tracking-wider ${
              balanced ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            {balanced ? <BadgeCheck className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
            {balanced ? 'Checked & Balanced' : 'Mismatch — investigate'}
          </span>
        }
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Auto deductions recorded</p>
            <p className="text-base font-bold tabular-nums text-white">{rs(autoRecorded)}</p>
          </div>
          <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Recomputed (Σ dailyFee × days)</p>
            <p className="text-base font-bold tabular-nums text-white">{rs(autoRecomputed)}</p>
          </div>
          <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">Difference</p>
            <p className={`text-base font-bold tabular-nums ${balanced ? 'text-emerald-300' : 'text-rose-300'}`}>
              {rs(diff)}
            </p>
          </div>
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
          <ReceiptText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Every automated deduction is logged here with its exact amount, daily fee, days charged,
          NAV snapshot and annual rate; the deducted amount is debited from the Bank (EBL) account
          through a matching “Management fee” ledger entry, and reversing a deduction removes its
          row and that ledger entry. Manual entries are Cash Inflow (fee increases) / Cash Outflow
          (fee decreases) records only — they never touch the Bank account and are excluded from
          the accrual check.
        </p>
      </SectionCard>

      {/* Chronological fee cash book */}
      <SectionCard
        title="Fee Ledger (Chronological)"
        actions={
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Coins className="h-3.5 w-3.5" />
            Net total: {rs(netCollected, 2)}
          </span>
        }
      >
        <p className="mb-3 text-xs text-slate-500">
          Each fee event from first to last — the Cumulative column carries the NET collected total
          forward row by row (Cash Inflows increase the fee, Cash Outflows decrease it), and every
          automated accrual deduction is re-verified against the fee formula.
        </p>
        <div className="kgf-scroll max-h-[56vh] overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">SN</TableHead>
                <TableHead className="text-slate-300">Date</TableHead>
                <TableHead className="text-slate-300">Kind</TableHead>
                <TableHead className="text-right text-slate-300">Days</TableHead>
                <TableHead className="text-right text-slate-300">Fund NAV at Fee</TableHead>
                <TableHead className="text-right text-slate-300">Rate (% p.a.)</TableHead>
                <TableHead className="text-right text-slate-300">Daily Fee</TableHead>
                <TableHead className="text-right text-slate-300">Amount</TableHead>
                <TableHead className="text-right text-slate-300">Cumulative Net</TableHead>
                <TableHead className="text-center text-slate-300">Check</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="py-8 text-center text-slate-400">
                    No fee entries recorded yet — automated deductions and manual entries will
                    appear here.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map(({ event: e, sn, balanced: ok, isDecrease, isManual, cumulative }) => (
                  <TableRow key={e.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="tabular-nums text-slate-400">{sn}</TableCell>
                    <TableCell className="whitespace-nowrap text-slate-200">
                      {kgfDate(e.date)}
                      {e.note ? (
                        <span className="ml-1.5 max-w-[180px] truncate align-middle text-[11px] text-slate-500" title={e.note}>
                          — {e.note}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isDecrease ? 'bg-rose-500/15 text-rose-300' : isManual ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {isDecrease ? <ArrowDownRight className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                        {isDecrease ? 'CASH OUTFLOW' : isManual ? 'CASH INFLOW' : 'AUTO'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-300">{e.days}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-300">{rs(e.navAtFee)}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-300">{e.feeRatePct}%</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-300">{rs(e.dailyFee)}</TableCell>
                    <TableCell className={`text-right font-bold tabular-nums ${isDecrease ? 'text-rose-300' : 'text-emerald-300'}`}>
                      {isDecrease ? '−' : ''}
                      {rs(e.amount)}
                    </TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-white">{rs(cumulative)}</TableCell>
                    <TableCell className="text-center">
                      {ok ? (
                        <BadgeCheck
                          className="ml-auto h-4 w-4 text-emerald-400"
                          aria-label={isManual ? 'Recorded by hand (no accrual check)' : 'Balanced'}
                        />
                      ) : (
                        <CircleAlert
                          className="ml-auto h-4 w-4 text-rose-400"
                          aria-label={`Mismatch: recomputed ${rs(round2(e.dailyFee * e.days))}`}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500">
          <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Automated deductions: daily fee = (Fund NAV × rate ÷ 100) ÷ 365; deduction = daily fee ×
          days, debited from the Bank account. Manual entries are Cash Inflow (fee increases) /
          Cash Outflow (fee decreases) records recorded by hand — they leave the Bank untouched and
          carry their typed amount as-is.
        </p>
      </SectionCard>
    </div>
  )
}
