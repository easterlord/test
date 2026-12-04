// ============================================================================
// KGF FY 83/84 — ONBOARDING feature test
// (run: bun scripts/onboarding-test.ts)
// Covers the sign-up landing + multi-step onboarding spec through the REAL
// store, on a CLEAN-START (zero-data) boot:
//   1. Clean boot: teamMembers / kgfContactNumber / prospectusPdf defaults.
//   2. Contact number: set + clear, audited.
//   3. Prospectus PDF: validation, publish, replace, remove — audited.
//   4. Management Team: add/edit/remove CRUD with photo + audit entries.
//   5. Onboarding submission: PENDING ticket carries agreedAt + payment
//      proof (image AND pdf), audit summary mentions both.
//   6. Approval path unchanged: investor auto-created from a proof-carrying
//      onboarding application.
//   7. Backward compatibility: legacy submitSignUpRequest (no agreement /
//      proof) still lands PENDING.
//   8. Copy constants: agreement sections + exact confirmation message.
// ============================================================================

// ---- localStorage shim (must precede the store import) ---------------------
const shim = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
  clear: () => {},
  key: () => null,
  get length() {
    return 0
  },
}
;(globalThis as unknown as { localStorage: unknown }).localStorage = shim

const { useFundStore } = await import('../src/lib/store')
const { createEmptyState } = await import('../src/lib/seeds')
const {
  AGREEMENT_SECTIONS,
  AGREEMENT_INTRO,
  ONBOARDING_BANK_DETAILS,
  ONBOARDING_CONFIRMATION,
  ONBOARDING_SUBTITLE,
} = await import('../src/lib/onboarding')

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
function throws(fn: () => void, keyword?: string): boolean {
  try {
    fn()
    return false
  } catch (err) {
    return keyword ? err instanceof Error && err.message.includes(keyword) : true
  }
}
const S = () => useFundStore.getState()
const PNG_PROOF = { name: 'transfer.png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }
const PDF_PROOF = { name: 'receipt.pdf', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }

console.log('\n=== 1 · Clean boot defaults ===')
{
  const empty = createEmptyState()
  check('teamMembers starts empty', Array.isArray(empty.teamMembers) && empty.teamMembers.length === 0)
  check('kgfContactNumber starts empty', empty.settings.kgfContactNumber === '')
  check('prospectusPdf starts null', empty.settings.prospectusPdf === null)
  check('boot store state matches (live store)', S().teamMembers.length === 0 && S().settings.prospectusPdf === null)
  check('fresh-boot bank account name is EMPTY (designated fallback applies)', S().settings.bankAccountName === '' && S().settings.bankName === '')
}

console.log('\n=== 2 · Contact KGF number (admin input) ===')
{
  S().setKgfContactNumber(' 9840000000 ')
  check('contact number stored trimmed', S().settings.kgfContactNumber === '9840000000')
  check('audit: CONTACT_NUMBER_SET', S().systemLogs.some((l) => l.action === 'CONTACT_NUMBER_SET' && l.summary.includes('9840000000')))
  S().setKgfContactNumber('')
  check('clearing works', S().settings.kgfContactNumber === '')
  check('audit: clear logged too', S().systemLogs.some((l) => l.action === 'CONTACT_NUMBER_SET' && l.summary.includes('cleared')))
}

console.log('\n=== 3 · Prospectus PDF (Learn More) ===')
{
  check('non-PDF data-URL refused', throws(() => S().setProspectusPdf({ name: 'x.png', dataUrl: 'data:image/png;base64,AAAA' }), 'PDF'))
  S().setProspectusPdf({ name: 'kgf-prospectus.pdf', dataUrl: PDF_PROOF.dataUrl })
  const pdf = S().settings.prospectusPdf
  check('prospectus published with name', pdf?.name === 'kgf-prospectus.pdf')
  check('uploadedAt recorded', typeof pdf?.uploadedAt === 'string' && pdf.uploadedAt.length > 0)
  check('audit: PROSPECTUS_SET', S().systemLogs.some((l) => l.action === 'PROSPECTUS_SET' && l.summary.includes('kgf-prospectus.pdf')))
  S().setProspectusPdf({ name: 'kgf-prospectus-v2.pdf', dataUrl: PDF_PROOF.dataUrl })
  check('replace works (new name wins)', S().settings.prospectusPdf?.name === 'kgf-prospectus-v2.pdf')
  S().setProspectusPdf(null)
  check('remove works (null)', S().settings.prospectusPdf === null)
  check('audit: PROSPECTUS_REMOVED', S().systemLogs.some((l) => l.action === 'PROSPECTUS_REMOVED'))
}

console.log('\n=== 4 · KGF Management Team CRUD ===')
{
  check('empty name refused', throws(() => S().addTeamMember({ name: '', position: 'Manager' })))
  check('empty position refused', throws(() => S().addTeamMember({ name: 'Sarthak Bikram Thapa', position: '' })))
  const a = S().addTeamMember({
    name: 'Sarthak Bikram Thapa',
    position: 'Fund Manager',
    description: 'Leads the KGF Management Team.',
    social: '@sarthak.kgf',
    photo: PNG_PROOF,
  })
  const b = S().addTeamMember({ name: 'Faculty Supervisor', position: 'Supervisor' })
  check('members added in order', S().teamMembers.length === 2 && S().teamMembers[0]?.name === 'Sarthak Bikram Thapa')
  check('photo attached', S().teamMembers[0]?.photo?.name === 'transfer.png')
  check('optional fields empty → undefined', b.description === undefined && b.social === undefined && b.photo === undefined)
  check('audit: TEAM_MEMBER_ADD', S().systemLogs.some((l) => l.action === 'TEAM_MEMBER_ADD' && l.summary.includes('Fund Manager')))

  S().updateTeamMember(a.id, { position: 'Chief Fund Manager', social: '' })
  const updated = S().teamMembers.find((m) => m.id === a.id)
  check('update persists', updated?.position === 'Chief Fund Manager')
  check('empty social cleared to undefined', updated?.social === undefined)
  check('untouched fields preserved', updated?.name === 'Sarthak Bikram Thapa' && updated?.description === 'Leads the KGF Management Team.')
  check('audit: TEAM_MEMBER_UPDATE', S().systemLogs.some((l) => l.action === 'TEAM_MEMBER_UPDATE' && l.summary.includes('Chief Fund Manager')))

  S().updateTeamMember(a.id, { photo: null })
  check('photo removable via update', S().teamMembers.find((m) => m.id === a.id)?.photo === undefined)

  S().removeTeamMember(b.id)
  check('remove works', S().teamMembers.length === 1)
  check('audit: TEAM_MEMBER_REMOVE', S().systemLogs.some((l) => l.action === 'TEAM_MEMBER_REMOVE' && l.summary.includes('Faculty Supervisor')))
}

console.log('\n=== 5 · Onboarding submission (agreement + payment proof) ===')
{
  const now = new Date().toISOString()
  const req = S().submitSignUpRequest({
    name: 'ONBOARD TESTER',
    email: 'onboard.tester@kgf.example',
    phone: '9801234567',
    affiliation: 'BBA',
    intendedAmount: 15000,
    message: 'via the onboarding form',
    agreedAt: now,
    attachment: PNG_PROOF,
  })
  check('ticket lands PENDING', req.status === 'PENDING')
  check('agreement timestamp recorded', req.agreedAt === now)
  check('payment proof recorded (image)', req.attachment?.name === 'transfer.png' && req.attachment.dataUrl.startsWith('data:image/'))
  check('intended amount normalized', req.intendedAmount === 15000)
  const log = S().systemLogs.find((l) => l.action === 'SIGNUP_REQUESTED' && l.refId === req.id)
  check('audit mentions agreement + proof', !!log && log.summary.includes('agreement accepted') && log.summary.includes('payment proof attached'))

  // PDF proof variant.
  const pdfReq = S().submitSignUpRequest({
    name: 'PDF PROOF TESTER',
    email: 'pdf.proof@kgf.example',
    agreedAt: now,
    attachment: PDF_PROOF,
  })
  check('PDF payment proof stored verbatim', pdfReq.attachment?.name === 'receipt.pdf' && pdfReq.attachment.dataUrl.startsWith('data:application/pdf'))
}

console.log('\n=== 6 · Approval path with a proof-carrying application ===')
{
  const pending = S().signUpRequests.filter((r) => r.status === 'PENDING')
  const target = pending.find((r) => r.email === 'onboard.tester@kgf.example')!
  const countBefore = S().investors.length
  const res = S().resolveSignUpRequest(target.id, 'APPROVED', {
    investmentAmount: 15000,
    entryDate: '2026-12-04',
    entryNav: 10, // Manual Entry NAV — on a fresh fund the system NAV/share is still 0
  })
  check('approval ok + temp password', res.ok === true && typeof res.tempPassword === 'string')
  check('investor auto-created', S().investors.length === countBefore + 1)
  check('email = login UID', res.investor?.email === 'onboard.tester@kgf.example')
  check('snapshot keeps the proof + agreement', S().signUpRequests.find((r) => r.id === target.id)?.attachment?.name === 'transfer.png')
  check('audit: SIGNUP_APPROVED', S().systemLogs.some((l) => l.action === 'SIGNUP_APPROVED' && l.summary.includes('ONBOARD TESTER')))
  S().deleteSignUpRequest(target.id)
  check('resolved ticket deletable', !S().signUpRequests.some((r) => r.id === target.id))
}

console.log('\n=== 7 · Legacy submissions stay compatible ===')
{
  const legacy = S().submitSignUpRequest({ name: 'LEGACY SIGNUP', email: 'legacy@kgf.example', intendedAmount: 5000 })
  check('no agreedAt / attachment → still PENDING', legacy.status === 'PENDING' && legacy.agreedAt === undefined && legacy.attachment === undefined)
  check('reject path intact', S().resolveSignUpRequest(legacy.id, 'REJECTED', { adminNote: 'n/a' }).ok === true)
}

console.log('\n=== 8 · Copy constants (verbatim spec text) ===')
{
  check('agreement has 10 sections', AGREEMENT_SECTIONS.length === 10)
  check('agreement intro has 2 paragraphs', AGREEMENT_INTRO.length === 2)
  check('§2 designated bank holder', ONBOARDING_BANK_DETAILS.accountHolder === 'Sarthak Bikram Thapa')
  check('§2 designated bank', ONBOARDING_BANK_DETAILS.bank === 'Everest Bank Limited')
  check('§2 designated account number', ONBOARDING_BANK_DETAILS.accountNumber === '01200501209520')
  check('§2 bullets mirror the designated account', JSON.stringify((AGREEMENT_SECTIONS[1]?.blocks[1] as { items?: string[] }).items ?? []) === JSON.stringify([
    `Account Holder: ${ONBOARDING_BANK_DETAILS.accountHolder}`,
    `Bank: ${ONBOARDING_BANK_DETAILS.bank}`,
    `Account Number: ${ONBOARDING_BANK_DETAILS.accountNumber}`,
  ]))
  check('confirmation message verbatim (curly apostrophes intact)', ONBOARDING_CONFIRMATION.startsWith('Thank you for being part of King’s Growth Fund.') && ONBOARDING_CONFIRMATION.endsWith("please don’t hesitate to get in touch."))
  check('onboarding subtitle verbatim', ONBOARDING_SUBTITLE.startsWith('This form is used to submit new investments in the fund.') && ONBOARDING_SUBTITLE.endsWith('you will officially be onboarded as a KGF investor.'))
}

console.log('\n=== 9 · Invariant sweep ===')
{
  check('no duplicate team ids', new Set(S().teamMembers.map((m) => m.id)).size === S().teamMembers.length)
  check('no duplicate sign-up ids', new Set(S().signUpRequests.map((r) => r.id)).size === S().signUpRequests.length)
  check('system log cap respected', S().systemLogs.length <= 1000)
}

console.log(failures === 0 ? '\nONBOARDING — ALL CHECKS PASSED ✅' : `\nONBOARDING — ${failures} CHECK(S) FAILED ❌`)
process.exit(failures === 0 ? 0 : 1)
// Make this file a module (unique top-level scope) — keeps tsc clean.
export {}
