'use client'

// ============================================================================
// Investor Portal — FORCED password change on first login.
// Shown when the logged-in investor still has mustChangePassword = true.
// The investor cannot see any data until the temporary password is replaced.
// ============================================================================

import { useMemo, useState } from 'react'
import { KeyRound, Loader2, LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useFundStore } from '@/lib/store'
import { useInvestorSession } from '@/lib/auth-store'

export function ForceChangePassword({ investorId }: { investorId: string }) {
  const investor = useFundStore((s) => s.investors.find((i) => i.id === investorId))
  const changeInvestorPassword = useFundStore((s) => s.changeInvestorPassword)
  const endInvestorSession = useInvestorSession((s) => s.endInvestorSession)

  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const rulesOk = useMemo(() => {
    return {
      minLength: newPw.length >= 8,
      notTemp: newPw.length > 0 && confirmPw.length > 0 && newPw === confirmPw,
    }
  }, [newPw, confirmPw])

  if (!investor) return null

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (newPw.length < 8) {
      setError('New password must be at least 8 characters.')
      return
    }
    if (newPw !== confirmPw) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    window.setTimeout(() => {
      changeInvestorPassword(investorId, newPw)
      setBusy(false)
    }, 300)
  }

  return (
    <main className="kgf-auth-bg flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-[#F97316] shadow-lg shadow-orange-900/30">
            <KeyRound className="h-7 w-7 text-white" />
          </div>
          <h1 className="text-xl font-extrabold uppercase tracking-[0.18em] text-white">
            Change Your Password
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            You are signed in as{' '}
            <span className="font-bold text-[#F97316]">{investor.kgfUid}</span> ({investor.name}).
            <br />
            For security, you must replace your temporary password before you can view your
            portfolio.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-white/10 bg-[#0F3054]/80 p-6 shadow-2xl shadow-black/40 backdrop-blur"
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-pw" className="text-slate-200">
                New password
              </Label>
              <Input
                id="new-pw"
                type="password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                autoComplete="new-password"
                autoFocus
                className="h-11 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
              />
              <p
                className={`text-xs ${newPw.length === 0 ? 'text-slate-400' : rulesOk.minLength ? 'text-emerald-400' : 'text-amber-400'}`}
              >
                {rulesOk.minLength ? '✓' : '•'} At least 8 characters
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirm-pw" className="text-slate-200">
                Confirm new password
              </Label>
              <Input
                id="confirm-pw"
                type="password"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
                autoComplete="new-password"
                className="h-11 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
              />
              {confirmPw.length > 0 ? (
                <p className={`text-xs ${rulesOk.notTemp ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {rulesOk.notTemp ? '✓ Passwords match' : '• Passwords do not match yet'}
                </p>
              ) : null}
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
              disabled={busy || !rulesOk.minLength || !rulesOk.notTemp}
              className="h-11 w-full bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save Password & Continue'}
            </Button>

            <Button
              type="button"
              variant="ghost"
              onClick={endInvestorSession}
              className="w-full text-slate-400 hover:bg-white/5 hover:text-white"
            >
              <LogOut className="mr-2 h-4 w-4" /> Cancel and sign out
            </Button>
          </div>
        </form>
      </div>
    </main>
  )
}
