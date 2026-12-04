'use client'

// ============================================================================
// Trade Log Excel/CSV Import (spec §2C).
//   header alias map → row normalization (side/decision/R:R coercion) →
//   validation preview → importTrades(). Handles the real KGF workbook headers
//   ("Portfolio Manager", "Stock Ticker", "Share Quantity",
//   "Stock Price per Share", "Take profit", "Stop Loss", "Risk:Reward" as
//   "1:3" text) plus generic aliases.
//
// ISSUE 2 — robust import pipeline: file reading and header mapping flow
// through src/lib/import-parse.ts (friendly errors for corrupt/encrypted/
// empty files, exact-first alias matching), every row failure is reported
// with its actual reason, and a failed import never closes the dialog
// silently — the preview stays open with the failing rows highlighted.
// ============================================================================

import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { exportToCsv, round2, rs } from '@/lib/format'
import {
  DECISION_OPTIONS,
  DEFAULT_TRADE_DECISION,
  tradeTotal,
} from '@/lib/types'
import type { Trade, TradeDecision, TradeSide } from '@/lib/types'
import {
  ImportFileError,
  buildHeaderMap,
  cellDateIso,
  cellNumber,
  cellText,
  classifyImportFileError,
  readFileRows,
} from '@/lib/import-parse'
import { parseRiskRewardInput } from './trade-form'

interface ParsedTrade {
  row: number
  data: Omit<Trade, 'id'>
  status: 'ok' | 'error'
  message: string
}

const TRADE_ALIASES: Record<string, string[]> = {
  date: ['date', 'trade date', 'entry date'],
  manager: ['portfolio manager', 'manager', 'pm'],
  decisionMaking: ['decision making', 'decision', 'decision mode', 'decision-making'],
  symbol: ['stock ticker', 'ticker', 'symbol', 'script', 'stock', 'instrument'],
  sector: ['sector'],
  side: ['action', 'side', 'buy/sell', 'type'],
  quantity: ['share quantity', 'quantity', 'qty', 'shares', 'no. of shares'],
  entryPrice: ['stock price per share', 'price per share', 'entry price', 'price', 'rate'],
  takeProfit: ['take profit', 'takeprofit', 'target', 'tp'],
  stopLoss: ['stop loss', 'stoploss', 'sl'],
  riskReward: ['risk:reward', 'risk reward', 'risk:reward ratio', 'rr', 'r:r'],
  notes: ['thesis', 'notes', 'note', 'remarks', 'remark'],
}

function normalizeSide(v: unknown): TradeSide {
  const s = String(v ?? '').trim().toUpperCase()
  return s.startsWith('S') ? 'SELL' : 'BUY'
}

/** Map the workbook's "Decision Making" cell onto a valid option (default Individual). */
function normalizeDecision(v: unknown): TradeDecision {
  const s = String(v ?? '').trim().toLowerCase()
  if (!s) return DEFAULT_TRADE_DECISION
  const hit = DECISION_OPTIONS.find((d) => d.toLowerCase() === s)
  if (hit) return hit
  if (s.startsWith('indiv')) return 'Individual'
  if (s.startsWith('collect')) return 'Collective'
  if (s.startsWith('comm')) return 'Committee'
  if (s.includes('algo') || s.includes('ai')) return 'AI-Algo'
  return DEFAULT_TRADE_DECISION
}

/** "1:3" → 3, "2.5" → 2.5, "" → undefined, garbage ("1:abc") → undefined. */
function parseRR(v: unknown): number | undefined {
  if (v === '' || v == null) return undefined
  const s = String(v).trim()
  if (s.includes(':')) {
    const parts = s.split(':')
    const last = Number(parts[parts.length - 1].trim())
    return Number.isFinite(last) && last > 0 ? round2(last) : undefined
  }
  return parseRiskRewardInput(s)
}

