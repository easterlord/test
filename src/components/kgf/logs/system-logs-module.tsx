'use client'

// ============================================================================
// ADMIN MODULE: System Logs (STEP 6) — the fund's audit trail.
// Every mutating store action appends an immutable entry: money events,
// redemptions, fee deductions, trade add/update/IMPORT/DELETE (with a full
// snapshot — the log is the deletion's reversal record), investor CRUD,
// ledger edits, settings changes and portal logins (incl. failures).
// ============================================================================

import { useMemo, useState } from 'react'
import { AlertTriangle, Download, Eraser, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import { exportToCsv } from '@/lib/format'
import type { SystemLogEntry } from '@/lib/types'
import { SectionCard, useHydrated } from '@/components/kgf/shared'
import { MasterPasswordDialog } from '@/components/kgf/security/master-password-dialog'

const CATEGORIES: { value: SystemLogEntry['category'] | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All categories' },
  { value: 'MONEY', label: 'Money events' },
  { value: 'REQUEST', label: 'Fund requests' },
  { value: 'SUPPORT', label: 'Support tickets' },
  { value: 'TRADE', label: 'Trades' },
  { value: 'FEE', label: 'Management fee' },
  { value: 'INVESTOR', label: 'Investors' },
  { value: 'LEDGER', label: 'Ledger' },
  { value: 'AUTH', label: 'Auth / portal' },
  { value: 'SETTINGS', label: 'Settings' },
]

const CATEGORY_STYLES: Record<SystemLogEntry['category'], string> = {
  MONEY: 'bg-emerald-500/15 text-emerald-300',
  REQUEST: 'bg-cyan-500/15 text-cyan-300',
  SUPPORT: 'bg-fuchsia-500/15 text-fuchsia-300',
  TRADE: 'bg-amber-500/15 text-amber-300',
  FEE: 'bg-orange-500/15 text-orange-300',
  INVESTOR: 'bg-sky-500/15 text-sky-300',
  LEDGER: 'bg-violet-500/15 text-violet-300',
  AUTH: 'bg-rose-500/15 text-rose-300',
  SETTINGS: 'bg-slate-500/20 text-slate-300',
}

function fmtAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function SystemLogsModule() {
  useHydrated()
  const systemLogs = useFundStore((s) => s.systemLogs)
  const clearSystemLogs = useFundStore((s) => s.clearSystemLogs)
  const { toast } = useToast()

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string>('ALL')
  const [severity, setSeverity] = useState<string>('ALL')
  const [confirmClear, setConfirmClear] = useState(false)
  // ★ SPEC UPDATE — MASTER PASSWORD GATE on "Clear All Logs/History".
  const [passwordGateOpen, setPasswordGateOpen] = useState(false)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return systemLogs
      .filter((l) => (category === 'ALL' ? true : l.category === category))
      .filter((l) => (severity === 'ALL' ? true : l.severity === severity))
      .filter((l) =>
        q ? [l.summary, l.action, l.actor, l.refId ?? ''].join(' ').toLowerCase().includes(q) : true
      )
  }, [systemLogs, search, category, severity])

  const warningCount = useMemo(() => filtered.filter((l) => l.severity === 'warning').length, [filtered])

  function exportCsv() {
    exportToCsv(
      `kgf-system-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Timestamp', 'Actor', 'Category', 'Action', 'Severity', 'Ref ID', 'Summary'],
      filtered.map((l) => [l.at, l.actor, l.category, l.action, l.severity, l.refId ?? '', l.summary])
    )
    toast({ title: 'Exported', description: `${filtered.length} log entries exported to CSV.` })
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionCard
        title={`System Log (${filtered.length}${filtered.length !== systemLogs.length ? ` of ${systemLogs.length}` : ''})`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
            >
              <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button
              size="sm"
              onClick={() => setConfirmClear(true)}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
            >
              <Eraser className="mr-1.5 h-3.5 w-3.5" /> Clear Log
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
              placeholder="Search action, actor, summary, ref id…"
              className="border-white/15 bg-white/5 pl-8 text-white placeholder:text-slate-500"
            />
          </div>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-[200px] border-white/15 bg-white/5 text-white">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent className="border-white/10 bg-[#0F3054] text-white">
              {CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={severity} onValueChange={setSeverity}>
            <SelectTrigger className="w-[150px] border-white/15 bg-white/5 text-white">
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent className="border-white/10 bg-[#0F3054] text-white">
              <SelectItem value="ALL">All severities</SelectItem>
              <SelectItem value="info">Info</SelectItem>
              <SelectItem value="warning">Warning</SelectItem>
            </SelectContent>
          </Select>
          {warningCount > 0 ? (
            <span className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" /> {warningCount} warning{warningCount === 1 ? '' : 's'}
            </span>
          ) : null}
        </div>

        <div className="kgf-scroll max-h-[62vh] overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">Time</TableHead>
                <TableHead className="text-slate-300">Sev</TableHead>
                <TableHead className="text-slate-300">Category</TableHead>
                <TableHead className="text-slate-300">Action</TableHead>
                <TableHead className="text-slate-300">Actor</TableHead>
                <TableHead className="text-slate-300">Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-slate-400">
                    No log entries match. Events appear here as the admin records money, trades,
                    fees, ledger rows and settings — and as investors log into the portal.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((l) => (
                  <TableRow key={l.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="whitespace-nowrap text-xs tabular-nums text-slate-400">
                      {fmtAt(l.at)}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          l.severity === 'warning'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-slate-500/15 text-slate-400'
                        }`}
                      >
                        {l.severity === 'warning' ? '⚠ WARN' : 'info'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${CATEGORY_STYLES[l.category]}`}
                      >
                        {l.category}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-[#FDBA74]">
                      {l.action}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-slate-300">{l.actor}</TableCell>
                    <TableCell className="text-slate-200">{l.summary}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <p className="mt-2 text-xs text-slate-500">
          The trail keeps the most recent 1000 entries (oldest fall off first). Deleting trades,
          journal rows, ledger entries or fee deductions is always recorded here with the exact
          figures that were removed — that record is the deletion&apos;s reversal reference.
        </p>
      </SectionCard>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent className="border-white/10 bg-[#0F3054] text-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Clear the whole system log?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300">
              All {systemLogs.length} entries will be removed. The wipe itself is recorded as the
              first new warning entry, so the trail is never silently empty. This cannot be undone.
              <span className="mt-2 block text-amber-300">
                Protected action: after this step the admin MASTER PASSWORD is required.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-transparent text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
              onClick={(e) => {
                e.preventDefault() // keep the dialog open until the gate passes
                setPasswordGateOpen(true)
              }}
            >
              Continue to Master Password
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ★ MASTER PASSWORD GATE (requirement 6) — final confirmation */}
      <MasterPasswordDialog
        open={passwordGateOpen}
        onOpenChange={(o) => {
          setPasswordGateOpen(o)
          if (!o) setConfirmClear(false)
        }}
        title="Master Password Required"
        description="Clear All Logs/History is protected. Confirm the master password to wipe the whole audit trail."
        actionLabel="Confirm Clear Log"
        onVerified={() => {
          clearSystemLogs()
          setConfirmClear(false)
          toast({ title: 'System log cleared', description: 'A LOGS_CLEARED warning entry was recorded.' })
        }}
      />
    </div>
  )
}
