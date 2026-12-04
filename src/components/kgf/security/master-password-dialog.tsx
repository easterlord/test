'use client'

// ============================================================================
// ★ SPEC UPDATE — MASTER PASSWORD GATE (requirement 6).
// Destructive actions — "Clear All Investor Data" (Mass Delete) and "Clear All
// Logs/History" — require the admin MASTER PASSWORD in a confirmation modal
// before they run, so unauthorized users cannot wipe records.
// The master password is the same one guarding the /finance admin portal
// (ADMIN_PASSWORD — spec value "Original").
// ============================================================================

import { useState } from 'react'
import { Eye, EyeOff, ShieldAlert } from 'lucide-react'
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
import { ADMIN_PASSWORD } from '@/lib/auth-store'

export function MasterPasswordDialog({
  open,
  onOpenChange,
  title,
  description,
  actionLabel,
  onVerified,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  /** Modal heading, e.g. "Master Password Required". */
  title: string
  /** What the confirmed action will do (shown under the heading). */
  description: string
  /** Label of the final destructive button, e.g. "Confirm Mass Delete". */
  actionLabel: string
  /** Called ONLY when the correct master password has been typed. */
  onVerified: () => void
}) {
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempts, setAttempts] = useState(0)

  // Render-time dialog reset (project pattern — state never survives a close).
  const [wasOpen, setWasOpen] = useState(false)
  if (open && !wasOpen) {
    setWasOpen(true)
    setPassword('')
    setError(null)
    setAttempts(0)
  } else if (!open && wasOpen) {
    setWasOpen(false)
  }

  function submit() {
    if (password === ADMIN_PASSWORD) {
      setPassword('')
      setError(null)
      onVerified()
      onOpenChange(false)
      return
    }
    setAttempts((n) => n + 1)
    setError(
      attempts >= 1
        ? 'Wrong master password again. The action will not run until it matches.'
        : 'Wrong master password — this action is protected and will not run.'
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-rose-500/40 bg-[#0F3054] text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-rose-300">
            <ShieldAlert className="h-5 w-5" /> {title}
          </DialogTitle>
          <DialogDescription className="text-slate-300">{description}</DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
          className="space-y-3"
        >
          <div className="space-y-1.5">
            <Label htmlFor="master-password" className="text-slate-200">
              Master password
            </Label>
            <div className="relative">
              <Input
                id="master-password"
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setError(null)
                }}
                autoComplete="off"
                autoFocus
                placeholder="Enter the admin master password"
                className="border-rose-500/40 bg-white/5 pr-10 font-mono text-white placeholder:text-slate-500"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              The confirm button stays disabled until you type a password. The action runs only
              when the master password matches exactly.
            </p>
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
              onClick={() => onOpenChange(false)}
              className="text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!password}
              className="bg-rose-600 font-bold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {actionLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
