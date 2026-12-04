'use client'

// ============================================================================
// ADMIN MODULE: Accounts (Ledger)
// ★ SPEC UPDATE — THREE DISTINCT SUB-SECTIONS + ONE UNIFIED TABLE:
//   1. Transactions      — ONE unified transaction table (BANK + BROKER),
//                          NEWEST FIRST, sortable (date / amount / type) and
//                          filterable (account / cash flow / type / dates),
//                          with Edit + Delete row actions.
//   2. Bank Account      — bank QR configuration, quick cash buttons, summary
//   3. Broker Account    — quick cash buttons, summary
//   4. Management Fee    — daily accrual + "Deduct Accrued Fee" + MANUAL fee
//                          recording (deduct / credit, never touches Bank) +
//                          Fee Earnings ledger
// Balances feed the Fund NAV on the Dashboard (Net Asset formula includes
// Bank + Broker; deposits/withdrawals auto-write the bank rows).
// ============================================================================

import { useMemo, useState, useEffect } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CalendarClock,
  Coins,
  Info,
  Landmark,
  ListChecks,
  Pencil,
  Plus,
  QrCode,
  Save,
  Trash2,
} from 'lucide-react'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import { computeFundMetrics, ledgerBalance } from '@/lib/metrics'
import { dateInputValue, kgfDate, round2, rs } from '@/lib/format'
import type { LedgerAccount, LedgerCategory, LedgerDirection, LedgerEntry } from '@/lib/types'
import { CATEGORY_DEFAULT_DIRECTION, LEDGER_CATEGORIES } from '@/lib/types'
import { KpiCard, SectionCard, StatChip, useHydrated } from '@/components/kgf/shared'
import { FeeDeductDialog, FeeEventList } from '@/components/kgf/dashboard/fee-deduct-dialog'
import { ManualFeeDialog } from '@/components/kgf/fees/manual-fee-dialog'
import { FeeEarningsModule } from '@/components/kgf/fees/fee-earnings-module'
import { accruedManagementFee } from '@/lib/fees'

interface FormState {
  date: string
  account: LedgerAccount
  direction: Exclude<LedgerDirection, 'OPENING'>
  /** Strict transaction type — one of the fixed 16 categories ('' = none picked yet). */
  category: string
  notes: string
  amount: string
}

/** Sort key of the unified Transactions table. */
type TxnSortKey = 'date' | 'amount' | 'type'

type AccountTab = 'TX' | 'BANK' | 'BROKER' | 'FEE'

