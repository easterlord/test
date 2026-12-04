'use client'

// ============================================================================
// Investor Portal — STEP 6 "Fund Requests" panel + ★ SPEC UPDATE.
// Prominent "Request to Add Money" / "Request to Withdraw Money" buttons.
// Submitting a request NEVER moves money — it creates a PENDING record for the
// admin "Requests" tab. Pricing happens at approval time on the then-current
// NAV/share (withdrawals additionally run through the FIFO + 2% exit load and
// the flat NPR 10 transaction fee).
//
// ★ SPEC UPDATE (requirement 4):
//  • ADD MONEY — the dialog shows the KGF BANK ACCOUNT QR CODE (scan & pay)
//    plus the account details, and the investor can ATTACH A PAYMENT
//    SCREENSHOT before submitting (compressed client-side).
//  • WITHDRAW — the investor can ATTACH THEIR PERSONAL WALLET/BANK QR image so
//    admins can scan and transfer the funds directly.
// ============================================================================

import { useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Clock3,
  Image as ImageIcon,
  Inbox,
  Loader2,
  Landmark,
  QrCode,
  Trash2,
  TriangleAlert,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { QrPreview } from '@/components/kgf/ledger/ledger-module'
import { compressImageFile, MAX_ATTACHMENT_BYTES } from '@/lib/attachment'
import type { FundRequest, FundRequestType } from '@/lib/types'
import { kgfDate, rs } from '@/lib/format'

const STATUS_STYLES: Record<FundRequest['status'], string> = {
  PENDING: 'bg-amber-500/15 text-amber-300',
  APPROVED: 'bg-emerald-500/15 text-emerald-300',
  REJECTED: 'bg-rose-500/15 text-rose-300',
}

function fmtWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function FundRequestsPanel({
  investorId,
  navPerShare,
}: {
  investorId: string
  navPerShare: number
}) {
  const submitFundRequest = useFundStore((s) => s.submitFundRequest)
  const investors = useFundStore((s) => s.investors)
  const bankQrPayload = useFundStore((s) => s.settings.bankQrPayload)
  const bankAccountName = useFundStore((s) => s.settings.bankAccountName)
  const bankAccountNumber = useFundStore((s) => s.settings.bankAccountNumber)
  const bankName = useFundStore((s) => s.settings.bankName)
  const allRequests = useFundStore((s) => s.fundRequests)
  const { toast } = useToast()

  const [openType, setOpenType] = useState<FundRequestType | null>(null)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [attachment, setAttachment] = useState<{ name: string; dataUrl: string } | null>(null)
  const [attaching, setAttaching] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const investor = investors.find((i) => i.id === investorId)
  const myRequests = useMemo(
    () => allRequests.filter((r) => r.investorId === investorId),
    [allRequests, investorId]
  )
  const pendingCount = myRequests.filter((r) => r.status === 'PENDING').length

  if (!investor || navPerShare === undefined) return null

  const isAdd = openType === 'ADD_MONEY'

  function closeDialog() {
    setOpenType(null)
    setAmount('')
    setNote('')
    setAttachment(null)
    setError(null)
  }

  function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-picking the same file
    if (!file) return
    setAttaching(true)
    compressImageFile(file)
      .then((img) => {
        setAttachment({ name: img.name, dataUrl: img.dataUrl })
        toast({ title: 'Image attached', description: `${img.name} (compressed to ~${Math.round(img.bytes / 1024)} KB).` })
      })
      .catch((err: unknown) => {
        toast({ title: 'Could not attach', description: err instanceof Error ? err.message : 'Try another image.', variant: 'destructive' })
      })
      .finally(() => setAttaching(false))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!openType) return
    const n = Number(amount)
    if (!Number.isFinite(n) || n <= 0) {
      setError('Enter an amount greater than zero.')
      return
    }
    // ★ SPEC UPDATE — MANDATORY ATTACHMENTS (requirement 10): a deposit
    // request MUST carry the transaction screenshot; a withdrawal request
    // MUST carry the investor's wallet/bank QR screenshot. Block submission
    // with a clear validation message when the proof image is missing.
    if (!attachment) {
      setError(
        isAdd
          ? 'A transaction screenshot is REQUIRED — attach the payment proof of your bank/wallet transfer before sending the deposit request.'
          : 'Your wallet / bank QR screenshot is REQUIRED — attach it so the admins can scan it and transfer your net payout.'
      )
      return
    }
    try {
      const req = submitFundRequest({
        investorId,
        type: openType,
        amount: n,
        note: note || undefined,
        ...(attachment ? { attachment } : {}),
      })
      toast({
        title: openType === 'ADD_MONEY' ? 'Add-money request sent' : 'Withdraw-money request sent',
        description: `${rs(req.amount)} with your attached proof — the KGF admins will review it. Track its status below.`,
      })
      closeDialog()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit the request.')
    }
  }

  return (
    <section className="kgf-panel p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-slate-200">Fund Requests</h2>
          <p className="mt-1 text-xs text-slate-400">
            Requests go to the KGF admins for review — nothing is processed instantly.
            {pendingCount > 0 ? ` You have ${pendingCount} pending request${pendingCount === 1 ? '' : 's'}.` : ''}
          </p>
        </div>
        <span className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
          <Inbox className="h-3.5 w-3.5" /> {myRequests.length} total
        </span>
      </div>

      {/* Prominent request buttons */}
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setOpenType('ADD_MONEY')}
          className="group flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3.5 text-sm font-bold text-white shadow-lg shadow-emerald-900/30 transition-colors hover:bg-emerald-500"
        >
          <ArrowDownToLine className="h-5 w-5 transition-transform group-hover:-translate-y-0.5" />
          Request to Add Money
        </button>
        <button
          type="button"
          onClick={() => setOpenType('WITHDRAW_MONEY')}
          className="group flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-3.5 text-sm font-bold text-white shadow-lg shadow-rose-900/30 transition-colors hover:bg-rose-500"
        >
          <ArrowUpFromLine className="h-5 w-5 transition-transform group-hover:translate-y-0.5" />
          Request to Withdraw Money
        </button>
      </div>

      {/* My request history */}
      <div className="mt-4">
        <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          <Clock3 className="h-3.5 w-3.5" /> My requests
        </h3>
        {myRequests.length === 0 ? (
          <p className="text-sm text-slate-400">No requests yet — use the buttons above to ask the admins for an entry or exit.</p>
        ) : (
          <div className="kgf-scroll max-h-60 overflow-y-auto rounded-lg border border-white/10">
            <Table>
              <TableHeader>
                <TableRow className="border-white/10 hover:bg-transparent">
                  <TableHead className="text-slate-300">Requested</TableHead>
                  <TableHead className="text-slate-300">Type</TableHead>
                  <TableHead className="text-right text-slate-300">Amount</TableHead>
                  <TableHead className="text-slate-300">Proof</TableHead>
                  <TableHead className="text-slate-300">Status</TableHead>
                  <TableHead className="text-slate-300">Admin note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {myRequests.map((r) => (
                  <TableRow key={r.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="whitespace-nowrap text-xs text-slate-400">{fmtWhen(r.createdAt)}</TableCell>
                    <TableCell>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          r.type === 'ADD_MONEY' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {r.type === 'ADD_MONEY' ? 'ADD' : 'WITHDRAW'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-slate-100">{rs(r.amount)}</TableCell>
                    <TableCell>
                      {r.attachment ? (
                        <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold text-sky-300">
                          <ImageIcon className="h-3 w-3" /> attached
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${STATUS_STYLES[r.status]}`}>{r.status}</span>
                      {r.status !== 'PENDING' && r.resolvedAt ? (
                        <span className="ml-1.5 text-[10px] text-slate-500">{kgfDate(r.resolvedAt.slice(0, 10))}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate text-xs text-slate-400" title={r.adminNote}>
                      {r.adminNote ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Submission dialog */}
      <Dialog open={openType !== null} onOpenChange={(o) => (!o ? closeDialog() : undefined)}>
        <DialogContent className="kgf-dialog max-h-[90vh] overflow-y-auto border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{isAdd ? 'Request to Add Money' : 'Request to Withdraw Money'}</DialogTitle>
            <DialogDescription className="text-slate-400">
              {isAdd
                ? 'Ask the admins to record a new deposit for your account. Shares are issued at the fund NAV on the day they approve it.'
                : 'Ask the admins to redeem from your holding. Shares are priced at the NAV on approval day; the 2% exit load may apply to lots inside the penalty window and a flat NPR 10 transaction fee is deducted — the exact net is confirmed by the admins.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="fr-amount" className="text-slate-200">
                Amount (Rs)
              </Label>
              <Input
                id="fr-amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={
                  isAdd
                    ? 'e.g. 25000'
                    : navPerShare > 0
                      ? `e.g. ${Math.floor(investor.shares * navPerShare).toLocaleString('en-US')}`
                      : 'e.g. 15000'
                }
                className="border-white/15 bg-white/5 text-white"
                autoFocus
              />
            </div>

            {/* ★ SPEC UPDATE — KGF bank QR on Add Money (scan & pay) */}
            {isAdd ? (
              <div className="rounded-lg border border-[#F97316]/30 bg-[#F97316]/5 p-3">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-200">
                  <QrCode className="h-3.5 w-3.5" /> Pay to the KGF bank account — scan this QR
                </p>
                <div className="flex items-start gap-3">
                  <QrPreview payload={bankQrPayload} size={120} label="KGF Bank Account QR" />
                  <div className="min-w-0 flex-1 space-y-1 text-xs text-slate-300">
                    <p className="flex items-center gap-1.5">
                      <Landmark className="h-3 w-3 shrink-0 text-slate-400" />
                      <span className="truncate"><b>{bankName || 'Bank'}</b>{bankAccountNumber ? ` · A/C ${bankAccountNumber}` : ''}</span>
                    </p>
                    <p className="truncate">A/C name: <b>{bankAccountName || 'KGF'}</b></p>
                    <p className="text-[11px] text-slate-400">
                      Transfer the amount, take a screenshot, and attach it below — the payment
                      screenshot is <b className="text-orange-200">required</b> and the admins
                      verify it before approving.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-200">
                  <QrCode className="h-3.5 w-3.5" /> Attach YOUR wallet / bank QR — required
                </p>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Upload a screenshot of the QR code of your own wallet or bank account — the
                  admins will scan it to transfer your net payout directly. (Net payout = redemption
                  value − exit load − NPR 10 transaction fee.)
                </p>
              </div>
            )}

            {/* ★ SPEC UPDATE — MANDATORY attachment upload (requirement 10):
                deposit = transaction screenshot; withdrawal = wallet/bank QR. */}
            <div className="space-y-1.5">
              <Label htmlFor="fr-attachment" className="text-slate-200">
                {isAdd ? 'Payment screenshot * (required)' : 'Your wallet / bank QR screenshot * (required)'}
              </Label>
              <Input
                id="fr-attachment"
                type="file"
                accept="image/*"
                onChange={pickFile}
                disabled={attaching}
                className="border-white/15 bg-white/5 text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-[#F97316] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white"
              />
              {attaching ? (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Loader2 className="h-3 w-3 animate-spin" /> compressing image…
                </p>
              ) : null}
              {attachment ? (
                <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5">
                  { }
                  <img src={attachment.dataUrl} alt={attachment.name} className="h-10 w-10 rounded border border-white/20 object-cover" />
                  <span className="min-w-0 flex-1 truncate text-xs text-emerald-200">{attachment.name}</span>
                  <button
                    type="button"
                    aria-label="Remove attachment"
                    onClick={() => setAttachment(null)}
                    className="rounded p-1 text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
              <p className="text-[11px] text-slate-500">
                Images are compressed automatically (max ~{Math.round(MAX_ATTACHMENT_BYTES / 1024)} KB stored).
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fr-note" className="text-slate-200">
                Note for the admins (optional)
              </Label>
              <Input
                id="fr-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={isAdd ? 'Bank transfer reference…' : 'Reason / preferred timing…'}
                className="border-white/15 bg-white/5 text-white"
              />
            </div>
            {error ? (
              <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={closeDialog}
                className="text-slate-300 hover:bg-white/10 hover:text-white"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className={`font-bold text-white ${isAdd ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'}`}
              >
                Send Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}
