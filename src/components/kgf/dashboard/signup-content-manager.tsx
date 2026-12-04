'use client'

// ============================================================================
// ADMIN — ★ SPEC UPDATE: "SIGN-UP PAGE & ONBOARDING" CONTROL PANEL (requirement 1).
// Everything the public sign-up landing shows is managed here, in the admin
// Dashboard, and persisted in the shared fund state:
//   1. Contact KGF  — the contact number input (settings.kgfContactNumber).
//   2. Learn More   — upload/replace/remove the Prospectus PDF
//                     (settings.prospectusPdf, data-URL ≤ 2 MB).
//   3. Management Team — add / edit / remove members (photo, name, position,
//                     description, social media ID / contact link).
// Every change is audited in the System Log by the store actions.
// ============================================================================

import { useState } from 'react'
import { BookOpen, Eye, Image as ImageIcon, Save, Trash2, UserPlus, UsersRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { useFundStore } from '@/lib/store'
import { SectionCard, useHydrated } from '@/components/kgf/shared'
import { compressImageFile, dataUrlBytes, readPdfDataUrl, MAX_PROSPECTUS_BYTES } from '@/lib/attachment'
import { openDataUrlPdf } from '@/lib/onboarding'
import type { TeamMember } from '@/lib/types'

// ---------------------------------------------------------------------------
// 1 · CONTACT KGF — the phone number shown on the sign-up landing.
// ---------------------------------------------------------------------------

function ContactNumberCard() {
  useHydrated()
  const saved = useFundStore((s) => s.settings.kgfContactNumber)
  const setKgfContactNumber = useFundStore((s) => s.setKgfContactNumber)
  const { toast } = useToast()
  const [value, setValue] = useState(saved)

  // Follow remote/other-device edits (project sync pattern).
  const [synced, setSynced] = useState(saved)
  if (synced !== saved) {
    setSynced(saved)
    setValue(saved)
  }

  function save() {
    setKgfContactNumber(value)
    toast({
      title: 'Contact number saved',
      description: value.trim()
        ? `${value.trim()} now shows in the sign-up page's Contact KGF card.`
        : 'The contact number was cleared — the sign-up page shows a placeholder again.',
    })
  }

  return (
    <SectionCard title="Contact KGF — number shown on the sign-up page">
      <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="kgf-contact" className="text-slate-300">
            KGF contact number
          </Label>
          <Input
            id="kgf-contact"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. 9840000000 (shown on the public sign-up page)"
            className="h-11 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
          />
          <p className="text-xs text-slate-400">
            Displayed in the public &ldquo;Contact KGF&rdquo; card — investors can tap it to call
            or message the fund desk.
          </p>
        </div>
        <Button onClick={save} className="h-11 bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
          <Save className="mr-1.5 h-4 w-4" /> Save
        </Button>
      </div>
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// 2 · LEARN MORE — prospectus PDF upload / replace / remove.
// ---------------------------------------------------------------------------

function ProspectusCard() {
  useHydrated()
  const prospectus = useFundStore((s) => s.settings.prospectusPdf)
  const setProspectusPdf = useFundStore((s) => s.setProspectusPdf)
  const { toast } = useToast()
  const [uploading, setUploading] = useState(false)

  function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-picking the same file
    if (!file) return
    setUploading(true)
    readPdfDataUrl(file, MAX_PROSPECTUS_BYTES)
      .then((pdf) => {
        try {
          setProspectusPdf({ name: pdf.name, dataUrl: pdf.dataUrl })
          toast({
            title: 'Prospectus published',
            description: `"${pdf.name}" is now live behind the sign-up page's Learn More button.`,
          })
        } catch (err) {
          toast({ title: 'Could not publish', description: err instanceof Error ? err.message : 'Invalid PDF.', variant: 'destructive' })
        }
      })
      .catch((err: unknown) => {
        toast({
          title: 'Could not upload',
          description: err instanceof Error ? err.message : 'Attach a PDF under 2 MB.',
          variant: 'destructive',
        })
      })
      .finally(() => setUploading(false))
  }

  function remove() {
    setProspectusPdf(null)
    toast({ title: 'Prospectus removed', description: 'The Learn More button shows a coming-soon note again.' })
  }

  return (
    <SectionCard title="Learn More — KGF Prospectus PDF (sign-up page)">
      {prospectus ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <BookOpen className="h-4 w-4 shrink-0 text-emerald-300" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-emerald-200">{prospectus.name}</p>
              <p className="text-[11px] text-emerald-300/70">
                {Math.round(dataUrlBytes(prospectus.dataUrl) / 1024)} KB stored
                {prospectus.uploadedAt ? ` · uploaded ${new Date(prospectus.uploadedAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openDataUrlPdf(prospectus.dataUrl, prospectus.name)}
              className="h-8"
            >
              <Eye className="mr-1 h-3.5 w-3.5" /> View
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={remove}
              className="h-8 border-rose-500/40 bg-rose-500/10 font-bold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
            </Button>
          </div>
        </div>
      ) : (
        <p className="mb-3 text-xs text-slate-400">
          No prospectus uploaded yet — the sign-up page&apos;s &ldquo;Learn More&rdquo; button shows a
          coming-soon note until you publish one.
        </p>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="prospectus-pdf" className="text-slate-300">
          {prospectus ? 'Replace the prospectus PDF' : 'Upload the prospectus PDF'}
        </Label>
        <Input
          id="prospectus-pdf"
          type="file"
          accept="application/pdf,.pdf"
          onChange={pickFile}
          disabled={uploading}
          className="border-white/15 bg-white/5 text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-[#F97316] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white"
        />
        {uploading ? (
          <p className="text-[11px] text-slate-400">Reading PDF…</p>
        ) : (
          <p className="text-[11px] text-slate-500">
            PDF only, up to {Math.round(MAX_PROSPECTUS_BYTES / (1024 * 1024))} MB. It opens in a new tab
            for every visitor pressing &ldquo;Learn More&rdquo;.
          </p>
        )}
      </div>
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// 3 · KGF MANAGEMENT TEAM — add / edit / remove showcase members.
// ---------------------------------------------------------------------------

const EMPTY_DRAFT = { name: '', position: '', description: '', social: '' }

/** Photo picker shared by the add-draft and the per-member editors. */
function PhotoPicker({
  photo,
  onPicked,
  onCleared,
  idPrefix,
}: {
  photo: { name: string; dataUrl: string } | undefined
  onPicked: (photo: { name: string; dataUrl: string }) => void
  onCleared: () => void
  idPrefix: string
}) {
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    compressImageFile(file)
      .then((img) => onPicked({ name: img.name, dataUrl: img.dataUrl }))
      .catch((err: unknown) => {
        toast({ title: 'Could not attach photo', description: err instanceof Error ? err.message : 'Try another image.', variant: 'destructive' })
      })
      .finally(() => setBusy(false))
  }

  return (
    <div className="flex items-center gap-3">
      {photo ? (
        <img
          src={photo.dataUrl}
          alt={photo.name}
          className="h-14 w-14 shrink-0 rounded-md border border-white/15 object-cover"
        />
      ) : (
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-dashed border-white/20 bg-white/5">
          <ImageIcon className="h-5 w-5 text-slate-500" />
        </span>
      )}
      <div className="min-w-0 space-y-1">
        <Input
          id={`${idPrefix}-photo`}
          type="file"
          accept="image/*"
          onChange={pick}
          disabled={busy}
          className="h-9 w-full border-white/15 bg-white/5 text-slate-300 file:mr-2 file:rounded file:border-0 file:bg-[#F97316] file:px-2.5 file:py-1 file:text-[11px] file:font-bold file:text-white"
        />
        {photo ? (
          <button
            type="button"
            onClick={onCleared}
            className="text-[11px] font-semibold text-rose-300 hover:text-rose-200"
          >
            Remove photo
          </button>
        ) : (
          <p className="text-[11px] text-slate-500">Square images look best (compressed to ~300 KB).</p>
        )}
      </div>
    </div>
  )
}

function TeamMemberEditor({ member }: { member: TeamMember }) {
  const updateTeamMember = useFundStore((s) => s.updateTeamMember)
  const removeTeamMember = useFundStore((s) => s.removeTeamMember)
  const { toast } = useToast()

  const [name, setName] = useState(member.name)
  const [position, setPosition] = useState(member.position)
  const [description, setDescription] = useState(member.description ?? '')
  const [social, setSocial] = useState(member.social ?? '')
  const [photo, setPhoto] = useState(member.photo)

  function save() {
    if (!name.trim() || !position.trim()) {
      toast({ title: 'Missing fields', description: 'Name and position are both required.', variant: 'destructive' })
      return
    }
    updateTeamMember(member.id, {
      name,
      position,
      description,
      social,
      // photo: null CLEARS the member photo; undefined would keep it.
      ...(photo ? { photo } : { photo: null }),
    })
    toast({ title: 'Team member updated', description: `${name.trim()} now shows on the sign-up page.` })
  }

  function remove() {
    removeTeamMember(member.id)
    toast({ title: 'Team member removed', description: `${member.name} no longer shows on the sign-up page.` })
  }

  return (
    <div className="rounded-md border border-white/10 bg-white/5 p-3">
      <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
        <PhotoPicker
          idPrefix={`team-${member.id}`}
          photo={photo}
          onPicked={setPhoto}
          onCleared={() => setPhoto(undefined)}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            aria-label="Member name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full name"
            className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
          />
          <Input
            aria-label="Member position"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            placeholder="Position (e.g. Fund Manager)"
            className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
          />
          <Textarea
            aria-label="Member description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description (optional)"
            rows={2}
            className="border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316] sm:col-span-2"
          />
          <Input
            aria-label="Member social media ID or contact link"
            value={social}
            onChange={(e) => setSocial(e.target.value)}
            placeholder="Social ID / contact link or handle (optional)"
            className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316] sm:col-span-2"
          />
        </div>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5">
        <Button size="sm" variant="secondary" onClick={save} className="h-8">
          <Save className="mr-1 h-3.5 w-3.5" /> Save
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={remove}
          className="h-8 border-rose-500/40 bg-rose-500/10 font-bold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
        >
          <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
        </Button>
      </div>
    </div>
  )
}

function TeamManager() {
  useHydrated()
  const teamMembers = useFundStore((s) => s.teamMembers)
  const addTeamMember = useFundStore((s) => s.addTeamMember)
  const { toast } = useToast()

  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [draftPhoto, setDraftPhoto] = useState<{ name: string; dataUrl: string } | undefined>(undefined)

  function add() {
    try {
      const member = addTeamMember({
        name: draft.name,
        position: draft.position,
        description: draft.description,
        social: draft.social,
        ...(draftPhoto ? { photo: draftPhoto } : {}),
      })
      toast({ title: 'Team member added', description: `${member.name} (${member.position}) is now live on the sign-up page.` })
      setDraft(EMPTY_DRAFT)
      setDraftPhoto(undefined)
    } catch (err) {
      toast({ title: 'Could not add', description: err instanceof Error ? err.message : 'Check the fields.', variant: 'destructive' })
    }
  }

  return (
    <SectionCard
      title="KGF Management Team — sign-up page showcase"
      actions={
        <span className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
          <UsersRound className="h-3.5 w-3.5" /> {teamMembers.length} member{teamMembers.length === 1 ? '' : 's'}
        </span>
      }
    >
      <p className="mb-3 text-xs leading-relaxed text-slate-400">
        Admin control panel: these are EXACTLY the profiles visitors see in the public
        &ldquo;KGF Management Team&rdquo; section of the sign-up page. Add, edit or remove members —
        changes go live immediately and every change is recorded in the System Log.
      </p>

      <div className="grid gap-2">
        {teamMembers.length === 0 ? (
          <p className="text-sm text-slate-400">No members yet — add the first profile below.</p>
        ) : (
          teamMembers.map((m) => <TeamMemberEditor key={m.id} member={m} />)
        )}
      </div>

      <div className="mt-4 rounded-md border border-[#F97316]/30 bg-[#F97316]/5 p-3">
        <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-orange-200">
          <UserPlus className="h-3.5 w-3.5" /> Add a team member
        </p>
        <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
          <PhotoPicker
            idPrefix="team-new"
            photo={draftPhoto}
            onPicked={setDraftPhoto}
            onCleared={() => setDraftPhoto(undefined)}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              aria-label="New member name"
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="Full name *"
              className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
            />
            <Input
              aria-label="New member position"
              value={draft.position}
              onChange={(e) => setDraft((d) => ({ ...d, position: e.target.value }))}
              placeholder="Position * (e.g. Faculty Supervisor)"
              className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316]"
            />
            <Textarea
              aria-label="New member description"
              value={draft.description}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="Short description (optional)"
              rows={2}
              className="border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316] sm:col-span-2"
            />
            <Input
              aria-label="New member social media ID or contact link"
              value={draft.social}
              onChange={(e) => setDraft((d) => ({ ...d, social: e.target.value }))}
              placeholder="Social media ID / contact link or handle (optional)"
              className="h-9 border-white/15 bg-white/5 text-white focus-visible:ring-[#F97316] sm:col-span-2"
            />
          </div>
        </div>
        <Button onClick={add} className="mt-3 bg-[#F97316] font-bold text-white hover:bg-[#FB8C00]">
          <UserPlus className="mr-1.5 h-4 w-4" /> Add Member
        </Button>
      </div>
    </SectionCard>
  )
}

/** The combined Dashboard section — rendered under the Social Media manager. */
export function SignUpContentManager() {
  return (
    <div className="mt-4 flex flex-col gap-4">
      <ContactNumberCard />
      <ProspectusCard />
      <TeamManager />
    </div>
  )
}