export function LedgerModule() {
  useHydrated()
  const ledger = useFundStore((s) => s.ledger)
  const txns = useFundStore((s) => s.txns)
  const feeEvents = useFundStore((s) => s.feeEvents)
  const trades = useFundStore((s) => s.trades)
  const addLedgerEntry = useFundStore((s) => s.addLedgerEntry)
  const updateLedgerEntry = useFundStore((s) => s.updateLedgerEntry)
  const deleteLedgerEntry = useFundStore((s) => s.deleteLedgerEntry)
  const { toast } = useToast()

  const bank = ledgerBalance(ledger, 'BANK')
  const broker = ledgerBalance(ledger, 'BROKER')

  const [formOpen, setFormOpen] = useState(false)
  const /** when set, the dialog EDITS this row instead of creating one */
    [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>({
    date: dateInputValue(),
    account: 'BANK',
    direction: 'IN',
    category: '',
    notes: '',
    amount: '',
  })
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<AccountTab>('TX')

  // Render-time dialog reset when the dialog opens.
  const [wasOpen, setWasOpen] = useState(false)
  if (formOpen && !wasOpen) {
    setWasOpen(true)
    setError(null)
  } else if (!formOpen && wasOpen) {
    setWasOpen(false)
    setEditingId(null)
  }

  // ---------------------------------------------------------------------------
  // ★ SPEC UPDATE — AUTO-LINKED LEDGER ROWS (journal Edit guard). Rows created
  // automatically by a deposit / withdrawal / fee deduction / dividend trade
  // reconcile against their source event; editing them by hand would break
  // that reconciliation. The Edit action is therefore offered ONLY on manual
  // rows (Delete stays available as before).
  // ---------------------------------------------------------------------------
  const autoLinkedIds = useMemo(() => {
    const ids = new Set<string>()
    txns.forEach((t) => (t.bankLedgerIds ?? []).forEach((id) => ids.add(id)))
    feeEvents.forEach((f) => {
      if (f.ledgerEntryId) ids.add(f.ledgerEntryId)
    })
    trades.forEach((t) => {
      if (t.ledgerEntryId) ids.add(t.ledgerEntryId)
    })
    return ids
  }, [txns, feeEvents, trades])

  // ---------------------------------------------------------------------------
  // ★ SPEC UPDATE — ONE UNIFIED TRANSACTION TABLE (requirement 9):
  // newest first by default, sortable by date / amount / type, filterable by
  // account, cash flow direction, transaction type and date range.
  // ---------------------------------------------------------------------------
  const [fAccount, setFAccount] = useState<string>('ALL')
  const [fFlow, setFFlow] = useState<string>('ALL') // ALL | INFLOW | OUTFLOW
  const [fCategory, setFCategory] = useState<string>('ALL')
  const [fFrom, setFFrom] = useState('')
  const [fTo, setFTo] = useState('')
  const [sortKey, setSortKey] = useState<TxnSortKey>('date')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  const filtersActive =
    fAccount !== 'ALL' || fFlow !== 'ALL' || fCategory !== 'ALL' || fFrom !== '' || fTo !== ''

  function clearFilters() {
    setFAccount('ALL')
    setFFlow('ALL')
    setFCategory('ALL')
    setFFrom('')
    setFTo('')
  }

  const filteredEntries = useMemo(() => {
    const rawOrder = new Map<string, number>()
    ledger.forEach((e, i) => rawOrder.set(e.id, i))
    const fromCmp = fFrom || null
    const toCmp = fTo || null
    const rows = ledger.filter((e) => {
      if (fAccount !== 'ALL' && e.account !== fAccount) return false
      if (fFlow === 'INFLOW' && !(e.direction === 'OPENING' || e.direction === 'IN')) return false
      if (fFlow === 'OUTFLOW' && e.direction !== 'OUT') return false
      if (fCategory !== 'ALL' && (e.category ?? e.label) !== fCategory) return false
      const d = String(e.date)
      if (fromCmp && d < fromCmp) return false
      if (toCmp && d > toCmp) return false
      return true
    })
    const dirFactor = sortDir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      let cmp = 0
      if (sortKey === 'date') {
        cmp = String(a.date).localeCompare(String(b.date))
        if (cmp === 0) cmp = (rawOrder.get(a.id) ?? 0) - (rawOrder.get(b.id) ?? 0)
      } else if (sortKey === 'amount') {
        cmp = a.amount - b.amount
      } else {
        cmp = String(a.category ?? a.label).localeCompare(String(b.category ?? b.label))
      }
      return cmp * dirFactor
    })
  }, [ledger, fAccount, fFlow, fCategory, fFrom, fTo, sortKey, sortDir])

  // ★ SPEC UPDATE — per-account ledgers BELOW the Bank / Broker tabs
  // (requirement 3): each account keeps its own passbook, sorted NEWEST FIRST
  // (reverse chronological; same-date rows keep the journal's insertion order
  // with the most recently recorded row on top).
  const perAccountNewestFirst = useMemo(() => {
    const rawOrder = new Map<string, number>()
    ledger.forEach((e, i) => rawOrder.set(e.id, i))
    return (account: LedgerAccount) =>
      ledger
        .filter((e) => e.account === account)
        .sort(
          (a, b) =>
            String(b.date).localeCompare(String(a.date)) ||
            (rawOrder.get(a.id) ?? 0) - (rawOrder.get(b.id) ?? 0)
        )
  }, [ledger])
  const bankEntries = perAccountNewestFirst('BANK')
  const brokerEntries = perAccountNewestFirst('BROKER')

  function toggleSort(key: TxnSortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      // Dates default newest-first; amounts default largest-first; types A→Z.
      setSortDir(key === 'type' ? 'asc' : 'desc')
    }
  }

  function openQuick(account: LedgerAccount, direction: 'IN' | 'OUT') {
    setEditingId(null)
    setForm({
      date: dateInputValue(),
      account,
      direction,
      category: '',
      notes: '',
      amount: '',
    })
    setFormOpen(true)
  }

  /** FEATURE — Edit an existing (manual) journal row; balances recalculate live. */
  function startEdit(e: LedgerEntry) {
    if (autoLinkedIds.has(e.id) || e.direction === 'OPENING') return
    setEditingId(e.id)
    setForm({
      date: dateInputValue(e.date),
      account: e.account,
      direction: e.direction === 'OUT' ? 'OUT' : 'IN',
      category: e.category ?? '',
      notes: e.notes ?? '',
      amount: String(e.amount),
    })
    setFormOpen(true)
  }

  /**
   * FEATURE (strict transaction dropdown): picking a type pre-picks the
   * sensible money direction (overridable afterwards) — Investor Deposit
   * opens Cash Inflow, Securities Purchases opens Cash Outflow, and so on.
   */
  function pickCategory(value: string) {
    const cat = value as LedgerCategory
    setForm((f) => ({
      ...f,
      category: value,
      direction: CATEGORY_DEFAULT_DIRECTION[cat] ?? f.direction,
    }))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const amount = Number(form.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Amount must be a positive number.')
      return
    }
    if (!form.category) {
      setError('Select a transaction type from the dropdown.')
      return
    }
    const category = form.category as LedgerCategory
    const payload = {
      date: form.date || dateInputValue(),
      account: form.account,
      direction: form.direction,
      // label mirrors the strict category so legacy tables and the System
      // Log summaries keep rendering unchanged.
      label: category,
      category,
      notes: form.notes.trim() || undefined,
      amount,
    }
    if (editingId) {
      updateLedgerEntry(editingId, payload)
      toast({
        title: 'Ledger entry updated',
        description: `${form.account} ${form.direction === 'IN' ? 'cash inflow' : 'cash outflow'} ${rs(amount)} — ${category}. Balances recalculated.`,
      })
    } else {
      addLedgerEntry(payload)
      toast({
        title: 'Ledger entry recorded',
        description: `${form.account} ${form.direction === 'IN' ? 'cash inflow' : 'cash outflow'} ${rs(amount)} — ${category}`,
      })
    }
    setFormOpen(false)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Bank (EBL)" value={rs(bank, 0)} sub="running balance" />
        <KpiCard label="Broker" value={rs(broker, 0)} sub="running balance" />
        <KpiCard label="Bank + Broker" value={rs(bank + broker, 0)} sub="remaining investable funds" />
        <KpiCard label="Entries" value={String(ledger.length)} sub="journal rows" />
      </div>

      {/* ★ SPEC UPDATE — four sub-sections: unified Transactions table first */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as AccountTab)}>
        <TabsList className="grid w-full grid-cols-4 border border-white/10 bg-[#0F3054]/80">
          <TabsTrigger
            value="TX"
            className="text-slate-200 data-[state=active]:bg-[#F97316] data-[state=active]:text-white"
          >
            <ListChecks className="mr-1.5 h-4 w-4" /> Transactions
          </TabsTrigger>
          <TabsTrigger
            value="BANK"
            className="text-slate-200 data-[state=active]:bg-[#F97316] data-[state=active]:text-white"
          >
            <Landmark className="mr-1.5 h-4 w-4" /> Bank Account
          </TabsTrigger>
          <TabsTrigger
            value="BROKER"
            className="text-slate-200 data-[state=active]:bg-[#F97316] data-[state=active]:text-white"
          >
            <Building2 className="mr-1.5 h-4 w-4" /> Broker Account
          </TabsTrigger>
          <TabsTrigger
            value="FEE"
            className="text-slate-200 data-[state=active]:bg-[#F97316] data-[state=active]:text-white"
          >
            <Coins className="mr-1.5 h-4 w-4" /> Management Fee
          </TabsTrigger>
        </TabsList>

        {/* ----------------- TRANSACTIONS (one unified table) ---------------- */}
        <TabsContent value="TX" className="mt-4 flex flex-col gap-4">
          <UnifiedTransactionsCard
            entries={filteredEntries}
            filtersActive={filtersActive}
            clearFilters={clearFilters}
            fAccount={fAccount}
            setFAccount={setFAccount}
            fFlow={fFlow}
            setFFlow={setFFlow}
            fCategory={fCategory}
            setFCategory={setFCategory}
            fFrom={fFrom}
            setFFrom={setFFrom}
            fTo={fTo}
            setFTo={setFTo}
            sortKey={sortKey}
            sortDir={sortDir}
            toggleSort={toggleSort}
            autoLinkedIds={autoLinkedIds}
            onEdit={startEdit}
            onDelete={(e) => {
              deleteLedgerEntry(e.id)
              toast({ title: 'Ledger entry deleted' })
            }}
            onAdd={() => openQuick('BANK', 'IN')}
          />
        </TabsContent>

        {/* -------------------------- BANK ACCOUNT -------------------------- */}
        <TabsContent value="BANK" className="mt-4 flex flex-col gap-4">
          <BankQrConfigCard />
          <div className="grid gap-4 lg:grid-cols-2">
            <AccountQuickCard
              icon={<Landmark className="h-5 w-5" />}
              title="Bank (EBL)"
              balance={rs(bank)}
              onIn={() => openQuick('BANK', 'IN')}
              onOut={() => openQuick('BANK', 'OUT')}
            />
            <div className="kgf-panel flex flex-col justify-center gap-2 p-4 sm:p-5">
              <p className="text-xs leading-relaxed text-slate-400">
                Every investor deposit / withdrawal recorded anywhere in the app (Investor Data tab,
                request approvals) automatically writes its rows in this ledger — Cash Inflow with
                the investor&apos;s name in Notes, Cash Outflow for the net payout plus the NPR 10
                transaction fee, and the Exit Load CREDITED (+) back as income. The full
                cross-account journal lives in the Transactions tab.
              </p>
            </div>
          </div>
          <AccountLedgerCard
            title="Bank Account Ledger (newest first)"
            entries={bankEntries}
            autoLinkedIds={autoLinkedIds}
            onEdit={startEdit}
            onDelete={(e) => {
              deleteLedgerEntry(e.id)
              toast({ title: 'Ledger entry deleted' })
            }}
            onAdd={() => openQuick('BANK', 'IN')}
          />
        </TabsContent>

        {/* ------------------------- BROKER ACCOUNT ------------------------- */}
        <TabsContent value="BROKER" className="mt-4 flex flex-col gap-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <AccountQuickCard
              icon={<Building2 className="h-5 w-5" />}
              title="Broker"
              balance={rs(broker)}
              onIn={() => openQuick('BROKER', 'IN')}
              onOut={() => openQuick('BROKER', 'OUT')}
            />
            <div className="kgf-panel flex flex-col justify-center gap-2 p-4 sm:p-5">
              <p className="text-xs leading-relaxed text-slate-400">
                The broker settlement account (EBL Securities) holds the cash used for purchases
                (&ldquo;Securities Purchases&rdquo;) and receives sale proceeds
                (&ldquo;Securities Sales&rdquo;). Its balance feeds the Fund NAV and the Remaining
                Investable Funds KPI on the Dashboard. Its own ledger is below — the full
                cross-account journal lives in the Transactions tab.
              </p>
            </div>
          </div>
          <AccountLedgerCard
            title="Broker Account Ledger (newest first)"
            entries={brokerEntries}
            autoLinkedIds={autoLinkedIds}
            onEdit={startEdit}
            onDelete={(e) => {
              deleteLedgerEntry(e.id)
              toast({ title: 'Ledger entry deleted' })
            }}
            onAdd={() => openQuick('BROKER', 'IN')}
          />
        </TabsContent>

        {/* ------------------------- MANAGEMENT FEE ------------------------- */}
        <TabsContent value="FEE" className="mt-4 flex flex-col gap-4">
          <ManagementFeePanel />
        </TabsContent>
      </Tabs>

      <LedgerFormDialog
        formOpen={formOpen}
        setFormOpen={setFormOpen}
        form={form}
        setForm={setForm}
        error={error}
        editing={editingId !== null}
        pickCategory={pickCategory}
        submit={submit}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// BANK QR CONFIG — the QR payload + account details shown to investors when
