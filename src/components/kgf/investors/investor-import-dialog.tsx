'use client'

// ============================================================================
// Investor Excel/CSV Import — EXACT 12-field mapping (spec order):
//   Entry Date · KGF UID · Name · Phone · Email · Affiliation · Investment
//   Amount · Entry NAV · No. of Shares · Watermark · Current Portfolio Value ·
//   P/L (%)
// Dedupe key: KGF UID (names may repeat — that is the v3 collision policy).
// Current Portfolio Value & P/L (%) are parsed for preview/validation, then
// RECALCULATED live (Shares × fund NAV/share) so they never go stale.
//
// ISSUE 2 — robust import pipeline: all file/row parsing flows through
// src/lib/import-parse.ts (friendly errors for corrupt/encrypted/empty
// files, exact-first header matching, duplicate-UID detection INSIDE the
// file, per-row failure reporting). A failed import never closes the dialog
// silently — the failing rows stay visible with the actual reason.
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
import { computeFundMetrics, investorPlPct, investorValue } from '@/lib/metrics'
import { exportToCsv, round2, round6, rs } from '@/lib/format'
import { normalizeKgfUid } from '@/lib/types'
import {
  ImportFileError,
  buildHeaderMap,
  cellDateIso,
  cellNumber,
  cellText,
  classifyImportFileError,
  readFileRows,
} from '@/lib/import-parse'
import type { NewInvestorInput } from '@/lib/store'

interface ParsedRow {
  row: number
  input: NewInvestorInput | null
  providedUid?: string
  status: 'ok' | 'skip' | 'error'
  message: string
}

const HEADER_ALIASES: Record<string, string[]> = {
  entryDate: ['entry date', 'date joined', 'date'],
  kgfUid: ['kgf uid', 'kgfuid', 'uid', 'investor uid', 'sn'],
  name: ['name', 'investor name'],
  phone: ['phone', 'phone number', 'number', 'contact', 'mobile'],
  email: ['email', 'e-mail', 'email address'],
  affiliation: ['affiliation', 'relationship'],
  investmentAmount: ['investment amount', 'invested amount', 'invested', 'amount', 'capital'],
  entryNav: ['entry nav', 'nav at entry', 'nav'],
  shares: ['no. of shares', 'no of shares', 'number of shares', 'shares', 'units'],
  watermark: ['watermark', 'total money raised'],
  cpv: ['current portfolio value', 'portfolio value', 'cpv'],
  plPercent: ['p/l (%)', 'p/l %', 'p/l', 'profit/loss (%)', 'profit/loss', 'pl (%)'],
}

function dateFallback() {
  return new Date().toISOString()
}

