'use client'

// ============================================================================
// Investor Portal — ★ SPEC UPDATE: MULTI-STEP "KGF Investor Onboarding Form".
// Refactors the old one-shot sign-up dialog into a 4-step wizard:
//   Step 1 — Personal Details   (existing registration fields + Next)
//   Step 2 — Investor Agreement (full agreement, Back / Agree → records time)
//   Step 3 — Payment & Proof    (KGF bank QR + designated details + proof
//                                upload — Submit disabled until attached)
//   Step 4 — Confirmation       (exact post-submission message)
// The submission lands as a PENDING ticket in the admin Requests inbox
// (signUpRequests) carrying the personal details, the agreement-acceptance
// timestamp and the attached payment proof — approving it still creates the
// investor automatically.
// ============================================================================

import { useMemo, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Landmark,
  Loader2,
  QrCode,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { QrPreview } from '@/components/kgf/ledger/ledger-module'
import { compressProofFile, MAX_PDF_PROOF_BYTES, MAX_UPLOAD_BYTES } from '@/lib/attachment'
import {
  ABOUT_KGF_TEXT,
  AGREEMENT_INTRO,
  AGREEMENT_SECTIONS,
  ONBOARDING_BANK_DETAILS,
  ONBOARDING_CONFIRMATION,
  ONBOARDING_SUBTITLE,
  isImageProof,
} from '@/lib/onboarding'
import { cn } from '@/lib/utils'

type Step = 1 | 2 | 3 | 4

const STEP_META: { step: Exclude<Step, 4>; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { step: 1, label: 'Personal Details', icon: User },
  { step: 2, label: 'Investor Agreement', icon: FileText },
  { step: 3, label: 'Payment & Proof', icon: QrCode },
]

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function OnboardingFormDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const submitSignUpRequest = useFundStore((s) => s.submitSignUpRequest)
  const bankQrPayload = useFundStore((s) => s.settings.bankQrPayload)
  const bankNameSetting = useFundStore((s) => s.settings.bankName)
  const bankHolderSetting = useFundStore((s) => s.settings.bankAccountName)
  const bankNumberSetting = useFundStore((s) => s.settings.bankAccountNumber)
  const { toast } = useToast()

  const [step, setStep] = useState<Step>(1)
  // Step 1 — personal details (the existing registration schema).
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [affiliation, setAffiliation] = useState('')
  const [intendedAmount, setIntendedAmount] = useState('')
  const [message, setMessage] = useState('')
  // Step 2 — agreement acceptance (recorded when "Agree" is pressed).
  const [agreedAt, setAgreedAt] = useState<string | undefined>(undefined)
  // Step 3 — payment proof (image or PDF receipt).
  const [attachment, setAttachment] = useState<{ name: string; dataUrl: string } | null>(null)
  const [attaching, setAttaching] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Render-time dialog reset (project pattern): every fresh open starts the
  // wizard from Step 1 with a clean form.
  const [wasOpen, setWasOpen] = useState(false)
  if (open && !wasOpen) {
    setWasOpen(true)
    setStep(1)
    setName('')
    setEmail('')
    setPhone('')
    setAffiliation('')
    setIntendedAmount('')
    setMessage('')
    setAgreedAt(undefined)
    setAttachment(null)
    setError(null)
  } else if (!open && wasOpen) {
    setWasOpen(false)
  }

  // Designated bank details: the admin's Accounts → Bank Account values win
  // when configured; otherwise the agreement's designated account is shown.
  const bank = useMemo(
    () => ({
      name: bankNameSetting.trim() || ONBOARDING_BANK_DETAILS.bank,
      holder: bankHolderSetting.trim() || ONBOARDING_BANK_DETAILS.accountHolder,
      number: bankNumberSetting.trim() || ONBOARDING_BANK_DETAILS.accountNumber,
    }),
    [bankNameSetting, bankHolderSetting, bankNumberSetting]
  )

  function validateStep1(): string | null {
    if (name.trim().length < 2) return 'Enter your full name.'
    if (!EMAIL_RE.test(email.trim())) return 'Enter a valid email address — it becomes your login UID.'
    if (intendedAmount.trim() !== '') {
      const n = Number(intendedAmount)
      if (!Number.isFinite(n) || n <= 0) return 'The intended investment amount must be a number greater than zero.'
    }
    return null
  }

  function nextFromStep1() {
    setError(null)
    const problem = validateStep1()
    if (problem) {
      setError(problem)
      return
    }
    setStep(2)
  }

  function agree() {
    // Record agreement acceptance NOW (spec: "Pressing Agree records
    // agreement acceptance and advances to Step 3").
    setAgreedAt(new Date().toISOString())
    setError(null)
    setStep(3)
  }

  function pickProof(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-picking the same file
    if (!file) return
    setAttaching(true)
    setError(null)
    compressProofFile(file)
      .then((proof) => {
        setAttachment({ name: proof.name, dataUrl: proof.dataUrl })
        toast({
          title: file.type === 'application/pdf' || /\.pdf$/i.test(proof.name) ? 'PDF attached' : 'Image attached',
          description: `${proof.name} (${Math.round(proof.bytes / 1024)} KB).`,
        })
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not attach the payment proof.')
      })
      .finally(() => setAttaching(false))
  }

  function submit() {
    setError(null)
    if (!attachment) {
      setError('Attach your payment proof before submitting.')
      return
    }
    setBusy(true)
    try {
      submitSignUpRequest({
        name,
        email,
        phone: phone || undefined,
        affiliation: affiliation || undefined,
        intendedAmount: intendedAmount.trim() !== '' ? Number(intendedAmount) : undefined,
        message: message || undefined,
        agreedAt: agreedAt ?? new Date().toISOString(),
        attachment,
      })
      setStep(4)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit the onboarding form.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="kgf-dialog max-h-[92vh] overflow-y-auto border-white/10 bg-[#0F3054] text-white sm:max-w-lg">
        {step !== 4 ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-lg">
                <UserPlus className="h-5 w-5 text-[#F97316]" /> KGF Investor Onboarding Form
              </DialogTitle>
              <DialogDescription className="text-xs leading-relaxed text-slate-400">
                {ONBOARDING_SUBTITLE}
              </DialogDescription>
            </DialogHeader>

            {/* Stepper */}
            <ol className="flex items-center gap-1.5" aria-label="Onboarding progress">
              {STEP_META.map(({ step: n, label, icon: Icon }, idx) => {
                const state = step === n ? 'current' : step > n ? 'done' : 'todo'
                return (
                  <li key={n} className="flex min-w-0 flex-1 items-center gap-1.5">
                    {idx > 0 ? <span className="h-px w-3 shrink-0 bg-white/15 sm:w-4" aria-hidden /> : null}
                    <span
                      aria-current={state === 'current' ? 'step' : undefined}
                      className={cn(
                        'flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-bold',
                        state === 'current' && 'bg-[#F97316] text-white shadow',
                        state === 'done' && 'bg-[#F97316]/15 text-[#FDBA74]',
                        state === 'todo' && 'bg-white/5 text-slate-400'
                      )}
                    >
                      {state === 'done' ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Icon className="h-3.5 w-3.5 shrink-0" />}
                      <span className="truncate">{label}</span>
                    </span>
                  </li>
                )
              })}
            </ol>
          </>
        ) : null}

        {/* ---------------- STEP 1 · PERSONAL DETAILS ---------------- */}
        {step === 1 ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              nextFromStep1()
            }}
            className="space-y-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="ob-name" className="text-slate-200">Full name *</Label>
              <Input
                id="ob-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. AAGYA NEUPANE"
                className="border-white/15 bg-white/5 text-white"
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-email" className="text-slate-200">Email (login UID) *</Label>
              <Input
                id="ob-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="border-white/15 bg-white/5 text-white"
              />
              <p className="text-[11px] text-slate-500">
                Your email is your permanent login UID — it never changes.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ob-phone" className="text-slate-200">Phone</Label>
                <Input
                  id="ob-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="98xxxxxxxx"
                  className="border-white/15 bg-white/5 text-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ob-aff" className="text-slate-200">Affiliation</Label>
                <Input
                  id="ob-aff"
                  value={affiliation}
                  onChange={(e) => setAffiliation(e.target.value)}
                  placeholder="BBA / FACULTY…"
                  className="border-white/15 bg-white/5 text-white"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-amount" className="text-slate-200">Intended initial investment (Rs, optional)</Label>
              <Input
                id="ob-amount"
                type="number"
                step="0.01"
                min="0"
                value={intendedAmount}
                onChange={(e) => setIntendedAmount(e.target.value)}
                placeholder="e.g. 10000"
                className="border-white/15 bg-white/5 text-white"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-msg" className="text-slate-200">Message to the admins (optional)</Label>
              <Input
                id="ob-msg"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Anything they should know…"
                className="border-white/15 bg-white/5 text-white"
              />
            </div>
            {error ? (
              <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              className="w-full bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
            >
              Next <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </form>
        ) : null}

        {/* ---------------- STEP 2 · INVESTOR AGREEMENT ---------------- */}
        {step === 2 ? (
          <div className="space-y-3">
            <div
              className="kgf-scroll max-h-[44vh] space-y-3 overflow-y-auto rounded-lg border border-white/10 bg-black/20 p-4 text-[13px] leading-relaxed text-slate-300"
              tabIndex={0}
            >
              <p className="text-center text-sm font-extrabold uppercase tracking-[0.14em] text-white">
                Investor Agreement
              </p>
              {AGREEMENT_INTRO.map((text, i) => (
                <p key={`intro-${i}`}>{text}</p>
              ))}
              {AGREEMENT_SECTIONS.map((section) => (
                <div key={section.heading} className="space-y-1.5">
                  <p className="font-bold text-[#FDBA74]">{section.heading}</p>
                  {section.blocks.map((block, i) =>
                    block.kind === 'p' ? (
                      <p key={`p-${i}`}>{block.text}</p>
                    ) : (
                      <ul key={`ul-${i}`} className="list-disc space-y-1 pl-5">
                        {block.items.map((item, j) => (
                          <li key={`li-${j}`}>{item}</li>
                        ))}
                      </ul>
                    )
                  )}
                </div>
              ))}
            </div>
            <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FDBA74]" />
              Pressing <b className="text-slate-300">Agree</b> records your acceptance of this Investor
              Agreement (with a timestamp) and continues to the payment step.
            </p>
            {error ? (
              <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                {error}
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep(1)}
                className="text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft className="mr-1 h-4 w-4" /> Back
              </Button>
              <Button
                type="button"
                onClick={agree}
                className="min-w-32 bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
              >
                <Check className="mr-1.5 h-4 w-4" /> Agree
              </Button>
            </div>
          </div>
        ) : null}

        {/* ---------------- STEP 3 · PAYMENT & PROOF ---------------- */}
        {step === 3 ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-[#F97316]/30 bg-[#F97316]/5 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-200">
                <QrCode className="h-3.5 w-3.5" /> Pay your initial investment to the KGF bank account
              </p>
              <div className="flex items-start gap-3">
                <QrPreview payload={bankQrPayload} size={120} label="KGF Bank Account QR" />
                <div className="min-w-0 flex-1 space-y-1 text-xs text-slate-300">
                  <p className="flex items-center gap-1.5">
                    <Landmark className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate"><b>{bank.name}</b></span>
                  </p>
                  <p className="truncate">Account Holder: <b>{bank.holder}</b></p>
                  <p className="truncate">Account Number: <b className="font-mono">{bank.number}</b></p>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    Scan the QR or transfer to the account above, then attach your payment proof below.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ob-proof" className="text-slate-200">
                Payment proof * (required — screenshot or PDF receipt)
              </Label>
              <Input
                id="ob-proof"
                type="file"
                accept="image/*,application/pdf,.pdf"
                onChange={pickProof}
                disabled={attaching}
                className="border-white/15 bg-white/5 text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-[#F97316] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white"
              />
              {attaching ? (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Loader2 className="h-3 w-3 animate-spin" /> processing attachment…
                </p>
              ) : null}
              {attachment ? (
                <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5">
                  {isImageProof(attachment.dataUrl) ? (
                    <img
                      src={attachment.dataUrl}
                      alt={attachment.name}
                      className="h-10 w-10 rounded border border-white/20 object-cover"
                    />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded border border-white/20 bg-white/10">
                      <FileText className="h-5 w-5 text-slate-300" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-xs text-emerald-200">{attachment.name}</span>
                  <button
                    type="button"
                    aria-label="Remove payment proof"
                    onClick={() => setAttachment(null)}
                    className="rounded p-1 text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <ImageIcon className="h-3 w-3" />
                  Images and PDF receipts are accepted (images are compressed automatically, PDFs up to{' '}
                  {Math.round(MAX_PDF_PROOF_BYTES / (1024 * 1024))} MB).
                </p>
              )}
            </div>

            {error ? (
              <p role="alert" className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                {error}
              </p>
            ) : null}

            <div className="flex items-center justify-between gap-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep(2)}
                disabled={busy}
                className="text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft className="mr-1 h-4 w-4" /> Back
              </Button>
              <Button
                type="button"
                onClick={submit}
                disabled={!attachment || attaching || busy}
                className="min-w-32 bg-emerald-600 font-bold text-white hover:bg-emerald-500"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
                {busy ? 'Submitting…' : 'Submit'}
              </Button>
            </div>
            <p className="text-center text-[10px] text-slate-500">
              Submitting records your details, agreement acceptance and payment proof in the KGF admins&apos;
              approvals queue. Files up to {Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB are accepted by the picker.
            </p>
          </div>
        ) : null}

        {/* ---------------- STEP 4 · CONFIRMATION ---------------- */}
        {step === 4 ? (
          <div className="space-y-4 py-2 text-center">
            <DialogHeader className="items-center">
              <DialogTitle className="flex items-center justify-center gap-2 text-lg text-emerald-300">
                <ShieldCheck className="h-5 w-5" /> Submission received
              </DialogTitle>
              <DialogDescription className="sr-only">KGF Investor Onboarding Form — submitted</DialogDescription>
            </DialogHeader>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 ring-2 ring-emerald-500/40">
              <Check className="h-7 w-7 text-emerald-300" />
            </div>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-200">
              {ONBOARDING_CONFIRMATION}
            </p>
            <Button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]"
            >
              Back to Sign In
            </Button>
          </div>
        ) : null}

        {/* About KGF — also mirrored inside the form so applicants see the fund context */}
        {step === 1 ? (
          <p className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-slate-400">
            <b className="text-slate-300">About KGF:</b> {ABOUT_KGF_TEXT}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