// they initiate a deposit (SPEC UPDATE requirement 4).
// ---------------------------------------------------------------------------

function BankQrConfigCard() {
  useHydrated()
  const settings = useFundStore((s) => s.settings)
  const setBankQrConfig = useFundStore((s) => s.setBankQrConfig)
  const { toast } = useToast()

  const [payload, setPayload] = useState(settings.bankQrPayload)
  const [accName, setAccName] = useState(settings.bankAccountName)
  const [accNumber, setAccNumber] = useState(settings.bankAccountNumber)
  const [bankName, setBankName] = useState(settings.bankName)
  const [synced, setSynced] = useState({
    payload: settings.bankQrPayload,
    accName: settings.bankAccountName,
    accNumber: settings.bankAccountNumber,
    bankName: settings.bankName,
  })
  if (synced.payload !== settings.bankQrPayload) {
    setSynced((s) => ({ ...s, payload: settings.bankQrPayload }))
    setPayload(settings.bankQrPayload)
  }
  if (synced.accName !== settings.bankAccountName) {
    setSynced((s) => ({ ...s, accName: settings.bankAccountName }))
    setAccName(settings.bankAccountName)
  }
  if (synced.accNumber !== settings.bankAccountNumber) {
    setSynced((s) => ({ ...s, accNumber: settings.bankAccountNumber }))
    setAccNumber(settings.bankAccountNumber)
  }
  if (synced.bankName !== settings.bankName) {
    setSynced((s) => ({ ...s, bankName: settings.bankName }))
    setBankName(settings.bankName)
  }

  function save() {
    setBankQrConfig({
      bankQrPayload: payload,
      bankAccountName: accName,
      bankAccountNumber: accNumber,
      bankName: bankName,
    })
    toast({
      title: 'Bank QR configuration saved',
      description: 'Investors will now see this QR code and account details when they add money.',
    })
  }

  return (
    <SectionCard
      title="Bank Account QR & Details — shown to investors on deposits"
      actions={
        <Button size="sm" onClick={save} className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
          <Save className="mr-1.5 h-3.5 w-3.5" /> Save
        </Button>
      }
    >
      <div className="grid gap-4 md:grid-cols-[auto_1fr]">
        <QrPreview payload={payload} size={140} label="KGF Bank Account QR" />
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label className="text-slate-300">QR payload (any bank / wallet string)</Label>
            <Input
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              placeholder="Paste the bank/eSewa QR string, or build one: BANK|ACCOUNT|NAME"
              className="border-white/15 bg-white/5 font-mono text-xs text-white"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Account name</Label>
            <Input value={accName} onChange={(e) => setAccName(e.target.value)} className="border-white/15 bg-white/5 text-white" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Account number</Label>
            <Input value={accNumber} onChange={(e) => setAccNumber(e.target.value)} className="border-white/15 bg-white/5 text-white" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Bank</Label>
            <Input value={bankName} onChange={(e) => setBankName(e.target.value)} className="border-white/15 bg-white/5 text-white" />
          </div>
        </div>
      </div>
    </SectionCard>
  )
}