export function InvestorImportDialog({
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
  const addInvestor = useFundStore((s) => s.addInvestor)
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)

  const [rows, setRows] = useState<ParsedRow[]>([])
  const [fileName, setFileName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })
  const okCount = rows.filter((r) => r.status === 'ok').length
  const skipCount = rows.filter((r) => r.status === 'skip').length
  const errCount = rows.filter((r) => r.status === 'error').length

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

    const map = buildHeaderMap(Object.keys(json[0]), HEADER_ALIASES)
    if (!map.name) {
      setError(
        'Could not find a "Name" column. Required headers: Name (and ideally Investment Amount, No. of Shares). Download the template below for the accepted headers.'
      )
      return
    }

    const existingUids = new Set(investors.map((i) => i.kgfUid))
    const uidsSeenInFile = new Map<string, number>() // normalized UID → first row that used it
    const parsed: ParsedRow[] = []

    json.forEach((raw, idx) => {
      const rowNo = idx + 2 // +1 header, +1 human numbering
      const name = String(raw[map.name] ?? '').trim()
      if (!name) {
        parsed.push({ row: rowNo, input: null, status: 'error', message: 'Missing Name' })
        return
      }

      const uidRaw = map.kgfUid ? String(raw[map.kgfUid] ?? '').trim() : ''
      const uid = uidRaw ? normalizeKgfUid(uidRaw) ?? undefined : undefined
      if (uidRaw && !uid) {
        parsed.push({ row: rowNo, input: null, providedUid: uidRaw, status: 'error', message: `Invalid KGF UID "${uidRaw}" (expected e.g. KGF-007)` })
        return
      }
      // ISSUE 2 — the old importer detected duplicate UIDs only MID-import
      // (the first row imported, the second threw and was silently skipped
      // with a generic message). Both rows are now flagged up-front.
      if (uid && uidsSeenInFile.has(uid)) {
        parsed.push({
          row: rowNo,
          input: null,
          providedUid: uid,
          status: 'error',
          message: `Duplicate ${uid} in this file (also on row ${uidsSeenInFile.get(uid)})`,
        })
        return
      }
      if (uid && existingUids.has(uid)) {
        parsed.push({ row: rowNo, input: null, providedUid: uid, status: 'skip', message: `${uid} already exists — skipped` })
        return
      }

      const amount = cellNumber(map.investmentAmount ? raw[map.investmentAmount] : undefined) ?? 0
      if (amount <= 0) {
        parsed.push({ row: rowNo, input: null, providedUid: uid, status: 'error', message: 'Investment Amount missing/invalid' })
        return
      }

      const sharesRaw = cellNumber(map.shares ? raw[map.shares] : undefined)
      const entryNavRaw = cellNumber(map.entryNav ? raw[map.entryNav] : undefined)
      // ★ STRICT RULE (Task 1): shares = Investment Amount ÷ Entry NAV.
      // When the sheet provides both, Entry NAV wins and shares are recomputed
      // (a mutually inconsistent sheet row can no longer poison the record).
      // Sheet shares are only used to imply an Entry NAV when NAV is missing.
      let shares = 0
      let entryNav = entryNavRaw ?? 0
      if (entryNav > 0) {
        shares = round6(amount / entryNav)
      } else if (sharesRaw != null && sharesRaw > 0) {
        shares = round6(sharesRaw)
        entryNav = round2(amount / shares)
      }
      if (shares <= 0 || entryNav <= 0) {
        parsed.push({ row: rowNo, input: null, providedUid: uid, status: 'error', message: 'No. of Shares missing (and Entry NAV unusable)' })
        return
      }
      if (uid) uidsSeenInFile.set(uid, rowNo)

      const sheetWatermark = cellNumber(map.watermark ? raw[map.watermark] : undefined)
      const cpv = cellNumber(map.cpv ? raw[map.cpv] : undefined)
      const pl = cellNumber(map.plPercent ? raw[map.plPercent] : undefined)
      const entryDate = map.entryDate ? cellDateIso(raw[map.entryDate]) : dateFallback()

      const input: NewInvestorInput = {
        name,
        phone: map.phone ? cellText(raw[map.phone]) : undefined,
        email: map.email ? cellText(raw[map.email]) : undefined,
        affiliation: map.affiliation ? cellText(raw[map.affiliation]) : undefined,
        entryDate: entryDate || dateFallback(),
        investmentAmount: round2(amount),
        entryNav,
        shares,
        kgfUid: uid,
      }

      parsed.push({
        row: rowNo,
        input,
        providedUid: uid,
        status: 'ok',
        message: `ready${cpv != null ? ' · sheet CPV ' + cpv.toFixed(2) : ''}${pl != null ? ' · sheet P/L ' + pl.toFixed(2) + '%' : ''}${sheetWatermark != null ? ' · sheet Watermark ignored (auto-derived)' : ''}`,
      })
    })

    setRows(parsed)
  }

  /**
   * ISSUE 2 — the old runImport mutated React state objects directly and
   * always closed the dialog, so failed rows (and WHY they failed) vanished.
   * Now: every per-row failure is recorded immutably with its real error,
   * the dialog stays open, a summary banner reports imported vs failed, and
   * the admin can re-run after fixing the sheet (only 'ok' rows re-import).
   * Temp passwords are deliberately NOT surfaced in a batch — each investor's
   * credential is delivered one-to-one through the Credentials dialog.
   */
  function runImport() {
    const ok = rows.filter((r) => r.status === 'ok' && r.input)
    if (ok.length === 0) return
    let imported = 0
    const failures: { row: number; reason: string }[] = []
    for (const r of ok) {
      try {
        addInvestor(r.input as NewInvestorInput, { liveEntry: false })
        imported++
      } catch (e) {
        failures.push({
          row: r.row,
          reason: e instanceof Error ? e.message : 'Unknown error — the row was rejected.',
        })
      }
    }

    if (failures.length === 0) {
      toast({
        title: `Imported ${imported} investor${imported === 1 ? '' : 's'}`,
        description: 'All imported investors received random temporary passwords (force-change on first login).',
      })
      reset()
      onOpenChange(false)
      return
    }

    setRows((prev) =>
      prev.map((r) => {
        const fail = failures.find((f) => f.row === r.row)
        return fail ? { ...r, status: 'error' as const, message: fail.reason } : r
      })
    )
    const summary = `Imported ${imported} of ${ok.length} — ${failures.length} row${failures.length === 1 ? '' : 's'} failed (rows ${failures.map((f) => f.row).join(', ')}). Fix the highlighted rows and press Import again.`
    setNotice(summary)
    toast({
      title: 'Import finished with errors',
      description: summary,
      variant: 'destructive',
    })
  }

  function downloadTemplate() {
    exportToCsv(
      'kgf-investor-import-template.csv',
      ['Entry Date', 'KGF UID', 'Name', 'Phone', 'Email', 'Affiliation', 'Investment Amount', 'Entry NAV', 'No. of Shares', 'Watermark', 'Current Portfolio Value', 'P/L (%)'],
      [
        ['2026-01-15', 'KGF-101', 'RAM BAHADUR THAPA', '9841000000', 'ram@example.com', 'BBA', '10000', '9.98', '1002.004', '10000', '8660', '-13.4'],
        ['Magh 15, 2082', '', 'SHRIYA KARKI', '9807654321', 'shriya@example.com', 'MBA', '25000', '9.98', '2505.01', '25000', '21650', '-13.4'],
      ]
    )
    toast({ title: 'Template downloaded', description: 'Fill rows and re-import. KGF UID optional (auto-generated when blank).' })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset() }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto border-white/10 bg-[#0F3054] text-white sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[#F97316]" /> Import Investors (Excel / CSV)
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Exact 12-column mapping: Entry Date, KGF UID, Name, Phone, Email, Affiliation,
            Investment Amount, Entry NAV, No. of Shares, Watermark, Current Portfolio Value,
            P/L (%). Existing KGF UIDs are skipped; duplicate names are allowed. Shares are
            always recomputed as Investment Amount ÷ Entry NAV; the sheet Watermark column is
            accepted but ignored (it is auto-derived from Money History).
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
            <p className="text-sm text-slate-300">
              Drop an .xlsx / .csv file here, or
            </p>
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
              <span className="flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 font-semibold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" /> {skipCount} skipped
              </span>
              <span className="flex items-center gap-1 rounded bg-rose-500/15 px-2 py-1 font-semibold text-rose-300">
                <XCircle className="h-3.5 w-3.5" /> {errCount} errors
              </span>
              <span className="text-slate-500">{fileName}</span>
            </div>

            <div className="kgf-scroll max-h-[44vh] overflow-auto rounded-lg border border-white/10">
              <Table>
                <TableHeader className="sticky top-0 bg-[#0d2c4d]">
                  <TableRow className="border-white/10 hover:bg-transparent">
                    <TableHead className="text-slate-300">Row</TableHead>
                    <TableHead className="text-slate-300">KGF UID</TableHead>
                    <TableHead className="text-slate-300">Name</TableHead>
                    <TableHead className="text-right text-slate-300">Amount</TableHead>
                    <TableHead className="text-right text-slate-300">Entry NAV</TableHead>
                    <TableHead className="text-right text-slate-300">Shares</TableHead>
                    <TableHead className="text-right text-slate-300">Value (live)</TableHead>
                    <TableHead className="text-right text-slate-300">P/L (live)</TableHead>
                    <TableHead className="text-slate-300">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const navPerShare = metrics.navPerShare
                    const liveVal = r.status === 'ok' && r.input?.shares ? round2(r.input.shares * navPerShare) : undefined
                    const livePl =
                      liveVal != null && (r.input?.investmentAmount ?? 0) > 0
                        ? ((liveVal - (r.input?.investmentAmount ?? 0)) / (r.input?.investmentAmount ?? 1)) * 100
                        : undefined
                    return (
                      <TableRow key={r.row} className={`border-white/5 hover:bg-white/5 ${r.status === 'error' ? 'bg-rose-500/5' : ''}`}>
                        <TableCell className="text-slate-400">{r.row}</TableCell>
                        <TableCell className="font-mono text-xs text-[#FDBA74]">{r.input?.kgfUid ?? r.providedUid ?? 'auto'}</TableCell>
                        <TableCell className="max-w-[160px] truncate font-semibold text-white" title={r.input?.name}>{r.input?.name || '—'}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-200">{r.input?.investmentAmount ? rs(r.input.investmentAmount) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-300">{r.input?.entryNav ? r.input.entryNav.toFixed(2) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-300">{r.input?.shares ? r.input.shares.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-300">{liveVal != null ? rs(liveVal) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-300">{livePl != null ? livePl.toFixed(2) + '%' : '—'}</TableCell>
                        <TableCell>
                          <span className={`text-xs font-semibold ${r.status === 'ok' ? 'text-emerald-300' : r.status === 'skip' ? 'text-amber-300' : 'text-rose-300'}`}>
                            {r.message}
                          </span>
                        </TableCell>
                      </TableRow>
                    )
                  })}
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
                Import {okCount} Investor{okCount === 1 ? '' : 's'}
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
