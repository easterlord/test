'use client'

// ============================================================================
// FEATURE (DANGER ZONE) — MASS DELETE ALL INVESTOR DATA
//
// Visually distinct red zone placed in the Admin "Investor Data" module. The
// destructive action requires STRICT secondary verification: a modal that
// stays disabled until the admin types the exact phrase "DELETE ALL DATA"
// (case-sensitive, trimmed). The store action wipes every investor record,
// the whole Money History journal, all money requests and support tickets,
// restarts the UID counter at KGF-001, and appends a warning entry to the
// System Log. Fund-level records (Trade Log, Accounts ledger, Fee Earnings,
// Portfolio Value) are intentionally kept.
// ============================================================================

import { useState } from 'react'
import { ShieldAlert, TriangleAlert, Trash2 } from 'lucide-react'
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
import { MasterPasswordDialog } from '@/components/kgf/security/master-password-dialog'

/** The exact phrase the admin must type — strict, case-sensitive. */
const CONFIRM_PHRASE = 'DELETE ALL DATA'

export function MassDeleteDangerZone() {
  const investors = useFundStore((s) => s.investors)
  const txns = useFundStore((s) => s.txns)
  const fundRequests = useFundStore((s) => s.fundRequests)
  const supportTickets = useFundStore((s) => s.supportTickets)
  const massDeleteInvestorData = useFundStore((s) => s.massDeleteInvestorData)
  const { toast } = useToast()

  const [open, setOpen] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [wasOpen, setWasOpen] = useState(false)
  // ★ SPEC UPDATE — MASTER PASSWORD GATE: after the phrase verification the
  // admin must ALSO pass the master-password modal before the wipe executes.
  const [passwordGateOpen, setPasswordGateOpen] = useState(false)

  // Render-time dialog reset when the dialog opens (same pattern as the
  // ledger Add-Entry dialog — the phrase field never survives a close).
  if (open && !wasOpen) {
    setWasOpen(true)
    setPhrase('')
  } else if (!open && wasOpen) {
    setWasOpen(false)
  }

  const counts = {
    investors: investors.length,
    txns: txns.length,
    requests: fundRequests.length,
    tickets: supportTickets.length,
  }
  const nothingToDelete =
    counts.investors === 0 && counts.txns === 0 && counts.requests === 0 && counts.tickets === 0

  // Strict: exact phrase, case-sensitive, trimmed whitespace only.
  const verified = phrase.trim() === CONFIRM_PHRASE

  function execute() {
    if (!verified) return
    const removed = massDeleteInvestorData()
    setOpen(false)
    toast({
      title: 'Mass delete executed',
      description: `${removed.investors} investor(s), ${removed.txns} Money History row(s), ${removed.requests} request(s), ${removed.tickets} ticket(s) permanently removed. The event was written to the System Log.`,
      variant: 'destructive',
    })
  }

  /** Runs ONLY after the master password modal verified the admin. */
  function executeAfterMasterPassword() {
    setOpen(false)
    execute()
  }

  return (
    <section
      aria-label="Danger Zone"
      className="rounded-lg border border-rose-500/50 bg-rose-950/40 p-4 shadow-lg shadow-rose-950/30 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300">
            <TriangleAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.14em] text-rose-300">
              Danger Zone
              <span className="rounded border border-rose-500/50 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-bold tracking-widest text-rose-300">
                IRREVERSIBLE
              </span>
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-rose-200/70">
              Mass Delete removes <strong className="text-rose-200">ALL investor data at once</strong> —{' '}
              {counts.investors} investor record(s), {counts.txns} Money History journal row(s),{' '}
              {counts.requests} money request(s) and {counts.tickets} support ticket(s) — and
              restarts the UID counter at KGF-001. Fund-level records (Trade Log, Accounts ledger,
              Fee Earnings, Portfolio Value) are kept. This cannot be undone.
            </p>
          </div>
        </div>
        <Button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 border border-rose-400/60 bg-rose-600 font-bold text-white shadow-[0_0_24px_-6px_rgba(244,63,94,0.6)] hover:bg-rose-500"
        >
          <Trash2 className="mr-1.5 h-4 w-4" /> Mass Delete All Investor Data
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="border-rose-500/40 bg-[#0F3054] text-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-300">
              <ShieldAlert className="h-5 w-5" /> Mass Delete ALL Investor Data?
            </DialogTitle>
            <DialogDescription className="text-slate-300">
              This wipes everything investor-related from the system in one shot and{' '}
              <strong className="text-rose-300">cannot be undone</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-100">
            <p className="font-bold uppercase tracking-wider text-[11px] text-rose-300">Will be permanently removed</p>
            <ul className="list-inside list-disc space-y-0.5 text-xs leading-relaxed">
              <li>{counts.investors} investor record(s) (KGF UIDs, logins, credentials)</li>
              <li>{counts.txns} Money History journal row(s) (deposits, redemptions, FIFO lots)</li>
              <li>{counts.requests} money request(s) from the Requests queue</li>
              <li>{counts.tickets} support ticket(s)</li>
              <li>UID counter resets — the next investor becomes KGF-001 again</li>
            </ul>
          </div>
          <div className="space-y-2 rounded-md border border-white/10 bg-white/5 px-3 py-2.5 text-xs text-slate-300">
            <p className="font-bold uppercase tracking-wider text-[11px] text-slate-400">Kept (fund-level)</p>
            <p className="leading-relaxed">
              Trade Log · Accounts ledger (bank/broker journal) · Fee Earnings · Portfolio Value and
              all fund settings.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mass-delete-phrase" className="text-slate-200">
              Type <span className="font-mono font-bold text-rose-300">{CONFIRM_PHRASE}</span> to confirm
            </Label>
            <Input
              id="mass-delete-phrase"
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              placeholder={CONFIRM_PHRASE}
              autoComplete="off"
              spellCheck={false}
              className="border-rose-500/40 bg-white/5 font-mono text-white placeholder:text-slate-600"
            />
            <p className="text-[11px] text-slate-500">
              The button stays disabled until the phrase matches exactly (case-sensitive).
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              className="text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                // ★ SPEC UPDATE — the phrase check passes the user to the
                // MASTER PASSWORD modal; the wipe runs only after that gate.
                setPasswordGateOpen(true)
              }}
              disabled={!verified || nothingToDelete}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              {nothingToDelete ? 'Nothing to Delete' : 'Continue to Master Password'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ★ MASTER PASSWORD GATE (requirement 6) — final confirmation */}
      <MasterPasswordDialog
        open={passwordGateOpen}
        onOpenChange={setPasswordGateOpen}
        title="Master Password Required"
        description="Clear All Investor Data is protected. Confirm the master password to permanently wipe every investor record, Money History row, request and ticket."
        actionLabel="Confirm Mass Delete"
        onVerified={executeAfterMasterPassword}
      />
    </section>
  )
}