/** Shared QR renderer — encodes the configured payload with the qrcode package. */
export function QrPreview({ payload, size = 140, label }: { payload: string; size?: number; label?: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const trimmed = payload.trim()

  // Encode asynchronously — useEffect owns the side effect (render stays pure).
  useEffect(() => {
    let cancelled = false
    setDataUrl(null)
    setFailed(false)
    if (!trimmed) return
    import('qrcode')
      .then((QR) => QR.toDataURL(trimmed, { width: Math.max(256, size * 2), margin: 1, errorCorrectionLevel: 'M' }))
      .then((url) => {
        if (!cancelled) setDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [trimmed, size])

  if (!trimmed) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-lg border border-dashed border-white/20 bg-white/5 text-center"
        style={{ width: size, height: size }}
      >
        <QrCode className="h-8 w-8 text-slate-500" />
        <p className="mt-1 px-2 text-[10px] text-slate-500">No QR payload configured</p>
      </div>
    )
  }

  if (failed) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-center" style={{ width: size, height: size }}>
        <QrCode className="h-6 w-6 text-rose-300" />
        <p className="mt-1 px-2 text-[10px] text-rose-300">QR encoding failed</p>
      </div>
    )
  }

  if (dataUrl === null) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-white/10 bg-white/5" style={{ width: size, height: size }}>
        <span className="text-[10px] text-slate-400">encoding…</span>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center gap-1">
      { }
      <img src={dataUrl} alt={label ?? 'KGF QR code'} width={size} height={size} className="rounded-lg border border-white/20 bg-white p-1" />
      {label ? <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// MANAGEMENT FEE PANEL — the third Accounts sub-section (requirement 2):
// daily accrual + deduct modal + manual fee recording + fee history.
// ---------------------------------------------------------------------------

function ManagementFeePanel() {
  useHydrated()
  const investors = useFundStore((s) => s.investors)
  const txns = useFundStore((s) => s.txns)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)
  const setManagementFeePct = useFundStore((s) => s.setManagementFeePct)
  const setFeeTrackingStart = useFundStore((s) => s.setFeeTrackingStart)
  const { toast } = useToast()

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })

  const [feePctInput, setFeePctInput] = useState(String(settings.managementFeePct))
  const [feeStartInput, setFeeStartInput] = useState(settings.feeTrackingStart)
  const [feeDialogOpen, setFeeDialogOpen] = useState(false)
  const [manualDialogOpen, setManualDialogOpen] = useState(false)

  const [synced, setSynced] = useState({
    feePct: settings.managementFeePct,
    feeStart: settings.feeTrackingStart,
  })
  if (synced.feePct !== settings.managementFeePct) {
    setSynced((s) => ({ ...s, feePct: settings.managementFeePct }))
    setFeePctInput(String(settings.managementFeePct))
  }
  if (synced.feeStart !== settings.feeTrackingStart) {
    setSynced((s) => ({ ...s, feeStart: settings.feeTrackingStart }))
    setFeeStartInput(settings.feeTrackingStart)
  }

  const accrual = accruedManagementFee(
    metrics.fundNav,
    settings.managementFeePct,
    settings.feeAccruedThrough ?? settings.feeTrackingStart,
    dateInputValue()
  )

  function saveFeeRate() {
    const v = Number(feePctInput)
    if (!Number.isFinite(v) || v < 0 || v > 100) {
      toast({ title: 'Invalid rate', description: 'The fee rate must be between 0 and 100 (% per annum).', variant: 'destructive' })
      return
    }
    setManagementFeePct(v)
    toast({ title: 'Management fee rate updated', description: `The daily accrual now uses ${v}% p.a. on the Fund NAV.` })
  }

  function saveFeeStart() {
    if (!/\d{4}-\d{2}-\d{2}/.test(feeStartInput)) {
      toast({ title: 'Invalid date', description: 'Use a valid date (yyyy-mm-dd) for the tracking start.', variant: 'destructive' })
      return
    }
    setFeeTrackingStart(feeStartInput)
    toast({ title: 'Fee tracking start updated', description: `The accrual runs from ${feeStartInput}.` })
  }

  return (
    <>
      <SectionCard
        title="Management Fee — Daily Accrual & Deduction"
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => setManualDialogOpen(true)}
              className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
            >
              <Coins className="mr-1.5 h-3.5 w-3.5" /> Record Manual Fee
            </Button>
            <Button
              size="sm"
              onClick={() => setFeeDialogOpen(true)}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
            >
              <CalendarClock className="mr-1.5 h-3.5 w-3.5" /> Deduct Accrued Fee
            </Button>
          </div>
        }
      >
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <StatChip label="Daily fee now" value={rs(accrual.dailyFee)} />
            <StatChip
              label={`Accrued since ${settings.feeAccruedThrough ?? settings.feeTrackingStart}`}
              value={`${rs(accrual.amount)} (${accrual.days}d)`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="fee-pct-input" className="text-slate-300">
                Fee rate (% p.a.)
              </Label>
              <div className="flex gap-1.5">
                <Input
                  id="fee-pct-input"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={feePctInput}
                  onChange={(e) => setFeePctInput(e.target.value)}
                  className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
                />
                <Button size="sm" variant="secondary" onClick={saveFeeRate} className="h-9 shrink-0">
                  <Save className="mr-1 h-3.5 w-3.5" /> Set
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fee-start-input" className="text-slate-300">
                Tracking start
              </Label>
              <div className="flex gap-1.5">
                <Input
                  id="fee-start-input"
                  type="date"
                  value={feeStartInput}
                  onChange={(e) => setFeeStartInput(e.target.value)}
                  className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
                />
                <Button size="sm" variant="secondary" onClick={saveFeeStart} className="h-9 shrink-0">
                  <Save className="mr-1 h-3.5 w-3.5" /> Set
                </Button>
              </div>
            </div>
          </div>

          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            The fee accrues every day as (Fund NAV × rate ÷ 100) ÷ 365 but is NEVER charged
            automatically — press &ldquo;Deduct Accrued Fee&rdquo; and confirm the modal to move the
            money. Use &ldquo;Record Manual Fee&rdquo; to book a manual DEDUCTION (extra fee charged)
            or manual CREDIT (refund / correction) — manual entries are fee-ledger records only and
            never touch the Bank account. ONLY the automated daily-accrual deduction debits the
            Bank (EBL) as a &ldquo;Management fee&rdquo; ledger entry. The accrual itself is never
            subtracted from the NAV formula (it is tracked here, separately).
          </p>

          <div className="border-t border-white/10 pt-2">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Fee history (latest first · delete to reverse)
            </p>
            <FeeEventList />
          </div>
        </div>
      </SectionCard>

      {/* Fee Earnings cash-book (moved into this tab — spec requirement 2) */}
      <FeeEarningsModule />

      <FeeDeductDialog open={feeDialogOpen} onOpenChange={setFeeDialogOpen} />
      <ManualFeeDialog open={manualDialogOpen} onOpenChange={setManualDialogOpen} />
    </>
  )
}

