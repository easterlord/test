'use client'

// ============================================================================
// KGF FY 83/84 — Shared UI primitives
// ============================================================================

import { useSyncExternalStore } from 'react'
import {
  Facebook,
  Globe,
  Instagram,
  Linkedin,
  Mail,
  MessageCircle,
  Send,
  Twitter,
  Youtube,
} from 'lucide-react'
import { cn } from '@/lib/utils'

const emptySubscribe = () => () => {}

/**
 * Avoids SSR/localStorage hydration mismatches for the persisted stores.
 * Returns `false` during SSR/hydration pass and `true` on the client —
 * without any setState-in-effect cascades.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
}

/**
 * The strict dashboard card: solid white header (black text) + solid bright
 * orange body (centered value).
 *
 * SPEC UPDATE — hierarchy: `variant="primary"` cards get the visual spotlight
 * (bigger type, more padding, orange ring). `variant="compact"` (default) is
 * noticeably smaller. Only NAV/Share, Fund ROI, Alpha and Remaining
 * Investable Funds use the primary variant.
 */
export function KpiCard({
  label,
  value,
  sub,
  className,
  variant = 'compact',
}: {
  label: string
  value: string
  sub?: string
  className?: string
  variant?: 'primary' | 'compact'
}) {
  const primary = variant === 'primary'
  return (
    <div
      className={cn(
        'kgf-kpi overflow-hidden rounded-lg border border-white/10 shadow-lg shadow-black/20',
        primary && 'border-[#FDBA74]/50 ring-2 ring-[#F97316]/60 shadow-[0_0_28px_-8px_rgba(249,115,22,0.55)]',
        className
      )}
    >
      <div className={cn('bg-white px-3 text-center', primary ? 'py-2.5' : 'py-1.5')}>
        <p
          className={cn(
            'font-bold uppercase text-black',
            primary ? 'text-xs tracking-[0.14em]' : 'text-[10px] tracking-[0.12em]'
          )}
        >
          {label}
        </p>
      </div>
      <div className={cn('bg-[#F97316] px-3 text-center', primary ? 'py-5 sm:py-6' : 'py-2.5')}>
        <p
          className={cn(
            'font-bold tabular-nums text-white drop-shadow-sm',
            primary ? 'text-2xl sm:text-3xl' : 'text-base sm:text-lg'
          )}
        >
          {value}
        </p>
        {sub ? (
          <p className={cn('mt-1 font-medium text-orange-100', primary ? 'text-xs' : 'text-[10px]')}>
            {sub}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** Top banner — reads exactly "KGF FY 83/84 DASHBOARD". */
export function KgfBanner({
  title = 'KGF FY 83/84 DASHBOARD',
  subtitle,
  right,
}: {
  title?: string
  subtitle?: string
  right?: React.ReactNode
}) {
  return (
    <div className="kgf-banner overflow-hidden rounded-lg border border-white/10 bg-gradient-to-r from-[#0d2c4d] via-[#123a63] to-[#0d2c4d] shadow-lg shadow-black/20">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#F97316] text-[11px] font-black tracking-wide text-white shadow-md">
            KGF
          </div>
          <div>
            <h1 className="text-base font-extrabold uppercase tracking-[0.18em] text-white sm:text-lg">
              {title}
            </h1>
            {subtitle ? <p className="text-xs text-slate-300">{subtitle}</p> : null}
          </div>
        </div>
        {right ? <div className="flex items-center gap-2">{right}</div> : null}
      </div>
    </div>
  )
}

export function StatChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-white/10 bg-white/5 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="text-sm font-bold tabular-nums text-white">{value}</p>
    </div>
  )
}

export function SectionCard({
  title,
  actions,
  children,
  className,
}: {
  title: string
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn('kgf-panel p-4 sm:p-5', className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-slate-200">{title}</h2>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  )
}

/** Green/red value for P/L. */
export function PlValue({ value, children }: { value: number; children: string }) {
  return (
    <span
      className={cn(
        'font-semibold tabular-nums',
        value > 0.005 ? 'text-emerald-400' : value < -0.005 ? 'text-rose-400' : 'text-slate-300'
      )}
    >
      {children}
    </span>
  )
}

/**
 * FEATURE (social media management) — one icon per platform, shared by the
 * admin's Social Media manager and the portal's "Official KGF Socials" card.
 * The platform label is free text, so matching is keyword-based and always
 * falls back to a neutral globe. Rendered as direct JSX branches (never a
 * dynamically-resolved component) to keep React state stable.
 */
export function SocialIcon({ platform, className }: { platform: string; className?: string }) {
  const p = String(platform ?? '').toLowerCase()
  if (p.includes('facebook') || p.includes('fb')) return <Facebook className={className} />
  if (p.includes('instagram')) return <Instagram className={className} />
  if (p.includes('twitter') || p.includes('x /') || p.includes('x/twitter')) return <Twitter className={className} />
  if (p.includes('telegram') || p.includes('tg')) return <Send className={className} />
  if (p.includes('whatsapp') || p.includes('wa')) return <MessageCircle className={className} />
  if (p.includes('youtube')) return <Youtube className={className} />
  if (p.includes('linkedin')) return <Linkedin className={className} />
  if (p.includes('mail')) return <Mail className={className} />
  return <Globe className={className} />
}
