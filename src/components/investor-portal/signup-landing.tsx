'use client'

// ============================================================================
// Investor Portal — ★ SPEC UPDATE: PUBLIC SIGN-UP LANDING SECTIONS.
// Rendered beneath the login card on the sign-up screen. EVERY piece of
// content below is admin-managed and persisted in the shared fund state:
//   • About KGF           — static fund introduction (requirement 1 copy)
//   • Contact KGF         — settings.kgfContactNumber (admin input field)
//   • Learn More          — settings.prospectusPdf (admin PDF upload)
//   • KGF Management Team — teamMembers[] (admin add/edit/remove)
// ============================================================================

import { BookOpen, Link2, Mail, Phone, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFundStore } from '@/lib/store'
import { useHydrated } from '@/components/kgf/shared'
import { ABOUT_KGF_TEXT, openDataUrlPdf } from '@/lib/onboarding'
import type { TeamMember } from '@/lib/types'

/** Shared panel chrome — matches the portal's dark navy card look. */
function LandingPanel({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="w-full rounded-xl border border-white/10 bg-[#0F3054]/80 p-5 shadow-xl shadow-black/30 backdrop-blur sm:p-6">
      <h2 className="mb-3 text-base font-extrabold uppercase tracking-[0.16em] text-white">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** The About KGF copy — fixed fund introduction, shown prominently. */
export function AboutKgfSection() {
  return (
    <LandingPanel title="About KGF">
      <p className="text-sm leading-relaxed text-slate-300">{ABOUT_KGF_TEXT}</p>
    </LandingPanel>
  )
}

/** Contact KGF — the admin-managed contact number (tel: link when numeric). */
export function ContactKgfSection() {
  useHydrated()
  const contact = useFundStore((s) => s.settings.kgfContactNumber)
  const digits = contact.replace(/[^\d+]/g, '')
  return (
    <LandingPanel title="Contact KGF">
      {contact ? (
        <a
          href={`tel:${digits}`}
          className="flex w-fit items-center gap-2.5 rounded-lg border border-[#F97316]/30 bg-[#F97316]/10 px-4 py-2.5 font-bold text-[#FDBA74] transition-colors hover:bg-[#F97316]/20"
        >
          <Phone className="h-4 w-4" />
          <span className="tabular-nums">{contact}</span>
          <span className="text-[11px] font-medium uppercase tracking-wider text-orange-200/80">
            call / message
          </span>
        </a>
      ) : (
        <p className="text-sm text-slate-400">
          The official KGF contact number will be published here by the administrators.
        </p>
      )}
    </LandingPanel>
  )
}

/** Learn More — opens/downloads the uploaded Prospectus PDF. */
export function LearnMoreSection() {
  useHydrated()
  const prospectus = useFundStore((s) => s.settings.prospectusPdf)
  return (
    <LandingPanel title="Learn More">
      {prospectus ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#F97316]/15 text-[#FDBA74]">
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-100">{prospectus.name}</p>
              <p className="text-[11px] text-slate-400">
                Official KGF Prospectus — opens in a new tab
              </p>
            </div>
          </div>
          <Button
            type="button"
            onClick={() => openDataUrlPdf(prospectus.dataUrl, prospectus.name)}
            className="bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
          >
            <BookOpen className="mr-1.5 h-4 w-4" /> Learn More
          </Button>
        </div>
      ) : (
        <p className="text-sm text-slate-400">
          The official KGF Prospectus (PDF) will be available here once the administrators publish it.
        </p>
      )}
    </LandingPanel>
  )
}

/** Social/contact chip for a team member — link when the handle is a URL/mail. */
function MemberSocial({ social }: { social: string }) {
  const href = /^(https?:\/\/|mailto:|tel:)/i.test(social.trim())
    ? social.trim()
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(social.trim())
      ? `mailto:${social.trim()}`
      : null
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition-colors hover:bg-white/10 hover:text-sky-200"
      >
        <Link2 className="h-3 w-3 shrink-0" />
        <span className="truncate">{social}</span>
      </a>
    )
  }
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
      <Mail className="h-3 w-3 shrink-0" />
      <span className="truncate">{social}</span>
    </span>
  )
}

function MemberCard({ member }: { member: TeamMember }) {
  const initials = member.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-white/10 bg-white/5 p-4 sm:flex-row sm:items-start">
      {member.photo ? (
        <img
          src={member.photo.dataUrl}
          alt={member.name}
          className="h-20 w-20 shrink-0 rounded-lg border border-white/15 object-cover"
        />
      ) : (
        <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-[#F97316]/15 text-xl font-black text-[#FDBA74]">
          {initials || <UserRound className="h-6 w-6" />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-white">{member.name}</p>
        <p className="text-xs font-bold uppercase tracking-wider text-[#FDBA74]">{member.position}</p>
        {member.description ? (
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{member.description}</p>
        ) : null}
        {member.social ? <div className="mt-2"><MemberSocial social={member.social} /></div> : null}
      </div>
    </article>
  )
}

/** KGF Management Team — admin CRUD showcase (photo/name/position/desc/social). */
export function TeamSection() {
  useHydrated()
  const teamMembers = useFundStore((s) => s.teamMembers)
  return (
    <LandingPanel title="KGF Management Team">
      {teamMembers.length === 0 ? (
        <p className="text-sm text-slate-400">
          The KGF Management Team roster will be published here by the administrators.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {teamMembers.map((m) => (
            <MemberCard key={m.id} member={m} />
          ))}
        </div>
      )}
    </LandingPanel>
  )
}
