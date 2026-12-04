'use client'

// ============================================================================
// Investor Portal — Login screen (route: /)
// ★ SPEC UPDATE — EMAIL-ONLY LOGIN: the investor's EMAIL is the one and only
// login identifier (like NAASA Securities); the KGF UID is no longer offered
// on the login portal. A public "Sign Up / Register" form lets new & existing
// investors submit a registration ticket — approving it in the admin panel
// creates the record. SECURITY: there is intentionally NO link to /finance.
//
// ★ SPEC UPDATE (this change) — the screen is now the KGF SIGN-UP LANDING:
// beneath the login card it shows the admin-managed public sections:
//   • About KGF          — the fund introduction copy
//   • Contact KGF        — the admin-set contact number
//   • Learn More         — opens/downloads the uploaded Prospectus PDF
//   • KGF Management Team— photo/name/position/description/social showcase
// The registration form itself is the multi-step "KGF Investor Onboarding
// Form" (onboarding-form.tsx).
// ============================================================================

import { UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Eye, EyeOff, Landmark, Loader2, ShieldCheck } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useFundStore } from '@/lib/store'
import { useInvestorSession } from '@/lib/auth-store'
import { useHydrated } from '@/components/kgf/shared'
import { OnboardingFormDialog } from '@/components/investor-portal/onboarding-form'
import { AboutKgfSection, ContactKgfSection, LearnMoreSection, TeamSection } from '@/components/investor-portal/signup-landing'
import { useState } from 'react'

export function InvestorLogin() {
  useHydrated()
  const loginInvestor = useFundStore((s) => s.loginInvestor)
  const startInvestorSession = useInvestorSession((s) => s.startInvestorSession)

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // ★ SPEC UPDATE — public sign-up / onboarding dialog
  const [signupOpen, setSignupOpen] = useState(false)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    // Simulated latency so the mock feels like a real auth round-trip.
    window.setTimeout(() => {
      const res = loginInvestor(identifier, password)
      setBusy(false)
      if (!res.ok) {
        setError(res.error ?? 'Invalid email or password.')
        return
      }
      // The session stores the PERMANENT investorId; the banner label is the
      // EMAIL (the single login identifier).
      startInvestorSession(res.investorId!, identifier.trim().toLowerCase())
      setPassword('')
    }, 350)
  }

  return (
    <main className="kgf-auth-bg flex min-h-screen flex-col items-center px-4 py-10">
      <div className="flex w-full max-w-3xl flex-col items-center gap-8">
        {/* Brand */}
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-[#F97316] shadow-lg shadow-orange-900/30">
            <Landmark className="h-7 w-7 text-white" />
          </div>
          <h1 className="text-2xl font-extrabold uppercase tracking-[0.22em] text-white">
            KGF FY 83/84
          </h1>
          <p className="mt-1 text-sm font-medium tracking-wide text-slate-300">
            Investor Portal — Sign in to view your holdings
          </p>
        </div>

        {/* Login card */}
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-md rounded-xl border border-white/10 bg-[#0F3054]/80 p-6 shadow-2xl shadow-black/40 backdrop-blur"
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="login-id" className="text-slate-200">
                Email
              </Label>
              <Input
                id="login-id"
                type="email"
                placeholder="you@example.com"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                autoFocus
                className="h-11 border-white/15 bg-white/5 text-white placeholder:text-slate-500 focus-visible:ring-[#F97316]"
              />
              <p className="text-[11px] leading-snug text-slate-500">
                Sign in with the email registered in your Investor Data record — it is your
                permanent login UID and never changes.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-slate-200">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPw ? 'text' : 'password'}
                  placeholder="Your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="h-11 border-white/15 bg-white/5 pr-10 text-white placeholder:text-slate-500 focus-visible:ring-[#F97316]"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white"
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300"
              >
                {error}
              </p>
            ) : null}

            <Button
              type="submit"
              disabled={busy || !identifier.trim() || !password}
              className="h-11 w-full bg-[#F97316] text-base font-bold text-white hover:bg-[#FB8C00]"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Sign In'}
            </Button>

            {/* ★ SPEC UPDATE — public onboarding entry point */}
            <div className="rounded-lg border border-white/10 bg-white/5 p-3 text-center">
              <p className="text-xs text-slate-400">
                New to KGF, or an existing investor without portal access?
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSignupOpen(true)}
                className="mt-2 w-full border-[#F97316]/40 bg-[#F97316]/10 font-bold text-[#FDBA74] hover:bg-[#F97316]/20 hover:text-[#FDBA74]"
              >
                <UserPlus className="mr-1.5 h-4 w-4" /> Sign Up / Register
              </Button>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Opens the KGF Investor Onboarding Form — your details, the Investor Agreement and
                your payment proof land in the admins&apos; queue. They approve it and your account
                (login = email) is created automatically.
              </p>
            </div>
          </div>
        </form>

        {/* ★ SPEC UPDATE — public landing sections (admin-managed content) */}
        <AboutKgfSection />
        <ContactKgfSection />
        <LearnMoreSection />
        <TeamSection />

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          Authorized investors only · Shares are managed entirely internally by KGF
        </p>
      </div>

      <OnboardingFormDialog open={signupOpen} onOpenChange={setSignupOpen} />
    </main>
  )
}
