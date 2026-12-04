'use client'

// ============================================================================
// Investor Portal — STEP 6 "Support & Official Socials".
// Left card: support-ticket form (queues an OPEN ticket for the admins, with
// the investor's own ticket history — including the admin's reply once a
// ticket is RESOLVED).
// Right card: the OFFICIAL KGF social accounts, managed dynamically by the
// admins (Dashboard → Social Media Management). The list is read straight
// from the store's socialLinks — there is no hardcoded copy here anymore.
// ============================================================================

import { useMemo, useState } from 'react'
import { LifeBuoy, Reply } from 'lucide-react'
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
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { SocialIcon, useHydrated } from '@/components/kgf/shared'
import type { SupportTicket } from '@/lib/types'

function fmtWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function SupportSocialsPanel({ investorId }: { investorId: string }) {
  useHydrated()
  const submitSupportTicket = useFundStore((s) => s.submitSupportTicket)
  const allTickets = useFundStore((s) => s.supportTickets)
  const socialLinks = useFundStore((s) => s.socialLinks)
  const { toast } = useToast()

  const [open, setOpen] = useState(false)
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)

  const myTickets = useMemo(
    () => allTickets.filter((t) => t.investorId === investorId),
    [allTickets, investorId]
  )
  const openCount = myTickets.filter((t) => t.status === 'OPEN').length

  function closeDialog() {
    setOpen(false)
    setSubject('')
    setMessage('')
    setError(null)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      const ticket = submitSupportTicket({ investorId, subject, message })
      toast({ title: 'Ticket sent to the admins', description: `#${ticket.id.slice(-5)} — "${ticket.subject}"` })
      closeDialog()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the ticket.')
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* ---- Support tickets ---- */}
      <section className="kgf-panel p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-slate-200">Support</h2>
            <p className="mt-1 text-xs text-slate-400">
              Questions about a redemption or a statement? Open a ticket for the KGF admins.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => setOpen(true)}
            className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
          >
            <LifeBuoy className="mr-1.5 h-3.5 w-3.5" /> Open a Ticket
          </Button>
        </div>

        {myTickets.length === 0 ? (
          <p className="text-sm text-slate-400">No tickets yet. Anything you send lands directly with the fund administrators.</p>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              My tickets {openCount > 0 ? `— ${openCount} awaiting a reply` : ''}
            </p>
            <div className="kgf-scroll max-h-56 space-y-2 overflow-y-auto pr-1">
              {myTickets.map((t: SupportTicket) => (
                <div key={t.id} className="rounded-md border border-white/10 bg-white/5 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-slate-100" title={t.subject}>
                      {t.subject}
                    </p>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        t.status === 'OPEN' ? 'bg-sky-500/15 text-sky-300' : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-400" title={t.message}>
                    {t.message}
                  </p>
                  {/* FEATURE: the admin's composed reply, stored at resolve time */}
                  {t.status === 'RESOLVED' && t.adminReply ? (
                    <div className="mt-2 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2">
                      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                        <Reply className="h-3 w-3" /> Admin reply{t.replyAt ? ` · ${fmtWhen(t.replyAt)}` : ''}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-emerald-100">
                        {t.adminReply}
                      </p>
                    </div>
                  ) : null}
                  <p className="mt-1 text-[10px] text-slate-500">{fmtWhen(t.createdAt)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <Dialog open={open} onOpenChange={(o) => (!o ? closeDialog() : undefined)}>
          <DialogContent className="kgf-dialog border-white/10 bg-[#0F3054] text-white sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Open a support ticket</DialogTitle>
              <DialogDescription className="text-slate-400">
                Describe your issue — the KGF administrators will get back to you through the
                contact details on your investor record.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="tkt-subject" className="text-slate-200">
                  Subject
                </Label>
                <Input
                  id="tkt-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Statement for Baishakh"
                  className="border-white/15 bg-white/5 text-white"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tkt-message" className="text-slate-200">
                  Message
                </Label>
                <Textarea
                  id="tkt-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe your question or issue…"
                  rows={4}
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
                <Button type="submit" className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
                  Send Ticket
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </section>

      {/* ---- Official socials (admin-managed via the Dashboard control panel) ---- */}
      <section className="kgf-panel p-4 sm:p-5">
        <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-slate-200">
          Official KGF Socials
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          The only official KGF FY 83/84 channels — maintained by the team, never by investors.
        </p>
        {socialLinks.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            The administrators have not published any official links yet.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {socialLinks.map((s) => (
              <a
                key={s.id}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (!s.url || s.url === '#') e.preventDefault()
                }}
                className="flex items-center gap-2.5 rounded-md border border-white/10 bg-white/5 px-3 py-2 transition-colors hover:bg-white/10"
                title="The KGF team publishes the official link here"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#F97316]/15 text-[#FDBA74]">
                  <SocialIcon platform={s.platform} className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-slate-100">{s.platform}</span>
                  <span className="block truncate text-[11px] text-slate-400">{s.handle || s.url}</span>
                </span>
              </a>
            ))}
          </div>
        )}
        <p className="mt-3 text-[11px] text-slate-500">
          Beware of impersonators: KGF staff will never ask for your password. The administrators
          publish the final URLs on these cards.
        </p>
      </section>
    </div>
  )
}