/** Info icon helper (component above) — Info is imported at the top. */

// ---------------------------------------------------------------------------
// ★ SPEC UPDATE — ONE UNIFIED TRANSACTIONS TABLE (requirement 9): replaces the
// two per-account journals + the chronological statement. Every BANK + BROKER
// journal row in ONE table, NEWEST FIRST by default, sortable (date / amount /
// type) and filterable (account, cash flow, transaction type, date range),
// with Edit + Delete actions per row (requirement 8).
// ---------------------------------------------------------------------------

interface UnifiedTxnProps {
  entries: LedgerEntry[]
  filtersActive: boolean
  clearFilters: () => void
  fAccount: string
  setFAccount: (v: string) => void
  fFlow: string
  setFFlow: (v: string) => void
  fCategory: string
  setFCategory: (v: string) => void
  fFrom: string
  setFFrom: (v: string) => void
  fTo: string
  setFTo: (v: string) => void
  sortKey: TxnSortKey
  sortDir: 'asc' | 'desc'
  toggleSort: (key: TxnSortKey) => void
  autoLinkedIds: Set<string>
  onEdit: (e: LedgerEntry) => void
  onDelete: (e: LedgerEntry) => void
  onAdd: () => void
}

function SortHeader({
  label,
  active,
  dir,
  onClick,
  align = 'left',
}: {
  label: string
  active: boolean
  dir: 'asc' | 'desc'
  onClick: () => void
  align?: 'left' | 'right'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1 font-medium uppercase tracking-wide transition-colors hover:text-white ${
        active ? 'text-[#FDBA74]' : 'text-slate-300'
      } ${align === 'right' ? 'ml-auto flex-row-reverse' : ''}`}
      title={`Sort by ${label.toLowerCase()} (${dir === 'asc' ? 'oldest/smallest first' : 'newest/largest first'})`}
    >
      <span>{label}</span>
      <span className="text-[9px] leading-none">{active ? (dir === 'asc' ? '▲' : '▼') : '↕'}</span>
    </button>
  )
}

function UnifiedTransactionsCard(p: UnifiedTxnProps) {
  return (
    <SectionCard
      title="Transactions — Unified Journal (newest first)"
      actions={
        <>
          <Button size="sm" onClick={p.onAdd} className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Entry
          </Button>
        </>
      }
    >
      {/* Filter bar — account · cash flow · type · date range */}
      <div className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-white/10 bg-white/5 p-2.5">
        <div className="space-y-1">
          <Label className="text-[10px] uppercase tracking-wider text-slate-400">Account</Label>
          <Select value={p.fAccount} onValueChange={p.setFAccount}>
            <SelectTrigger className="h-8 w-[130px] border-white/15 bg-white/5 text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-white/10 bg-[#0F3054] text-white">
              <SelectItem value="ALL">All accounts</SelectItem>
              <SelectItem value="BANK">Bank (EBL)</SelectItem>
              <SelectItem value="BROKER">Broker</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] uppercase tracking-wider text-slate-400">Cash flow</Label>
          <Select value={p.fFlow} onValueChange={p.setFFlow}>
            <SelectTrigger className="h-8 w-[150px] border-white/15 bg-white/5 text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-white/10 bg-[#0F3054] text-white">
              <SelectItem value="ALL">All flows</SelectItem>
              <SelectItem value="INFLOW">Cash Inflow</SelectItem>
              <SelectItem value="OUTFLOW">Cash Outflow</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] uppercase tracking-wider text-slate-400">Type</Label>
          <Select value={p.fCategory} onValueChange={p.setFCategory}>
            <SelectTrigger className="h-8 w-[180px] border-white/15 bg-white/5 text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72 border-white/10 bg-[#0F3054] text-white">
              <SelectItem value="ALL">All types</SelectItem>
              {LEDGER_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] uppercase tracking-wider text-slate-400">From</Label>
          <Input
            type="date"
            value={p.fFrom}
            onChange={(e) => p.setFFrom(e.target.value)}
            className="h-8 w-[140px] border-white/15 bg-white/5 text-white"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] uppercase tracking-wider text-slate-400">To</Label>
          <Input
            type="date"
            value={p.fTo}
            onChange={(e) => p.setFTo(e.target.value)}
            className="h-8 w-[140px] border-white/15 bg-white/5 text-white"
          />
        </div>
        {p.filtersActive ? (
          <Button size="sm" variant="ghost" onClick={p.clearFilters} className="h-8 text-slate-300 hover:bg-white/10 hover:text-white">
            Clear filters
          </Button>
        ) : null}
      </div>

      <div className="kgf-scroll max-h-[56vh] overflow-auto rounded-lg border border-white/10">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
            <TableRow className="border-white/10 hover:bg-transparent">
              <TableHead><SortHeader label="Date" active={p.sortKey === 'date'} dir={p.sortDir} onClick={() => p.toggleSort('date')} /></TableHead>
              <TableHead className="text-slate-300">Account</TableHead>
              <TableHead><SortHeader label="Type" active={p.sortKey === 'type'} dir={p.sortDir} onClick={() => p.toggleSort('type')} /></TableHead>
              <TableHead className="text-slate-300">Notes</TableHead>
              <TableHead className="text-right text-slate-300">Cash Inflow</TableHead>
              <TableHead className="text-right text-slate-300">Cash Outflow</TableHead>
              <TableHead><SortHeader label="Amount" active={p.sortKey === 'amount'} dir={p.sortDir} onClick={() => p.toggleSort('amount')} /></TableHead>
              <TableHead className="text-right text-slate-300">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {p.entries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-slate-400">
                  {p.filtersActive ? 'No transactions match the current filters.' : 'No ledger entries.'}
                </TableCell>
              </TableRow>
            ) : (
              p.entries.map((e) => {
                const linked = p.autoLinkedIds.has(e.id)
                const inflow = e.direction === 'OPENING' || e.direction === 'IN'
                return (
                  <TableRow key={e.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="whitespace-nowrap text-slate-200">{kgfDate(e.date)}</TableCell>
                    <TableCell>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${e.account === 'BANK' ? 'bg-sky-500/15 text-sky-300' : 'bg-violet-500/15 text-violet-300'}`}>
                        {e.account}
                      </span>
                    </TableCell>
                    <TableCell className="font-semibold text-white">
                      {e.category ?? e.label}
                      {e.direction === 'OPENING' ? (
                        <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">OPENING</span>
                      ) : (
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            inflow ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {inflow ? 'CASH INFLOW' : 'CASH OUTFLOW'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate text-slate-400" title={e.notes}>
                      {e.notes ?? '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-400">
                      {inflow ? rs(e.amount) : ''}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-rose-400">
                      {e.direction === 'OUT' ? rs(e.amount) : ''}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-slate-100">{rs(e.amount)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          aria-label="Edit ledger entry"
                          title={
                            e.direction === 'OPENING'
                              ? 'Opening-balance rows cannot be edited — delete and re-add instead'
                              : linked
                                ? 'Auto-created by a deposit / withdrawal / fee / dividend — edit the source event instead'
                                : 'Edit this journal entry'
                          }
                          disabled={e.direction === 'OPENING' || linked}
                          onClick={() => p.onEdit(e)}
                          className={`rounded p-1.5 ${
                            e.direction === 'OPENING' || linked
                              ? 'cursor-not-allowed text-slate-600'
                              : 'text-sky-400 hover:bg-sky-500/15 hover:text-sky-300'
                          }`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete ledger entry"
                          onClick={() => p.onDelete(e)}
                          className="rounded p-1.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Newest transactions first. Click a column header to re-sort (Date / Type / Amount). Rows
        created automatically by deposits, withdrawals, fee deductions or dividend trades show a
        disabled Edit pencil — delete or edit the source event instead; manual rows are freely
        editable and every balance recalculates instantly.
      </p>
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// ★ SPEC UPDATE — ACCOUNT LEDGER (requirement 3): the per-account passbook
// restored BELOW the Bank Account / Broker Account tabs, styled like the
// Management Fee ledger, sorted NEWEST FIRST (reverse chronological).
// ---------------------------------------------------------------------------

function AccountLedgerCard({
  title,
  entries,
  autoLinkedIds,
  onEdit,
  onDelete,
  onAdd,
}: {
  title: string
  entries: LedgerEntry[]
  autoLinkedIds: Set<string>
  onEdit: (e: LedgerEntry) => void
  onDelete: (e: LedgerEntry) => void
  onAdd: () => void
}) {
  return (
    <SectionCard
      title={title}
      actions={
        <Button size="sm" onClick={onAdd} className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
          <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Entry
        </Button>
      }
    >
      <div className="kgf-scroll max-h-[46vh] overflow-auto rounded-lg border border-white/10">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
            <TableRow className="border-white/10 hover:bg-transparent">
              <TableHead className="text-slate-300">SN</TableHead>
              <TableHead className="text-slate-300">Date</TableHead>
              <TableHead className="text-slate-300">Transaction</TableHead>
              <TableHead className="text-slate-300">Notes</TableHead>
              <TableHead className="text-right text-slate-300">Cash Inflow</TableHead>
              <TableHead className="text-right text-slate-300">Cash Outflow</TableHead>
              <TableHead className="text-right text-slate-300">Amount</TableHead>
              <TableHead className="text-right text-slate-300">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-slate-400">
                  No transactions for this account yet.
                </TableCell>
              </TableRow>
            ) : (
              entries.map((e, idx) => {
                const linked = autoLinkedIds.has(e.id)
                const inflow = e.direction === 'OPENING' || e.direction === 'IN'
                return (
                  <TableRow key={e.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="tabular-nums text-slate-400">{idx + 1}</TableCell>
                    <TableCell className="whitespace-nowrap text-slate-200">{kgfDate(e.date)}</TableCell>
                    <TableCell className="font-semibold text-white">
                      {e.category ?? e.label}
                      {e.direction === 'OPENING' ? (
                        <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">OPENING</span>
                      ) : (
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            inflow ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {inflow ? 'CASH INFLOW' : 'CASH OUTFLOW'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate text-slate-400" title={e.notes}>
                      {e.notes ?? '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-400">
                      {inflow ? rs(e.amount) : ''}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-rose-400">
                      {e.direction === 'OUT' ? rs(e.amount) : ''}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-slate-100">{rs(e.amount)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          aria-label="Edit ledger entry"
                          title={
                            e.direction === 'OPENING'
                              ? 'Opening-balance rows cannot be edited — delete and re-add instead'
                              : linked
                                ? 'Auto-created by a deposit / withdrawal / fee / dividend — edit the source event instead'
                                : 'Edit this journal entry'
                          }
                          disabled={e.direction === 'OPENING' || linked}
                          onClick={() => onEdit(e)}
                          className={`rounded p-1.5 ${
                            e.direction === 'OPENING' || linked
                              ? 'cursor-not-allowed text-slate-600'
                              : 'text-sky-400 hover:bg-sky-500/15 hover:text-sky-300'
                          }`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete ledger entry"
                          onClick={() => onDelete(e)}
                          className="rounded p-1.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Most recent transaction first — SN 1 is the newest row for this account.
      </p>
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// Add / Edit entry dialog (strict 16-category dropdown).
// ★ SPEC UPDATE — doubles as the JOURNAL EDIT dialog (requirement 8): when
// `editing` is set the submit handler patches the existing row via
// updateLedgerEntry() and every derived balance recalculates instantly.
// ---------------------------------------------------------------------------

function LedgerFormDialog({
  formOpen,
  setFormOpen,
  form,
  setForm,
  error,
  editing,
  pickCategory,
  submit,
}: {
  formOpen: boolean
  setFormOpen: (o: boolean) => void
  form: FormState
  setForm: React.Dispatch<React.SetStateAction<FormState>>
  error: string | null
  /** true = an existing journal row is being edited */
  editing: boolean
  pickCategory: (v: string) => void
  submit: (e: React.FormEvent) => void
}) {
  return (
    <Dialog open={formOpen} onOpenChange={setFormOpen}>
      <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit Ledger Entry' : 'Add Ledger Entry'}</DialogTitle>
          <DialogDescription className="text-slate-400">
            {editing
              ? 'Modify the journal row and save — every derived balance (Bank, Broker, Fund NAV) recalculates instantly.'
              : 'Bank & Broker balances feed the Fund NAV on the Dashboard.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-slate-200">Account</Label>
              <Select value={form.account} onValueChange={(v) => setForm((f) => ({ ...f, account: v as LedgerAccount }))}>
                <SelectTrigger className="border-white/15 bg-white/5 text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-white/10 bg-[#0F3054] text-white">
                  <SelectItem value="BANK">Bank (EBL)</SelectItem>
                  <SelectItem value="BROKER">Broker</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Direction</Label>
              <Select
                value={form.direction}
                onValueChange={(v) => setForm((f) => ({ ...f, direction: v as 'IN' | 'OUT' }))}
              >
                <SelectTrigger className="border-white/15 bg-white/5 text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-white/10 bg-[#0F3054] text-white">
                  <SelectItem value="IN">Cash Inflow</SelectItem>
                  <SelectItem value="OUT">Cash Outflow</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-slate-200">Amount (Rs) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                className="border-white/15 bg-white/5 text-white"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Date</Label>
              <Input
                type="date"
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                className="border-white/15 bg-white/5 text-white"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-200">Transaction Type *</Label>
            <Select value={form.category || undefined} onValueChange={pickCategory}>
              <SelectTrigger className="border-white/15 bg-white/5 text-white">
                <SelectValue placeholder="Select transaction type…" />
              </SelectTrigger>
              <SelectContent className="max-h-72 border-white/10 bg-[#0F3054] text-white">
                {LEDGER_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] leading-snug text-slate-500">
              Strict list — free text is not accepted. Direction is pre-set for the chosen type
              (adjustable above).
            </p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-200">Notes</Label>
            <Input
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g. CLI 87 kitta @ 456.8"
              className="border-white/15 bg-white/5 text-white placeholder:text-slate-500"
            />
          </div>
          {error ? (
            <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)} className="text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </Button>
            <Button type="submit" className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
              {editing ? 'Save Changes' : 'Record Entry'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function AccountQuickCard({
  icon,
  title,
  balance,
  onIn,
  onOut,
}: {
  icon: React.ReactNode
  title: string
  balance: string
  onIn: () => void
  onOut: () => void
}) {
  return (
    <div className="kgf-panel p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10 text-slate-200">{icon}</div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200">{title}</h3>
            <p className="text-lg font-bold tabular-nums text-white">{balance}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={onIn} className="bg-emerald-600 font-bold text-white hover:bg-emerald-500">
            <ArrowDownLeft className="mr-1 h-3.5 w-3.5" /> Cash Inflow
          </Button>
          <Button size="sm" onClick={onOut} className="bg-rose-600 font-bold text-white hover:bg-rose-500">
            <ArrowUpRight className="mr-1 h-3.5 w-3.5" /> Cash Outflow
          </Button>
        </div>
      </div>
    </div>
  )
}