export function TradeImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const importTrades = useFundStore((s) => s.importTrades)
  const sectors = useFundStore((s) => s.settings.sectors)
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)

  const [rows, setRows] = useState<ParsedTrade[]>([])
  const [fileName, setFileName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const okCount = rows.filter((r) => r.status === 'ok').length

  function reset() {
    setRows([])
    setFileName(null)
    setError(null)
    setNotice(null)
  }

  async function handleFile(file: File) {
    setError(null)
    setNotice(null)
    setRows([])
    setFileName(file.name)
    let json: Record<string, unknown>[]
    try {
      // ISSUE 2 — one pipeline, one error contract: every failure below
      // arrives as an ImportFileError with a message the admin can act on.
      const XLSX = await import('xlsx')
      json = await readFileRows(file, XLSX.read, XLSX.utils.sheet_to_json)
    } catch (e) {
      setError(e instanceof ImportFileError ? e.message : classifyImportFileError(e))
      return
    }
    if (json.length === 0) {
      setError('The first sheet of this file has no data rows.')
      return
    }

    const map = buildHeaderMap(Object.keys(json[0]), TRADE_ALIASES)
    if (!map.symbol || !map.quantity || !map.entryPrice) {
      setError(
        'Could not find the required columns: Stock Ticker / Symbol, Quantity and Entry Price. Use "Download Template" to see the accepted headers.'
      )
      return
    }

    const sectorSet = new Set(sectors.map((s) => s.toUpperCase()))
    const parsed: ParsedTrade[] = []

    json.forEach((raw, idx) => {
      const rowNo = idx + 2
      const symbol = String(raw[map.symbol] ?? '').trim().toUpperCase()
      const quantity = cellNumber(map.quantity ? raw[map.quantity] : undefined)
      const entryPrice = cellNumber(map.entryPrice ? raw[map.entryPrice] : undefined)

      if (!symbol || !quantity || quantity <= 0 || !entryPrice || entryPrice <= 0) {
        parsed.push({
          row: rowNo,
          data: { date: '', manager: '', decisionMaking: DEFAULT_TRADE_DECISION, symbol: symbol || '?', sector: '', side: 'BUY', quantity: quantity ?? 0, entryPrice: entryPrice ?? 0 },
          status: 'error',
          message: !symbol ? 'Missing symbol' : !quantity ? 'Missing/invalid quantity' : 'Missing/invalid entry price',
        })
        return
      }

      const tp = cellNumber(map.takeProfit ? raw[map.takeProfit] : undefined)
      const sl = cellNumber(map.stopLoss ? raw[map.stopLoss] : undefined)
      const sectorRaw = map.sector ? String(raw[map.sector] ?? '').trim().toUpperCase() : ''
      const sector = sectorRaw || 'OTHERS'
      const warnings: string[] = []
      if (tp != null && tp <= 0) {
        warnings.push('Take Profit dropped (must be positive)')
      }
      if (sl != null && sl <= 0) {
        warnings.push('Stop Loss dropped (must be positive)')
      }
      const sectorNote = sectorSet.has(sector)
        ? 'ready'
        : `ready · sector "${sector}" not in list (kept as-is)`
      const message = warnings.length ? `${sectorNote} · ${warnings.join(' · ')}` : sectorNote

      parsed.push({
        row: rowNo,
        data: {
          date: map.date ? cellDateIso(raw[map.date]) : new Date().toISOString().slice(0, 10),
          manager: map.manager ? cellText(raw[map.manager]) ?? '' : '',
          decisionMaking: normalizeDecision(map.decisionMaking ? raw[map.decisionMaking] : ''),
          symbol,
          sector,
          side: normalizeSide(map.side ? raw[map.side] : 'BUY'),
          quantity,
          entryPrice,
          takeProfit: tp != null && tp > 0 ? tp : undefined,
          stopLoss: sl != null && sl > 0 ? sl : undefined,
          riskReward: parseRR(map.riskReward ? raw[map.riskReward] : undefined),
          notes: map.notes ? cellText(raw[map.notes]) : undefined,
        },
        status: 'ok',
        message,
      })
    })

    setRows(parsed)
  }

  /**
   * ISSUE 2 — the bulk write is guarded: a store rejection no longer escapes
   * as an unhandled crash; it is reported with its real message and the
   * preview stays open so nothing is lost.
   */
  function runImport() {
    const ok = rows.filter((r) => r.status === 'ok').map((r) => r.data)
    if (ok.length === 0) return
    let n = 0
    try {
      n = importTrades(ok)
    } catch (e) {
      const reason = e instanceof Error ? e.message : 'Unknown error — nothing was imported.'
      setNotice(`Import failed: ${reason}`)
      toast({ title: 'Import failed', description: reason, variant: 'destructive' })
      return
    }
    toast({ title: `Imported ${n} trade${n === 1 ? '' : 's'}`, description: 'Review them in the Trade Log table.' })
    reset()
    onOpenChange(false)
  }

  function downloadTemplate() {
    exportToCsv(
      'kgf-trade-import-template.csv',
      ['SN', 'Portfolio Manager', 'Decision Making', 'Stock Ticker', 'Sector', 'Action', 'Date', 'Share Quantity', 'Stock Price per Share', 'Total', 'Thesis', 'Take profit', 'Stop Loss', 'Risk:Reward'],
      [
        ['1', 'Swaraj', 'Individual', 'NLIC', 'LIFE INSURANCE', 'Buy', '2026-02-03', '198', '765.5', '151569', 'Strong fundamentals at support', '900', '725', '1:3'],
        ['2', 'Swaraj', 'Individual', 'SICL', 'LIFE INSURANCE', 'Sell', '2026-06-04', '30', '660', '19800', 'Partial profit booking', '', '', ''],
      ]
    )
    toast({ title: 'Template downloaded', description: 'Total is recomputed automatically (Share Quantity × Stock Price per Share). Sector not in the list? It is added as-is.' })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset() }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto border-white/10 bg-[#0F3054] text-white sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[#F97316]" /> Import Trades (Excel / CSV)
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Maps the KGF Trade Log workbook headers (SN, Portfolio Manager, Decision Making,
            Stock Ticker, Sector, Action, Date, Share Quantity, Stock Price per Share, Thesis,
            Take profit, Stop Loss, Risk:Reward) plus generic aliases. &ldquo;Risk:Reward&rdquo;
            accepts &ldquo;1:3&rdquo; or &ldquo;3&rdquo;. Total is always recomputed as
            Share Quantity × Stock Price per Share.
          </DialogDescription>
        </DialogHeader>

        {notice ? (
          <div role="status" className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {notice}
          </div>
        ) : null}

        {rows.length === 0 ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const f = e.dataTransfer.files?.[0]
              if (f) handleFile(f)
            }}
            className="flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-white/20 bg-white/5 px-6 py-10 text-center"
          >
            <Upload className="h-8 w-8 text-slate-400" />
            <p className="text-sm text-slate-300">Drop an .xlsx / .csv file here, or</p>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFile(f)
                e.target.value = '' // allow re-picking the same file after a fix
              }}
            />
            <div className="flex gap-2">
              <Button className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]" onClick={() => fileRef.current?.click()}>
                Choose File
              </Button>
              <Button variant="outline" className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white" onClick={downloadTemplate}>
                <Download className="mr-1.5 h-4 w-4" /> Template
              </Button>
            </div>
            {fileName ? <p className="text-xs text-slate-500">{fileName}</p> : null}
            {error ? (
              <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-left text-sm text-rose-300">
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-1 font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> {okCount} ready
              </span>
              <span className="flex items-center gap-1 rounded bg-rose-500/15 px-2 py-1 font-semibold text-rose-300">
                <XCircle className="h-3.5 w-3.5" /> {rows.length - okCount} errors
              </span>
              {rows.some((r) => r.message.includes('not in list')) ? (
                <span className="flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 font-semibold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" /> unknown sectors will be kept as-is
                </span>
              ) : null}
              <span className="text-slate-500">{fileName}</span>
            </div>

            <div className="kgf-scroll max-h-[44vh] overflow-auto rounded-lg border border-white/10">
              <Table>
                <TableHeader className="sticky top-0 bg-[#0d2c4d]">
                  <TableRow className="border-white/10 hover:bg-transparent">
                    <TableHead className="text-slate-300">Row</TableHead>
                    <TableHead className="text-slate-300">Date</TableHead>
                    <TableHead className="text-slate-300">Portfolio Manager</TableHead>
                    <TableHead className="text-slate-300">Decision</TableHead>
                    <TableHead className="text-slate-300">Symbol</TableHead>
                    <TableHead className="text-slate-300">Sector</TableHead>
                    <TableHead className="text-slate-300">Side</TableHead>
                    <TableHead className="text-right text-slate-300">Qty</TableHead>
                    <TableHead className="text-right text-slate-300">Price</TableHead>
                    <TableHead className="text-right text-slate-300">Total</TableHead>
                    <TableHead className="text-right text-slate-300">R:R</TableHead>
                    <TableHead className="text-slate-300">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.row} className={`border-white/5 hover:bg-white/5 ${r.status === 'error' ? 'bg-rose-500/5' : ''}`}>
                      <TableCell className="text-slate-400">{r.row}</TableCell>
                      <TableCell className="whitespace-nowrap text-slate-300">{r.data.date}</TableCell>
                      <TableCell className="text-slate-300">{r.data.manager || '—'}</TableCell>
                      <TableCell className="text-slate-300">{r.data.decisionMaking}</TableCell>
                      <TableCell className="font-bold text-white">{r.data.symbol}</TableCell>
                      <TableCell className="max-w-[140px] truncate text-slate-300" title={r.data.sector}>{r.data.sector}</TableCell>
                      <TableCell className="text-slate-300">{r.data.side}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-200">{r.data.quantity}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-200">{rs(r.data.entryPrice)}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-200">{rs(tradeTotal(r.data))}</TableCell>
                      <TableCell className="text-right tabular-nums text-[#FDBA74]">
                        {r.data.riskReward ? `1 : ${r.data.riskReward}` : '—'}
                      </TableCell>
                      <TableCell>
                        <span className={`text-xs font-semibold ${r.status === 'ok' ? 'text-emerald-300' : 'text-rose-300'}`}>
                          {r.message}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => { reset(); onOpenChange(false) }} className="text-slate-300 hover:bg-white/10 hover:text-white">
            Close
          </Button>
          {rows.length > 0 ? (
            <>
              <Button variant="outline" onClick={reset} className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white">
                Pick Another File
              </Button>
              <Button onClick={runImport} disabled={okCount === 0} className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
                Import {okCount} Trade{okCount === 1 ? '' : 's'}
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
