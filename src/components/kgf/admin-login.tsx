'use client'

// ============================================================================
// ADMIN LOGIN — strict, separate gate for /finance (hidden portal).
// Reached ONLY by typing the URL directly; never linked from the investor
// portal. Master password is exactly "Original" (spec'd) — see auth-store.ts.
// ============================================================================

import { useState } from 'react'
import { Eye, EyeOff, Loader2, LockKeyhole, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAdminAuth } from '@/lib/auth-store'

export function AdminLogin() {
  const loginAdmin = useAdminAuth((s) => s.loginAdmin)
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempts, setAttempts] = useState(0)
  const [busy, setBusy] = useState(false)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    window.setTimeout(() => {
      const ok = loginAdmin(password)
      setBusy(false)
      if (!ok) {
        setAttempts((a) => a + 1)
        setError(
          attempts >= 1
            ? `Access denied. (${attempts + 1} failed attempts)`
            : 'Access denied — invalid administrator password.'
        )
        setPassword('')
      }
    }, 350)
  }

  return (
    <main className="kgf-auth-bg flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 shadow-lg shadow-black/30">
            <LockKeyhole className="h-7 w-7 text-amber-400" />
          </div>
          <h1 className="text-xl font-extrabold uppercase tracking-[0.2em] text-white">
            Restricted Access
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            KGF FY 83/84 — Administration
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-white/10 bg-[#0F3054]/80 p-6 shadow-2xl shadow-black/40 backdrop-blur"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="text-xs leading-relaxed text-amber-200/90">
                This area is for KGF administrators only. All portfolio, investor and ledger
                operations require authorization.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="admin-pw" className="text-slate-200">
                Administrator password
              </Label>
              <div className="relative">
                <Input
                  id="admin-pw"
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  autoComplete="current-password"
                  className="h-11 border-white/15 bg-white/5 pr-10 text-white placeholder:text-slate-500 focus-visible:ring-amber-500"
                  placeholder="Enter master password"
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
              disabled={busy || !password}
              className="h-11 w-full bg-amber-500 font-bold text-black hover:bg-amber-400"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Unlock Admin Portal'}
            </Button>
          </div>
        </form>

        <p className="mt-6 text-center text-xs text-slate-500">
          Session is tab-scoped — opening a new tab requires re-authentication.
        </p>
      </div>
    </main>
  )
}
