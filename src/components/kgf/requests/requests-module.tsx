'use client'

// ============================================================================
// ADMIN MODULE: Requests (STEP 6 overhaul + SPEC UPDATE) — the inbox for
// everything investors and visitors submit:
//   • Fund Requests  — PENDING add/withdraw-money requests. Approval executes
//     the SAME audited addMoney / withdrawShares pipeline the admin dialogs
//     use (pricing at the CURRENT NAV/share; FIFO + 2% exit load on
//     withdrawals; the flat NPR 10 fee + net payout are bank-debited
//     automatically). Rejection leaves the fund untouched.
//   • Sign-Up Requests — public registration tickets; approving creates the
//     investor AUTOMATICALLY (email = permanent login UID, temp password).
//   • Support Tickets — investor questions; resolving is logged.
// ★ SPEC UPDATE: resolved/rejected tickets can be DELETED from the inbox, and
//   investor-attached payment proofs (deposit receipt / wallet QR image) are
//   viewable right here.
// ============================================================================

import { useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Check, FileText, Image as ImageIcon, Inbox, Mail, MessageCircle, Trash2, UserPlus, X } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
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
import { computeFundMetrics } from '@/lib/metrics'
import { rs } from '@/lib/format'
import { WITHDRAWAL_TX_FEE } from '@/lib/types'
import type { FundRequest, SignUpRequest, SupportTicket } from '@/lib/types'
import { SectionCard, useHydrated } from '@/components/kgf/shared'
import { dataUrlToBlobUrl, isImageProof, openDataUrlPdf } from '@/lib/onboarding'

const STATUS_STYLES: Record<FundRequest['status'], string> = {
  PENDING: 'bg-amber-500/15 text-amber-300',
  APPROVED: 'bg-emerald-500/15 text-emerald-300',
  REJECTED: 'bg-rose-500/15 text-rose-300',
}

const SIGNUP_STATUS_STYLES: Record<SignUpRequest['status'], string> = {
  PENDING: 'bg-amber-500/15 text-amber-300',
  APPROVED: 'bg-emerald-500/15 text-emerald-300',
  REJECTED: 'bg-rose-500/15 text-rose-300',
}

function fmtWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function RequestsModule() {
  useHydrated()
  const fundRequests = useFundStore((s) => s.fundRequests)
  const supportTickets = useFundStore((s) => s.supportTickets)
  const signUpRequests = useFundStore((s) => s.signUpRequests)
  const investors = useFundStore((s) => s.investors)
  const resolveFundRequest = useFundStore((s) => s.resolveFundRequest)
  const resolveSupportTicket = useFundStore((s) => s.resolveSupportTicket)
  const deleteFundRequest = useFundStore((s) => s.deleteFundRequest)
  const deleteSupportTicket = useFundStore((s) => s.deleteSupportTicket)
  const resolveSignUpRequest = useFundStore((s) => s.resolveSignUpRequest)
  const deleteSignUpRequest = useFundStore((s) => s.deleteSignUpRequest)
  const { toast } = useToast()

  // Approve dialog state
  const [approving, setApproving] = useState<FundRequest | null>(null)
  const [adminNote, setAdminNote] = useState('')
  // Reject dialog state
  const [rejecting, setRejecting] = useState<FundRequest | null>(null)
  const [rejectNote, setRejectNote] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  // FEATURE: ticket resolution dialog — the admin composes a REPLY that is
  // stored on the ticket and shown to the investor in their portal.
  const [resolvingTicket, setResolvingTicket] = useState<SupportTicket | null>(null)
  const [ticketReply, setTicketReply] = useState('')
  // ★ SPEC UPDATE — attachment viewer + delete confirmations
  const [viewingAttachment, setViewingAttachment] = useState<FundRequest | null>(null)
  const [deletingRequest, setDeletingRequest] = useState<FundRequest | null>(null)
  const [deletingTicket, setDeletingTicket] = useState<SupportTicket | null>(null)
  // ★ SPEC UPDATE — sign-up approve dialog (amount/date editable)
  const [approvingSignup, setApprovingSignup] = useState<SignUpRequest | null>(null)
  const [signupAmount, setSignupAmount] = useState('')
  const [signupDate, setSignupDate] = useState('')
  const [signupNote, setSignupNote] = useState('')
  const [rejectingSignup, setRejectingSignup] = useState<SignUpRequest | null>(null)
  const [rejectSignupNote, setRejectSignupNote] = useState('')
  const [deletingSignup, setDeletingSignup] = useState<SignUpRequest | null>(null)
  const [signupCreated, setSignupCreated] = useState<{ uid: string; temp: string } | null>(null)
  // ★ SPEC UPDATE (onboarding) — sign-up payment-proof viewer (image or PDF)
  const [viewingSignupProof, setViewingSignupProof] = useState<SignUpRequest | null>(null)

  // Scalar snapshot — a primitive selector keeps re-renders cheap and avoids
  // returning a freshly-built object from a Zustand selector.
  const navPerShare = useFundStore((s) => computeFundMetrics(s).navPerShare)

  const pending = useMemo(() => fundRequests.filter((r) => r.status === 'PENDING'), [fundRequests])
  const processed = useMemo(() => fundRequests.filter((r) => r.status !== 'PENDING'), [fundRequests])
  const openTickets = useMemo(() => supportTickets.filter((t) => t.status === 'OPEN'), [supportTickets])
  const doneTickets = useMemo(() => supportTickets.filter((t) => t.status === 'RESOLVED'), [supportTickets])
  const pendingSignups = useMemo(() => signUpRequests.filter((r) => r.status === 'PENDING'), [signUpRequests])
  const doneSignups = useMemo(() => signUpRequests.filter((r) => r.status !== 'PENDING'), [signUpRequests])

  // FEATURE: WhatsApp/Email contact options per ticket — the submit-time
  // snapshots win; live investor-record values fill in for legacy tickets.
  const ticketContacts = useMemo(() => {
    const m = new Map<string, { phone?: string; email?: string }>()
    for (const t of supportTickets) {
      const inv = investors.find((i) => i.id === t.investorId)
      m.set(t.id, {
        phone: t.investorPhone ?? inv?.phone,
        email: t.investorEmail ?? inv?.email,
      })
    }
    return m
  }, [supportTickets, investors])

  // Approve preview: exact pricing the store action will execute.
  const approvePreview = useMemo(() => {
    if (!approving) return null
    if (!(navPerShare > 0)) return null
    const shares = approving.amount / navPerShare
    if (approving.type === 'ADD_MONEY') {
      return { shares, gross: approving.amount, load: 0, fee: 0, net: approving.amount }
    }
    // Worst-case preview: the load applies only to lots inside the window; the
    // exact split is computed by the FIFO engine inside withdrawShares. The
    // flat NPR 10 transaction fee is then deducted from the proceeds.
    const load = Math.round(shares * navPerShare * 0.02 * 100) / 100
    const fee = WITHDRAWAL_TX_FEE
    return { shares, gross: approving.amount, load, fee, net: Math.round((approving.amount - load - fee) * 100) / 100 }
  }, [approving, navPerShare])

  function closeDialogs() {
    setApproving(null)
    setRejecting(null)
    setAdminNote('')
    setRejectNote('')
    setActionError(null)
  }

  function closeTicketDialog() {
    setResolvingTicket(null)
    setTicketReply('')
  }

  function confirmApprove() {
    if (!approving) return
    try {
      const resolved = resolveFundRequest(approving.id, 'APPROVED', adminNote)
      toast({
        title: 'Request approved',
        description:
          resolved.type === 'ADD_MONEY'
            ? `${rs(resolved.amount)} recorded for ${resolved.kgfUid} (Money History row created).`
            : `${resolved.kgfUid}'s withdrawal executed via FIFO — linked Money History row created.`,
      })
      closeDialogs()
    } catch (err) {
      // e.g. insufficient FIFO shares — the request stays PENDING.
      setActionError(err instanceof Error ? err.message : 'Approval failed.')
    }
  }

  function confirmReject() {
    if (!rejecting) return
    try {
      const resolved = resolveFundRequest(rejecting.id, 'REJECTED', rejectNote)
      toast({
        title: 'Request rejected',
        description: `${resolved.kgfUid} — ${rs(resolved.amount)} (${resolved.type === 'ADD_MONEY' ? 'add' : 'withdraw'}).`,
      })
      closeDialogs()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.')
    }
  }

  function confirmResolveTicket() {
    if (!resolvingTicket) return
    const res = resolveSupportTicket(resolvingTicket.id, ticketReply)
    if (res.ok) {
      toast({
        title: 'Ticket resolved',
        description: ticketReply.trim()
          ? 'Your reply is stored on the ticket and visible to the investor.'
          : 'The decision was recorded in the System Log.',
      })
    } else {
      toast({ title: 'Could not resolve', description: res.error, variant: 'destructive' })
    }
    closeTicketDialog()
  }

  /** WhatsApp deep link — Nepali numbers get the 977 country code. */
  function waHref(phone: string | undefined): string | null {
    const digits = String(phone ?? '').replace(/\D/g, '')
    if (!digits) return null
    return `https://wa.me/${digits.startsWith('977') ? digits : `977${digits}`}`
  }

  /** The WhatsApp + Email contact row rendered in the table and the dialog. */
  function contactButtons(t: SupportTicket) {
    const c = ticketContacts.get(t.id)
    const wa = waHref(c?.phone)
    const mail = c?.email ? `mailto:${c.email}?subject=${encodeURIComponent(`KGF Support — ${t.subject}`)}` : null
    if (!wa && !mail) return <span className="text-xs text-slate-500">—</span>
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {wa ? (
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            title={`WhatsApp ${c?.phone ?? ''}`}
            className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300 transition-colors hover:bg-emerald-500/25"
          >
            <MessageCircle className="h-3 w-3" /> WhatsApp
          </a>
        ) : null}
        {mail ? (
          <a
            href={mail}
            title={`Email ${c?.email ?? ''}`}
            className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold text-sky-300 transition-colors hover:bg-sky-500/25"
          >
            <Mail className="h-3 w-3" /> Email
          </a>
        ) : null}
      </div>
    )
  }

  const requestRow = (r: FundRequest) => (
    <TableRow key={r.id} className="border-white/5 hover:bg-white/5">
      <TableCell className="whitespace-nowrap text-xs tabular-nums text-slate-400">{fmtWhen(r.createdAt)}</TableCell>
      <TableCell>
        <p className="font-semibold text-slate-100">{r.investorName}</p>
        <p className="text-[11px] font-bold tracking-wider text-[#FDBA74]">{r.kgfUid}</p>
      </TableCell>
      <TableCell>
        <span
          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${
            r.type === 'ADD_MONEY' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
          }`}
        >
          {r.type === 'ADD_MONEY' ? <ArrowDownToLine className="h-3 w-3" /> : <ArrowUpFromLine className="h-3 w-3" />}
          {r.type === 'ADD_MONEY' ? 'ADD MONEY' : 'WITHDRAW'}
        </span>
      </TableCell>
      <TableCell className="text-right font-semibold tabular-nums text-slate-100">{rs(r.amount)}</TableCell>
      <TableCell className="max-w-[180px] truncate text-xs text-slate-400" title={r.note}>
        {r.note ?? '—'}
      </TableCell>
      <TableCell>
        {r.attachment ? (
          <button
            type="button"
            onClick={() => setViewingAttachment(r)}
            title={`View attachment: ${r.attachment.name}`}
            className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold text-sky-300 transition-colors hover:bg-sky-500/25"
          >
            <ImageIcon className="h-3 w-3" /> View proof
          </button>
        ) : (
          <span className="text-xs text-slate-500">—</span>
        )}
      </TableCell>
      <TableCell>
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${STATUS_STYLES[r.status]}`}>{r.status}</span>
        {r.status === 'APPROVED' && r.txnId ? (
          <p className="mt-0.5 text-[10px] text-slate-500">journal {r.txnId.slice(-6)}</p>
        ) : null}
      </TableCell>
      <TableCell className="max-w-[160px] truncate text-xs text-slate-400" title={r.adminNote}>
        {r.adminNote ?? '—'}
      </TableCell>
      <TableCell>
        {r.status === 'PENDING' ? (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              onClick={() => {
                setActionError(null)
                setAdminNote('')
                setApproving(r)
              }}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-500"
            >
              <Check className="mr-1 h-3.5 w-3.5" /> Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActionError(null)
                setRejectNote('')
                setRejecting(r)
              }}
              className="border-rose-500/40 bg-rose-500/10 font-bold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
            >
              <X className="mr-1 h-3.5 w-3.5" /> Reject
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500">{r.resolvedAt ? fmtWhen(r.resolvedAt) : '—'}</span>
            {/* ★ SPEC UPDATE — delete resolved/rejected requests from the inbox */}
            <button
              type="button"
              aria-label="Delete resolved request"
              onClick={() => setDeletingRequest(r)}
              className="rounded p-1.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </TableCell>
    </TableRow>
  )

  return (
    <div className="flex flex-col gap-4">
      <SectionCard
        title={`Fund Requests — ${pending.length} pending`}
        actions={
          <span className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
            <Inbox className="h-3.5 w-3.5" /> {openTickets.length} open ticket{openTickets.length === 1 ? '' : 's'}
          </span>
        }
      >
        <div className="kgf-scroll max-h-[46vh] overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">Requested</TableHead>
                <TableHead className="text-slate-300">Investor</TableHead>
                <TableHead className="text-slate-300">Type</TableHead>
                <TableHead className="text-right text-slate-300">Amount</TableHead>
                <TableHead className="text-slate-300">Investor note</TableHead>
                <TableHead className="text-slate-300">Attachment</TableHead>
                <TableHead className="text-slate-300">Status</TableHead>
                <TableHead className="text-slate-300">Admin note</TableHead>
                <TableHead className="text-slate-300">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fundRequests.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-slate-400">
                    No investor requests yet. Add/withdraw requests submitted from the investor
                    portal appear here for approval — nothing is ever processed instantly.
                  </TableCell>
                </TableRow>
              ) : (
                [...pending, ...processed].map(requestRow)
              )}
            </TableBody>
          </Table>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Approval prices the request at the CURRENT fund NAV/share ({navPerShare > 0 ? rs(navPerShare) : 'n/a'})
          the moment you confirm — a queued request is not a price lock. Withdrawals run through the
          FIFO engine: the 2% exit load applies only to lots inside the penalty window, the flat
          NPR 10 transaction fee is bank-debited separately, and the investor receives the net
          amount in hand. Resolved/rejected requests can be deleted (trash icon).
        </p>
      </SectionCard>

      {/* ★ SIGN-UP REQUESTS — approve adds the investor automatically */}
      <SectionCard
        title={`Sign-Up Requests — ${pendingSignups.length} pending`}
        actions={
          <span className="flex items-center gap-1.5 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-300">
            <UserPlus className="h-3.5 w-3.5" /> from the public registration form
          </span>
        }
      >
        <div className="kgf-scroll max-h-[40vh] overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">Submitted</TableHead>
                <TableHead className="text-slate-300">Name</TableHead>
                <TableHead className="text-slate-300">Email (login UID)</TableHead>
                <TableHead className="text-slate-300">Phone</TableHead>
                <TableHead className="text-right text-slate-300">Intended amount</TableHead>
                <TableHead className="text-slate-300">Agreement</TableHead>
                <TableHead className="text-slate-300">Payment proof</TableHead>
                <TableHead className="text-slate-300">Status</TableHead>
                <TableHead className="text-slate-300">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {signUpRequests.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-slate-400">
                    No sign-up requests yet. Submissions from the portal login screen&apos;s
                    &ldquo;Sign Up / Register&rdquo; onboarding form land here — approving one creates
                    the investor automatically (email = login UID, temp password issued).
                  </TableCell>
                </TableRow>
              ) : (
                [...pendingSignups, ...doneSignups].map((r) => (
                  <TableRow key={r.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="whitespace-nowrap text-xs tabular-nums text-slate-400">{fmtWhen(r.createdAt)}</TableCell>
                    <TableCell>
                      <p className="font-semibold text-slate-100">{r.name}</p>
                      {r.affiliation ? <p className="text-[11px] text-slate-500">{r.affiliation}</p> : null}
                    </TableCell>
                    <TableCell className="text-slate-300">{r.email}</TableCell>
                    <TableCell className="whitespace-nowrap text-slate-300">{r.phone ?? '—'}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-300">{r.intendedAmount ? rs(r.intendedAmount) : '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-slate-400">
                      {r.agreedAt ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300" title={`Investor Agreement accepted ${fmtWhen(r.agreedAt)}`}>
                          <Check className="h-3 w-3" /> {fmtWhen(r.agreedAt)}
                        </span>
                      ) : (
                        <span title="Submitted without an agreement timestamp">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {r.attachment ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setViewingSignupProof(r)}
                          className="h-7 border-sky-500/40 bg-sky-500/10 px-2 text-[11px] font-bold text-sky-300 hover:bg-sky-500/20 hover:text-sky-200"
                        >
                          <ImageIcon className="mr-1 h-3 w-3" /> View
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${SIGNUP_STATUS_STYLES[r.status]}`}>{r.status}</span>
                      {r.createdKgfUid ? <p className="mt-0.5 text-[10px] text-slate-500">added as {r.createdKgfUid}</p> : null}
                    </TableCell>
                    <TableCell>
                      {r.status === 'PENDING' ? (
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            onClick={() => {
                              setSignupAmount(r.intendedAmount ? String(r.intendedAmount) : '')
                              setSignupDate(new Date().toISOString().slice(0, 10))
                              setSignupNote('')
                              setApprovingSignup(r)
                            }}
                            className="bg-emerald-600 font-bold text-white hover:bg-emerald-500"
                          >
                            <Check className="mr-1 h-3.5 w-3.5" /> Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRejectSignupNote('')
                              setRejectingSignup(r)
                            }}
                            className="border-rose-500/40 bg-rose-500/10 font-bold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
                          >
                            <X className="mr-1 h-3.5 w-3.5" /> Reject
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-slate-500">{r.resolvedAt ? fmtWhen(r.resolvedAt) : '—'}</span>
                          <button
                            type="button"
                            aria-label="Delete sign-up request"
                            onClick={() => setDeletingSignup(r)}
                            className="rounded p-1.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </SectionCard>

      <SectionCard title={`Support Tickets — ${openTickets.length} open`}>
        <div className="kgf-scroll max-h-[40vh] overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[#0d2c4d]">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">Submitted</TableHead>
                <TableHead className="text-slate-300">Investor</TableHead>
                <TableHead className="text-slate-300">Subject</TableHead>
                <TableHead className="text-slate-300">Message</TableHead>
                <TableHead className="text-slate-300">Contact (WhatsApp / Email)</TableHead>
                <TableHead className="text-slate-300">Status</TableHead>
                <TableHead className="text-slate-300">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {supportTickets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-slate-400">
                    No support tickets yet. Tickets opened from the investor portal&apos;s Support
                    section land here.
                  </TableCell>
                </TableRow>
              ) : (
                [...openTickets, ...doneTickets].map((t) => (
                  <TableRow key={t.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="whitespace-nowrap text-xs tabular-nums text-slate-400">{fmtWhen(t.createdAt)}</TableCell>
                    <TableCell>
                      <p className="font-semibold text-slate-100">{t.investorName}</p>
                      <p className="text-[11px] font-bold tracking-wider text-[#FDBA74]">{t.kgfUid}</p>
                    </TableCell>
                    <TableCell className="font-semibold text-slate-100">{t.subject}</TableCell>
                    <TableCell className="max-w-[260px] text-xs text-slate-400">
                      <span className="block truncate" title={t.message}>
                        {t.message}
                      </span>
                      {t.status === 'RESOLVED' && t.adminReply ? (
                        <span
                          className="mt-1 block truncate text-[11px] font-medium text-emerald-300"
                          title={t.adminReply}
                        >
                          ↩ {t.adminReply}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>{contactButtons(t)}</TableCell>
                    <TableCell>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          t.status === 'OPEN' ? 'bg-sky-500/15 text-sky-300' : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {t.status}
                      </span>
                    </TableCell>
                    <TableCell>
                      {t.status === 'OPEN' ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setTicketReply('')
                            setResolvingTicket(t)
                          }}
                          className="bg-emerald-600 font-bold text-white hover:bg-emerald-500"
                        >
                          <Check className="mr-1 h-3.5 w-3.5" /> Resolve
                        </Button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-slate-500">{t.resolvedAt ? fmtWhen(t.resolvedAt) : '—'}</span>
                          {/* ★ SPEC UPDATE — delete resolved tickets from the inbox */}
                          <button
                            type="button"
                            aria-label="Delete resolved ticket"
                            onClick={() => setDeletingTicket(t)}
                            className="rounded p-1.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          Every ticket carries the investor&apos;s WhatsApp and Email contact options (snapshotted
          when the ticket was raised). Resolving a ticket lets you compose a reply that the investor
          sees directly in their portal. Resolved tickets can be deleted (trash icon).
        </p>
      </SectionCard>

      {/* Approve dialog — shows the exact pricing before the admin commits */}
      <Dialog open={approving !== null} onOpenChange={(o) => (!o ? closeDialogs() : undefined)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {approving?.type === 'ADD_MONEY' ? 'Approve add-money request' : 'Approve withdrawal request'}
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              {approving
                ? `${approving.kgfUid} (${approving.investorName}) requested ${rs(approving.amount)} ${approving.type === 'ADD_MONEY' ? 'added to' : 'withdrawn from'} the fund.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {approving && approvePreview ? (
            <div className="space-y-2 rounded-lg border border-white/10 bg-white/5 p-3 text-sm">
              <p className="flex justify-between text-slate-300">
                <span>NAV / share now</span>
                <span className="font-bold tabular-nums text-white">{rs(navPerShare)}</span>
              </p>
              <p className="flex justify-between text-slate-300">
                <span>Shares {approving.type === 'ADD_MONEY' ? 'issued' : 'redeemed'}</span>
                <span className="font-bold tabular-nums text-white">
                  {approvePreview.shares.toLocaleString('en-US', { maximumFractionDigits: 3 })}
                </span>
              </p>
              <p className="flex justify-between text-slate-300">
                <span>{approving.type === 'ADD_MONEY' ? 'Cash in' : 'Gross value'}</span>
                <span className="font-bold tabular-nums text-white">{rs(approvePreview.gross)}</span>
              </p>
              {approving.type === 'WITHDRAW_MONEY' ? (
                <>
                  <p className="flex justify-between text-slate-300">
                    <span>Exit load (worst case, 2%)</span>
                    <span className="font-bold tabular-nums text-amber-300">− {rs(approvePreview.load)}</span>
                  </p>
                  <p className="flex justify-between text-slate-300">
                    <span>Flat NPR 10 transaction fee</span>
                    <span className="font-bold tabular-nums text-amber-300">− {rs(approvePreview.fee)}</span>
                  </p>
                  <p className="flex justify-between border-t border-white/10 pt-2 text-slate-200">
                    <span>Est. net payable to the investor</span>
                    <span className="font-bold tabular-nums text-emerald-300">{rs(approvePreview.net)}</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    The exact load follows the FIFO lot split on confirmation (only lots inside the
                    penalty window are charged). On approval the bank ledger is debited
                    automatically: net payout + the NPR 10 fee (exit load retained).
                  </p>
                </>
              ) : null}
            </div>
          ) : null}
          {approving && !approvePreview ? (
            <p className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
              Fund NAV/share is not available right now — approval would fail. Set Portfolio Value /
              accounts first.
            </p>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="appr-note" className="text-slate-200">
              Admin note (recorded on the request)
            </Label>
            <Input
              id="appr-note"
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              placeholder="e.g. Bank transfer verified"
              className="border-white/15 bg-white/5 text-white"
            />
          </div>
          {actionError ? (
            <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
              {actionError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={closeDialogs}
              className="text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={confirmApprove}
              disabled={!approvePreview}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-500"
            >
              Confirm Approval
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject dialog */}
      <Dialog open={rejecting !== null} onOpenChange={(o) => (!o ? closeDialogs() : undefined)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject request</DialogTitle>
            <DialogDescription className="text-slate-400">
              {rejecting
                ? `${rejecting.kgfUid}'s ${rejecting.type === 'ADD_MONEY' ? 'add' : 'withdraw'}-money request of ${rs(rejecting.amount)} will be marked REJECTED. The fund is untouched.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="rej-note" className="text-slate-200">
              Reason shown to the investor (optional)
            </Label>
            <Input
              id="rej-note"
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="e.g. Insufficient verified balance"
              className="border-white/15 bg-white/5 text-white"
            />
          </div>
          {actionError ? (
            <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
              {actionError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={closeDialogs}
              className="text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Cancel
            </Button>
            <Button type="button" onClick={confirmReject} className="bg-rose-600 font-bold text-white hover:bg-rose-500">
              Reject Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resolve dialog — compose the admin reply, then mark RESOLVED */}
      <Dialog open={resolvingTicket !== null} onOpenChange={(o) => (!o ? closeTicketDialog() : undefined)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Resolve ticket &amp; send reply</DialogTitle>
            <DialogDescription className="text-slate-400">
              {resolvingTicket
                ? `${resolvingTicket.kgfUid} (${resolvingTicket.investorName}) — "${resolvingTicket.subject}"`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {resolvingTicket ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-white/10 bg-white/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Investor message</p>
                <p className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                  {resolvingTicket.message}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-white/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Contact the investor
                </p>
                <div className="mt-2">{contactButtons(resolvingTicket)}</div>
                {ticketContacts.get(resolvingTicket.id)?.phone || ticketContacts.get(resolvingTicket.id)?.email ? (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {ticketContacts.get(resolvingTicket.id)?.phone ? `WhatsApp: ${ticketContacts.get(resolvingTicket.id)?.phone}` : ''}
                    {ticketContacts.get(resolvingTicket.id)?.phone && ticketContacts.get(resolvingTicket.id)?.email ? ' · ' : ''}
                    {ticketContacts.get(resolvingTicket.id)?.email ? `Email: ${ticketContacts.get(resolvingTicket.id)?.email}` : ''}
                  </p>
                ) : (
                  <p className="mt-1.5 text-[11px] text-slate-500">No contact details on this investor&apos;s record.</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ticket-reply" className="text-slate-200">
                  Your reply (shown to the investor in their portal)
                </Label>
                <Textarea
                  id="ticket-reply"
                  value={ticketReply}
                  onChange={(e) => setTicketReply(e.target.value)}
                  placeholder="e.g. Your statement has been emailed to you — exit load was applied only to the June lot."
                  rows={4}
                  className="border-white/15 bg-white/5 text-white"
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={closeTicketDialog}
              className="text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={confirmResolveTicket}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-500"
            >
              <Check className="mr-1.5 h-3.5 w-3.5" /> Resolve Ticket
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ★ SPEC UPDATE — attachment viewer (payment proof / wallet QR) */}
      <Dialog open={viewingAttachment !== null} onOpenChange={(o) => !o && setViewingAttachment(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Attached payment proof</DialogTitle>
            <DialogDescription className="text-slate-400">
              {viewingAttachment
                ? `${viewingAttachment.kgfUid} (${viewingAttachment.investorName}) — ${viewingAttachment.type === 'ADD_MONEY' ? 'deposit receipt' : 'withdrawal wallet/bank QR'} — ${viewingAttachment.attachment?.name ?? ''}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {viewingAttachment?.attachment ? (
            <div className="max-h-[60vh] overflow-auto rounded-lg border border-white/10 bg-white p-2">
              { }
              <img
                src={viewingAttachment.attachment.dataUrl}
                alt={viewingAttachment.attachment.name}
                className="mx-auto max-h-[55vh] w-auto max-w-full rounded"
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setViewingAttachment(null)} className="w-full">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ★ SPEC UPDATE — delete confirmations (resolved tickets/requests) */}
      <Dialog open={deletingRequest !== null} onOpenChange={(o) => !o && setDeletingRequest(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this resolved request?</DialogTitle>
            <DialogDescription className="text-slate-400">
              {deletingRequest
                ? `${deletingRequest.kgfUid} — ${deletingRequest.type === 'ADD_MONEY' ? 'ADD' : 'WITHDRAW'} ${rs(deletingRequest.amount)} (${deletingRequest.status}). It will be removed from the inbox permanently; the System Log keeps the record.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeletingRequest(null)} className="text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (deletingRequest) {
                  const res = deleteFundRequest(deletingRequest.id)
                  if (res.ok) toast({ title: 'Request deleted', description: 'The resolved request left the inbox.' })
                  else toast({ title: 'Could not delete', description: res.error, variant: 'destructive' })
                }
                setDeletingRequest(null)
              }}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deletingTicket !== null} onOpenChange={(o) => !o && setDeletingTicket(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this resolved ticket?</DialogTitle>
            <DialogDescription className="text-slate-400">
              {deletingTicket
                ? `"${deletingTicket.subject}" (${deletingTicket.kgfUid}). It will be removed from the inbox permanently; the System Log keeps the record.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeletingTicket(null)} className="text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (deletingTicket) {
                  const res = deleteSupportTicket(deletingTicket.id)
                  if (res.ok) toast({ title: 'Ticket deleted', description: 'The resolved ticket left the inbox.' })
                  else toast({ title: 'Could not delete', description: res.error, variant: 'destructive' })
                }
                setDeletingTicket(null)
              }}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ★ SPEC UPDATE (onboarding) — sign-up payment-proof viewer (image/PDF) */}
      <SignupProofViewer request={viewingSignupProof} onClose={() => setViewingSignupProof(null)} />

      {/* ★ SPEC UPDATE — sign-up approve dialog (amount/date editable) */}
      <Dialog open={approvingSignup !== null} onOpenChange={(o) => !o && setApprovingSignup(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Approve sign-up request</DialogTitle>
            <DialogDescription className="text-slate-400">
              {approvingSignup
                ? `${approvingSignup.name} <${approvingSignup.email}> will be added to Investor Data automatically — the email becomes their permanent login UID and a temp password is issued.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-slate-200">Initial investment (Rs)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={signupAmount}
                  onChange={(e) => setSignupAmount(e.target.value)}
                  placeholder="0 = record only, no cash"
                  className="border-white/15 bg-white/5 text-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-slate-200">Entry date</Label>
                <Input
                  type="date"
                  value={signupDate}
                  onChange={(e) => setSignupDate(e.target.value)}
                  className="border-white/15 bg-white/5 text-white"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-slate-200">Admin note (optional)</Label>
              <Input value={signupNote} onChange={(e) => setSignupNote(e.target.value)} className="border-white/15 bg-white/5 text-white" />
            </div>
            {/* ★ SPEC UPDATE (onboarding) — agreement + payment proof context */}
            {approvingSignup?.agreedAt ? (
              <p className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                <Check className="mr-1 inline h-3 w-3" />
                Investor Agreement accepted {fmtWhen(approvingSignup.agreedAt)} (onboarding Step 2).
              </p>
            ) : null}
            {approvingSignup?.attachment ? (
              <div className="rounded-md border border-sky-500/25 bg-sky-500/10 px-3 py-2">
                <p className="mb-1.5 flex items-center justify-between gap-2 text-xs text-sky-200">
                  <span className="min-w-0 truncate font-bold">Payment proof: {approvingSignup.attachment.name}</span>
                  <button
                    type="button"
                    onClick={() => setViewingSignupProof(approvingSignup)}
                    className="shrink-0 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold text-sky-300 hover:bg-sky-500/20"
                  >
                    View larger
                  </button>
                </p>
                {isImageProof(approvingSignup.attachment.dataUrl) ? (
                  <img
                    src={approvingSignup.attachment.dataUrl}
                    alt={approvingSignup.attachment.name}
                    className="max-h-40 w-auto rounded border border-white/10"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => openDataUrlPdf(approvingSignup.attachment!.dataUrl, approvingSignup!.attachment!.name)}
                    className="flex items-center gap-1.5 text-[11px] font-bold text-sky-300 hover:text-sky-200"
                  >
                    <FileText className="h-3.5 w-3.5" /> Open PDF in a new tab
                  </button>
                )}
              </div>
            ) : null}
            <p className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              The cash (if any) is credited to the Bank ledger automatically and shares are issued at
              the current fund NAV/share (or enter a Manual Entry NAV when the NAV is unavailable).
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setApprovingSignup(null)} className="text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!approvingSignup) return
                const res = resolveSignUpRequest(approvingSignup.id, 'APPROVED', {
                  adminNote: signupNote,
                  investmentAmount: signupAmount.trim() !== '' ? Number(signupAmount) : undefined,
                  entryDate: signupDate || undefined,
                })
                if (res.ok && res.tempPassword && res.investor) {
                  setSignupCreated({ uid: res.investor.kgfUid, temp: res.tempPassword })
                  toast({ title: 'Sign-up approved', description: `${res.investor.kgfUid} (${res.investor.name}) was added to Investor Data.` })
                } else {
                  toast({ title: 'Could not approve', description: res.error, variant: 'destructive' })
                }
                setApprovingSignup(null)
              }}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-500"
            >
              <Check className="mr-1.5 h-3.5 w-3.5" /> Approve &amp; Add Investor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sign-up reject dialog */}
      <Dialog open={rejectingSignup !== null} onOpenChange={(o) => !o && setRejectingSignup(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject sign-up request</DialogTitle>
            <DialogDescription className="text-slate-400">
              {rejectingSignup
                ? `${rejectingSignup.name} <${rejectingSignup.email}> — the fund stays untouched.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className="text-slate-200">Admin note (optional)</Label>
            <Input value={rejectSignupNote} onChange={(e) => setRejectSignupNote(e.target.value)} className="border-white/15 bg-white/5 text-white" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejectingSignup(null)} className="text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (rejectingSignup) {
                  const res = resolveSignUpRequest(rejectingSignup.id, 'REJECTED', { adminNote: rejectSignupNote })
                  if (res.ok) toast({ title: 'Sign-up rejected' })
                  else toast({ title: 'Could not reject', description: res.error, variant: 'destructive' })
                }
                setRejectingSignup(null)
              }}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
            >
              Reject Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sign-up delete confirm */}
      <Dialog open={deletingSignup !== null} onOpenChange={(o) => !o && setDeletingSignup(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this sign-up request?</DialogTitle>
            <DialogDescription className="text-slate-400">
              {deletingSignup
                ? `${deletingSignup.name} <${deletingSignup.email}> (${deletingSignup.status}). Removed from the inbox permanently; the System Log keeps the record.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeletingSignup(null)} className="text-slate-300 hover:bg-white/10 hover:text-white">
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (deletingSignup) {
                  const res = deleteSignUpRequest(deletingSignup.id)
                  if (res.ok) toast({ title: 'Sign-up request deleted' })
                  else toast({ title: 'Could not delete', description: res.error, variant: 'destructive' })
                }
                setDeletingSignup(null)
              }}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500"
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sign-up approval — temp password reveal */}
      <Dialog open={signupCreated != null} onOpenChange={(o) => !o && setSignupCreated(null)}>
        <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Investor created — {signupCreated?.uid}</DialogTitle>
            <DialogDescription className="text-slate-400">
              Login UID: the approved email. Random temporary password — the investor must change it
              at first login.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-[#F97316]/40 bg-[#F97316]/10 px-4 py-3 text-center">
            <p className="font-mono text-2xl font-bold tracking-widest text-[#FDBA74]">{signupCreated?.temp}</p>
          </div>
          <DialogFooter>
            <Button
              className="w-full bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
              onClick={() => {
                if (signupCreated) navigator.clipboard?.writeText(signupCreated.temp).catch(() => {})
                toast({ title: 'Copied', description: 'Temporary password copied to clipboard.' })
              }}
            >
              Copy Password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ★ SPEC UPDATE (onboarding) — sign-up PAYMENT PROOF viewer. Images render
// inline; PDFs decode into a short-lived blob: URL (data: URLs are blocked
// as iframe/top-level targets) and embed in an iframe with an "open in a new
// tab" fallback.
// ---------------------------------------------------------------------------

function SignupProofViewer({ request, onClose }: { request: SignUpRequest | null; onClose: () => void }) {
  const attachment = request?.attachment
  const isPdf = attachment ? !isImageProof(attachment.dataUrl) : false
  const [decoded, setDecoded] = useState<{ url: string; failed: false } | { url: null; failed: true } | null>(null)
  const blobUrl = decoded && !decoded.failed ? decoded.url : null

  // Decode the PDF data-URL into a blob: URL (data: URLs are blocked as
  // iframe/top-level targets). Async so the effect never cascades renders;
  // the URL is revoked when the dialog closes or the attachment changes.
  useEffect(() => {
    if (!attachment || !isPdf) return
    let cancelled = false
    let url: string | null = null
    Promise.resolve().then(() => {
      if (cancelled) return
      url = dataUrlToBlobUrl(attachment.dataUrl)
      setDecoded(url ? { url, failed: false } : { url: null, failed: true })
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [attachment, isPdf])

  return (
    <Dialog open={request !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-white/10 bg-[#0F3054] text-white sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Onboarding payment proof</DialogTitle>
          <DialogDescription className="text-slate-400">
            {request ? `${request.name} <${request.email}> — ${attachment?.name ?? ''}` : ''}
          </DialogDescription>
        </DialogHeader>
        {attachment && !isPdf ? (
          <div className="max-h-[60vh] overflow-auto rounded-lg border border-white/10 bg-white p-2">
            <img src={attachment.dataUrl} alt={attachment.name} className="mx-auto max-h-[55vh] w-auto max-w-full rounded" />
          </div>
        ) : null}
        {attachment && isPdf ? (
          blobUrl ? (
            <div className="overflow-hidden rounded-lg border border-white/10 bg-white">
              <iframe src={blobUrl} title={attachment.name} className="h-[55vh] w-full" />
            </div>
          ) : (
            <p className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
              The PDF could not be previewed — try opening it in a new tab.
            </p>
          )
        ) : null}
        <DialogFooter>
          {attachment && isPdf ? (
            <Button
              variant="secondary"
              onClick={() => openDataUrlPdf(attachment.dataUrl, attachment.name)}
              className="mr-auto"
            >
              <FileText className="mr-1.5 h-3.5 w-3.5" /> Open in new tab
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose} className="w-full sm:w-auto">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
