'use client'

// ============================================================================
// Investor add/edit form.
//
// ★ NAME COLLISION MODAL TRIGGER POINT (see IMPLEMENTATION_GUIDE.md §5):
//   handleSubmit() → findNameCollision() → if a different investor with the
//   same normalized name exists, the confirmation dialog opens with the exact
//   copy required by the spec. The admin must explicitly choose:
//     "Edit Existing Investor"  → swaps the dialog to the existing record
//     "Add As New Investor"     → proceeds with creation (UID is the unique id)
//   Same names are therefore ALLOWED, but only behind an explicit confirmation.
// ============================================================================

import { useMemo, useState } from 'react'
import { Copy, Info } from 'lucide-react'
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
import { computeFundMetrics, investorWatermark } from '@/lib/metrics'
import { dateInputValue, normalizeName, round2, rs } from '@/lib/format'
import { normalizeKgfUid } from '@/lib/types'
import type { Investor } from '@/lib/types'

interface FormState {
  name: string
  phone: string
  email: string
  affiliation: string
  entryDate: string
  investmentAmount: string
  entryNav: string
  shares: string
  kgfUid: string
  /** SPEC UPDATE — blank = auto-derived; a number = manual override. */
  watermark: string
}

const EMPTY_FORM: FormState = {
  name: '',
  phone: '',
  email: '',
  affiliation: '',
  entryDate: dateInputValue(),
  investmentAmount: '',
  entryNav: '',
  shares: '',
  kgfUid: '',
  watermark: '',
}

export function InvestorFormDialog({
  open,
  onOpenChange,
  editing,
  onSwitchToExisting,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  editing: Investor | null
  onSwitchToExisting: (inv: Investor) => void
}) {
  const investors = useFundStore((s) => s.investors)
  const trades = useFundStore((s) => s.trades)
  const ledger = useFundStore((s) => s.ledger)
  const settings = useFundStore((s) => s.settings)
  const txns = useFundStore((s) => s.txns)
  const addInvestor = useFundStore((s) => s.addInvestor)
  const updateInvestor = useFundStore((s) => s.updateInvestor)
  const { toast } = useToast()

  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [error, setError] = useState<string | null>(null)
  const [collision, setCollision] = useState<Investor | null>(null)
  const [created, setCreated] = useState<{ uid: string; temp: string } | null>(null)

  const metrics = computeFundMetrics({ investors, txns, trades, ledger, settings })

  // Render-time dialog reset: when the dialog opens (or switches target
  // investor), re-seed the form state. No setState-in-effect cascades.
  const editId = editing?.id ?? null
  const [session, setSession] = useState<{ open: boolean; editId: string | null }>({
    open: false,
    editId: null,
  })
  if (open && (!session.open || session.editId !== editId)) {
    setSession({ open: true, editId })
    setError(null)
    setCollision(null)
    setCreated(null)
    if (editing) {
      setForm({
        name: editing.name,
        phone: editing.phone ?? '',
        email: editing.email ?? '',
        affiliation: editing.affiliation ?? '',
        entryDate: editing.entryDate,
        investmentAmount: String(editing.investmentAmount),
        entryNav: String(editing.entryNav),
        shares: '',
        kgfUid: editing.kgfUid,
        watermark: editing.watermarkOverride != null ? String(editing.watermarkOverride) : '',
      })
    } else {
      setForm(EMPTY_FORM)
    }
  } else if (!open && session.open) {
    setSession({ open: false, editId: null })
  }

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  const amountNum = Number(form.investmentAmount)
  const sharesNum = Number(form.shares)
  const navNum = Number(form.entryNav)

  /** Edit mode: the strict rule made visible — shares are ALWAYS amount ÷ entry NAV. */
  const editDerivedShares = amountNum > 0 && navNum > 0 ? amountNum / navNum : 0

  /**
   * Derived watermark (Task 1): total capital invested = Σ of all DEPOSIT rows
   * in Money History. SPEC UPDATE — the field is EDITABLE: a typed value
   * becomes a manual override (needed for legacy investors whose initial
   * investment differs from their NAV-based entry value); blank = auto.
   */
  const derivedWatermark = editing
    ? investorWatermark(txns, editing.id)
    : Number.isFinite(amountNum) && amountNum > 0
      ? round2(amountNum)
      : 0
  const watermarkRaw = form.watermark.trim()
  const watermarkNum = Number(watermarkRaw)
  const watermarkInvalid =
    watermarkRaw !== '' && (!Number.isFinite(watermarkNum) || watermarkNum <= 0)
  const watermarkPreview =
    watermarkRaw !== '' && Number.isFinite(watermarkNum) && watermarkNum > 0
      ? round2(watermarkNum)
      : derivedWatermark

  /**
   * Live preview for a NEW investor. ★ STEP 3 precedence: a manually typed
   * Entry NAV is authoritative and wins over typed shares — mirroring the
   * store's addInvestor() exactly.
   */
  const livePreview = useMemo(() => {
    if (editing) return null
    if (!Number.isFinite(amountNum) || amountNum <= 0) return null
    if (navNum > 0) {
      return { shares: amountNum / navNum, entryNav: navNum, manual: true }
    }
    if (sharesNum > 0) {
      return { shares: sharesNum, entryNav: amountNum / sharesNum, manual: false }
    }
    if (metrics.navPerShare > 0) {
      return { shares: amountNum / metrics.navPerShare, entryNav: metrics.navPerShare, manual: false }
    }
    return null
  }, [editing, amountNum, sharesNum, navNum, metrics.navPerShare])

  function findNameCollision(name: string, excludeId?: string): Investor | undefined {
    const norm = normalizeName(name)
    if (!norm) return undefined
    return investors.find((i) => i.id !== excludeId && normalizeName(i.name) === norm)
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (!form.name.trim()) return setError('Name is required.')
    if (!Number.isFinite(amountNum) || amountNum <= 0)
      return setError('Investment Amount must be a positive number.')
    if (editing && (!Number.isFinite(navNum) || navNum <= 0))
      return setError(
        'Entry NAV is required and must be positive — shares are strictly calculated as Investment Amount ÷ Entry NAV.'
      )
    if (!editing && form.entryNav.trim() !== '' && (!Number.isFinite(navNum) || navNum <= 0))
      return setError('Entry NAV must be a positive number.')
    if (form.shares && (!Number.isFinite(sharesNum) || sharesNum <= 0))
      return setError('No. of Shares must be a positive number.')
    if (!form.entryDate.trim()) return setError('Entry Date is required.')
    if (watermarkInvalid) return setError('Watermark override must be a positive number (or leave blank to auto-calculate).')

    if (editing) {
      // Edit path — UID must canonicalize ("kgf 82" → "KGF-082") and be unique.
      // ★ STEP 2 payload fix: the old `trim().toUpperCase()` payload stored
      // non-canonical UIDs like "KGF 82", which loginInvestor can never match
      // (it normalizes its input to "KGF-082") — the investor would be
      // permanently locked out of their own portal.
      const uidNorm = normalizeKgfUid(form.kgfUid)
      if (!uidNorm) return setError('KGF UID must contain a number (e.g. KGF-083).')
      const uidTaken = investors.some((i) => i.id !== editing.id && i.kgfUid === uidNorm)
      if (uidTaken) return setError(`KGF UID ${uidNorm} is already used.`)
      // Floor: the total cost basis cannot go below the capital that was added
      // AFTER the initial entry — otherwise the opening journal row would have
      // to hold a negative deposit. (Delete those Add Money rows instead.)
      const adjustmentDeposits = txns
        .filter((t) => t.investorId === editing.id && t.type === 'DEPOSIT' && t.kind !== 'initial')
        .reduce((a, t) => a + t.amount, 0)
      if (amountNum < adjustmentDeposits - 0.005) {
        return setError(
          `Investment Amount cannot be less than ${rs(round2(adjustmentDeposits))} — the capital added after the initial entry. Delete those Add Money rows instead.`
        )
      }
      // ★ Task 1 payload fix: strict numerics only. `shares` is NOT sent —
      // the store derives it as investmentAmount ÷ entryNav (applyInvestorEdit).
      // The old `Number(form.entryNav) || editing.entryNav` coercion that let
      // empty/garbage NAV silently keep the stale value is gone for good.
      updateInvestor(editing.id, {
        name: form.name.trim(),
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        affiliation: form.affiliation.trim() || undefined,
        entryDate: form.entryDate.trim(),
        investmentAmount: amountNum,
        entryNav: navNum,
        kgfUid: uidNorm,
        // ★ SPEC UPDATE — editable watermark: blank clears the override so the
        // derived Σ-deposits value applies again.
        ...(watermarkRaw !== '' ? { watermarkOverride: round2(watermarkNum) } : { watermarkOverride: undefined }),
      })
      toast({ title: 'Investor updated', description: `${uidNorm} — ${form.name.trim()}` })
      onOpenChange(false)
      return
    }

    // ── ADD PATH — Name Collision gate ────────────────────────────────────
    const dup = findNameCollision(form.name)
    if (dup) {
      setCollision(dup)
      return
    }
    proceedWithAdd()
  }

  function proceedWithAdd() {
    try {
      const { investor, tempPassword } = addInvestor({
        name: form.name,
        phone: form.phone,
        email: form.email,
        affiliation: form.affiliation,
        entryDate: form.entryDate.trim(),
        investmentAmount: amountNum,
        entryNav: form.entryNav ? Number(form.entryNav) : undefined,
        shares: form.shares ? Number(form.shares) : undefined,
        kgfUid: form.kgfUid.trim() || undefined,
        watermarkOverride:
          watermarkRaw !== '' && Number.isFinite(watermarkNum) && watermarkNum > 0
            ? round2(watermarkNum)
            : undefined,
      })
      setCollision(null)
      onOpenChange(false)
      setCreated({ uid: investor.kgfUid, temp: tempPassword })
      toast({
        title: `Investor created — ${investor.kgfUid}`,
        description: 'A random temporary password was generated. Share it with the investor.',
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create investor.')
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto border-white/10 bg-[#0F3054] text-white sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.kgfUid}` : 'Add Investor'}</DialogTitle>
            <DialogDescription className="text-slate-400">
              {editing
                ? 'Update the investor record. The KGF UID must stay unique.'
                : 'A KGF UID and a random temporary password are generated automatically. The investor must change the password at first login.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-slate-200">Name *</Label>
              <Input
                value={form.name}
                onChange={set('name')}
                placeholder="Full name (e.g. AAGYA NEUPANE)"
                className="border-white/15 bg-white/5 text-white placeholder:text-slate-500"
                autoFocus={!editing}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-slate-200">Phone</Label>
              <Input value={form.phone} onChange={set('phone')} placeholder="98xxxxxxxx" className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Email</Label>
              <Input value={form.email} onChange={set('email')} type="email" placeholder="name@example.com" className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
            </div>

            <div className="space-y-1.5">
              <Label className="text-slate-200">Affiliation</Label>
              <Input value={form.affiliation} onChange={set('affiliation')} placeholder="BBA / FACULTY / INSTITUTION…" className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Entry Date *</Label>
              <Input value={form.entryDate} onChange={set('entryDate')} placeholder="2026-01-15 or Magh 15, 2082" className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
            </div>

            <div className="space-y-1.5">
              <Label className="text-slate-200">Investment Amount (Rs) *</Label>
              <Input value={form.investmentAmount} onChange={set('investmentAmount')} type="number" step="0.01" min="0" placeholder="10000.00" className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Watermark — override (optional)</Label>
              <Input
                value={form.watermark}
                onChange={set('watermark')}
                type="number"
                step="0.01"
                min="0"
                placeholder={`auto: ${derivedWatermark.toFixed(2)}`}
                className="border-white/15 bg-white/5 text-white placeholder:text-slate-500"
              />
              <p className="text-[11px] leading-snug text-slate-500">
                Will apply: <b className="tabular-nums text-slate-300">{rs(watermarkPreview)}</b> — leave blank to
                auto-calculate from Money History; type a value to override (legacy investors).
              </p>
            </div>

            {!editing ? (
              <>
                <div className="space-y-1.5">
                  <Label className="text-slate-200">Manual Entry NAV (optional)</Label>
                  <Input value={form.entryNav} onChange={set('entryNav')} type="number" step="0.0001" min="0" placeholder={`auto: ${metrics.navPerShare > 0 ? metrics.navPerShare.toFixed(2) : '—'}`} className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-slate-200">No. of Shares (optional)</Label>
                  <Input value={form.shares} onChange={set('shares')} type="number" step="0.0001" min="0" placeholder="auto from NAV" className="border-white/15 bg-white/5 text-white placeholder:text-slate-500" />
                </div>
                <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-400 sm:col-span-2">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F97316]" />
                  {livePreview ? (
                    livePreview.manual ? (
                      <>Manual override: <b>{livePreview.shares.toLocaleString('en-US', { maximumFractionDigits: 3 })}</b> shares will be issued at your manual NAV <b>{rs(livePreview.entryNav)}</b> — the system NAV/share ({rs(metrics.navPerShare)}) is ignored{sharesNum > 0 ? ', and the No. of Shares field is ignored' : ''}.
                      </>
                    ) : (
                      <>Preview: {livePreview.shares.toLocaleString('en-US', { maximumFractionDigits: 3 })} shares issued at NAV/share {rs(livePreview.entryNav)} — the investor's cash ({rs(amountNum)}) enters the fund, keeping NAV/share flow-neutral.
                      </>
                    )
                  ) : (
                    'Leave Manual Entry NAV / Shares blank to issue shares automatically at the current fund NAV/share.'
                  )}
                </p>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label className="text-slate-200">Entry NAV *</Label>
                  <Input value={form.entryNav} onChange={set('entryNav')} type="number" step="0.0001" min="0" className="border-white/15 bg-white/5 text-white" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-slate-200">No. of Shares (auto-calculated)</Label>
                  <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm font-semibold tabular-nums text-slate-100">
                    {editDerivedShares.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                  </div>
                  <p className="text-[11px] leading-snug text-slate-500">
                    Strict rule: Investment Amount ÷ Entry NAV — recomputed live as you edit either value.
                  </p>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-slate-200">KGF UID *</Label>
                  <Input value={form.kgfUid} onChange={set('kgfUid')} className="border-white/15 bg-white/5 font-mono text-white" />
                </div>
              </>
            )}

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
                {editing ? 'Save Changes' : 'Create Investor'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── NAME COLLISION MODAL ──────────────────────────────────────────── */}
      <Dialog open={collision != null} onOpenChange={(o) => !o && setCollision(null)}>
        <DialogContent className="border-amber-500/30 bg-[#0F3054] text-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-amber-300">Name already exists</DialogTitle>
            <DialogDescription className="text-slate-200">
              An investor with this name already exists. Do you want to edit the existing investor,
              or add this as a completely new investor?
            </DialogDescription>
          </DialogHeader>
          {collision ? (
            <div className="rounded-lg border border-white/10 bg-white/5 px-4 py-3 text-sm">
              <p className="font-semibold text-white">
                {collision.name}{' '}
                <span className="ml-1 font-mono text-xs text-[#FDBA74]">{collision.kgfUid}</span>
              </p>
              <p className="mt-1 text-slate-400">
                Investment {rs(collision.investmentAmount)} ·{' '}
                {collision.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })} shares ·
                joined {collision.entryDate}
              </p>
            </div>
          ) : null}
          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            <Button
              className="w-full bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
              onClick={() => {
                const target = collision
                setCollision(null)
                if (target) onSwitchToExisting(target)
              }}
            >
              Edit Existing Investor
            </Button>
            <Button
              variant="outline"
              className="w-full border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              onClick={proceedWithAdd}
            >
              Add As New Investor
            </Button>
            <Button
              variant="ghost"
              className="w-full text-slate-400 hover:bg-white/10 hover:text-white"
              onClick={() => setCollision(null)}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Temp password reveal (fresh creation) */}
      <Dialog open={created != null} onOpenChange={(o) => !o && setCreated(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Investor created — {created?.uid}</DialogTitle>
            <DialogDescription className="text-slate-400">
              Random temporary password. The investor will be forced to change it on first login.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-[#F97316]/40 bg-[#F97316]/10 px-4 py-3 text-center">
            <p className="font-mono text-2xl font-bold tracking-widest text-[#FDBA74]">{created?.temp}</p>
          </div>
          <DialogFooter>
            <Button
              className="w-full bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
              onClick={() => {
                if (created) navigator.clipboard?.writeText(created.temp).catch(() => {})
                toast({ title: 'Copied', description: 'Temporary password copied to clipboard.' })
              }}
            >
              <Copy className="mr-1.5 h-4 w-4" /> Copy Password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
