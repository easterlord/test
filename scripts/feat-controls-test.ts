/* ============================================================================
   FEATURE — Admin Control Panel & Support upgrade test.
   Covers: social-media CRUD · NEPSE Opening Index lock/unlock · manual
   overrides (Latest NEPSE Index / FY Opening NAV) · resolveSupportTicket
   with a composed reply · ticket contact snapshots · persist v10 migration.
   Run: bun scripts/feat-controls-test.ts
   ========================================================================== */

// ---- localStorage shim (must precede the store import; Map-backed so the
// ---- persist migration check can actually round-trip a legacy payload) ----
const shimStore = new Map<string, string>()
const shim = {
  getItem: (k: string) => shimStore.get(k) ?? null,
  setItem: (k: string, v: string) => shimStore.set(k, String(v)),
  removeItem: (k: string) => shimStore.delete(k),
  clear: () => shimStore.clear(),
  key: (i: number) => Array.from(shimStore.keys())[i] ?? null,
  get length() {
    return shimStore.size
  },
}
;(globalThis as unknown as { localStorage: unknown }).localStorage = shim

const { useFundStore } = await import('../src/lib/store')

// CLEAN-START BUILD: the store boots with ZERO data (seeds.ts ->
// createEmptyState). Re-arm the legacy demo seed fixture so these
// regression checks run against the same baseline they were written for.
const { seedState: seedFixture } = await import('../src/lib/seeds')
useFundStore.setState(structuredClone(seedFixture))


let failures = 0
function check(label: string, ok: boolean, detail = ''): void {
  if (ok) console.log(`  ✓ ${label}`)
  else {
    failures += 1
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`)
  }
}
function S() {
  return useFundStore.getState()
}

console.log('\n=== Setup · fresh seed ===')
{
  const s = S()
  check('seeded socialLinks has 6 official platforms', s.socialLinks.length === 6, `got ${s.socialLinks.length}`)
  check('opening index seeded LOCKED at 2599.43', s.settings.nepseOpeningIndex === 2599.43 && s.settings.nepseOpeningIndexLocked === true)
  check('latest index seeded 2664.06', s.settings.latestNepseIndex === 2664.06)
  check('FY opening NAV seeded 8.86', s.settings.fyOpeningNav === 8.86)
}

console.log('\n=== Social Media Management · CRUD ===')
{
  const s = S()
  const link = s.addSocialLink({ platform: 'WhatsApp', url: 'https://wa.me/9779800000000', handle: 'KGF help desk' })
  check('addSocialLink appends a platform', S().socialLinks.some((l) => l.id === link.id && l.platform === 'WhatsApp'))
  s.addSocialLink({ platform: 'YouTube', url: 'https://youtube.com/@kgf' })
  check('second platform appended', S().socialLinks.length === 8)
  s.updateSocialLink(link.id, { platform: 'WhatsApp Business', handle: 'KGF official desk' })
  const edited = S().socialLinks.find((l) => l.id === link.id)
  check('updateSocialLink edits label + caption, keeps url', edited?.platform === 'WhatsApp Business' && edited?.handle === 'KGF official desk' && edited?.url === 'https://wa.me/9779800000000')
  s.removeSocialLink(link.id)
  check('removeSocialLink deletes exactly one row', S().socialLinks.length === 7 && !S().socialLinks.some((l) => l.id === link.id))
  let threw = false
  try {
    s.addSocialLink({ platform: '', url: '' })
  } catch {
    threw = true
  }
  check('addSocialLink rejects empty platform/url', threw)
  const logActions = S().systemLogs.slice(0, 8).map((l) => l.action)
  check('every social change is audited', ['SOCIAL_REMOVE', 'SOCIAL_UPDATE', 'SOCIAL_ADD', 'SOCIAL_ADD'].every((a) => logActions.includes(a)), logActions.join(','))
}

console.log('\n=== NEPSE Opening Index · lock/unlock ===')
{
  const s = S()
  let threw = false
  try {
    s.setNepseOpeningIndex(2600)
  } catch {
    threw = true
  }
  check('edit REFUSED while locked', threw && S().settings.nepseOpeningIndex === 2599.43)
  s.setNepseOpeningIndexLocked(false)
  check('unlock flips the flag', S().settings.nepseOpeningIndexLocked === false)
  s.setNepseOpeningIndex(2601.5)
  check('edit accepted after unlock', S().settings.nepseOpeningIndex === 2601.5)
  let threwNeg = false
  try {
    s.setNepseOpeningIndex(-5)
  } catch {
    threwNeg = true
  }
  check('edit refuses non-positive values', threwNeg)
  s.setNepseOpeningIndexLocked(true)
  check('re-lock flips the flag back', S().settings.nepseOpeningIndexLocked === true)
  const lockLogs = S().systemLogs.filter((l) => l.action === 'NEPSE_OPENING_LOCK')
  check(
    'lock flips are audited with LOCK/UNLOCK wording',
    lockLogs.some((l) => l.summary.includes('UNLOCKED — editing enabled')) &&
      lockLogs.some((l) => l.summary.includes('LOCKED — editing disabled')),
    lockLogs.map((l) => l.summary).join(' | ')
  )
}

console.log('\n=== Manual overrides · Latest index & FY opening NAV (with the NEW lock) ===')
{
  const s = S()
  const beforeRoi = S().settings.fyOpeningNav
  s.setLatestNepseIndex(2710.24)
  check('setLatestNepseIndex stores the override (2dp)', S().settings.latestNepseIndex === 2710.24)
  // ★ SPEC UPDATE: the FY Opening NAV is LOCKED (seeded locked) — editing must
  // throw until an admin unlocks it; the lock flips are audited.
  let lockedThrow = false
  try {
    s.setFyOpeningNav(9.12)
  } catch (err) {
    lockedThrow = err instanceof Error && err.message.includes('LOCKED')
  }
  check('setFyOpeningNav refuses edits while LOCKED', lockedThrow)
  s.setFyOpeningNavLocked(false)
  check('unlock flips fyOpeningNavLocked', S().settings.fyOpeningNavLocked === false)
  s.setFyOpeningNav(9.12)
  check('setFyOpeningNav stores the override after unlock', S().settings.fyOpeningNav === 9.12 && beforeRoi === 8.86)
  let threw = false
  try {
    s.setFyOpeningNav(0)
  } catch {
    threw = true
  }
  check('setFyOpeningNav refuses zero', threw && S().settings.fyOpeningNav === 9.12)
  s.setFyOpeningNavLocked(true)
  check('re-lock flips fyOpeningNavLocked back', S().settings.fyOpeningNavLocked === true)
  const audit = S().systemLogs.slice(0, 6).map((l) => l.action)
  check(
    'overrides audited (incl. the new FY lock flips)',
    audit.includes('NEPSE_LATEST_SET') && audit.includes('FY_OPENING_NAV_SET') && audit.includes('FY_OPENING_NAV_LOCK'),
    audit.join(',')
  )
}

console.log('\n=== Support upgrade · contact snapshots + resolve-with-reply ===')
{
  const s = S()
  const inv = s.investors[0]
  const ticket = s.submitSupportTicket({ investorId: inv.id, subject: 'Statement for Baishakh', message: 'Please send my statement for the month of Baishakh.' })
  check('ticket snapshots the investor phone', ticket.investorPhone === inv.phone, `got ${ticket.investorPhone}`)
  check('ticket snapshots the investor email', ticket.investorEmail === inv.email, `got ${ticket.investorEmail}`)
  const resNoReply = s.resolveSupportTicket(ticket.id)
  check('resolve without a reply succeeds', resNoReply.ok)
  const resolved = S().supportTickets.find((t) => t.id === ticket.id)
  check('resolved ticket has no reply fields', resolved?.status === 'RESOLVED' && resolved?.adminReply === undefined && resolved?.replyAt === undefined)
  const double = s.resolveSupportTicket(ticket.id, 'late reply')
  check('re-resolving fails cleanly', double.ok === false && !!double.error)

  const inv2 = s.investors[1]
  const ticket2 = s.submitSupportTicket({ investorId: inv2.id, subject: 'Exit load question', message: 'Why was a 2% load charged on my June lot?' })
  const resWithReply = s.resolveSupportTicket(ticket2.id, 'The June lot was inside the 180-day penalty window — 2% applies per the fund rules.')
  check('resolve with a reply succeeds', resWithReply.ok)
  const resolved2 = S().supportTickets.find((t) => t.id === ticket2.id)
  check('reply stored verbatim on the ticket', resolved2?.adminReply === 'The June lot was inside the 180-day penalty window — 2% applies per the fund rules.')
  check('reply timestamp recorded', typeof resolved2?.replyAt === 'string' && !!resolved2.replyAt)
  const log = S().systemLogs.find((l) => l.action === 'TICKET_RESOLVED' && l.refId === ticket2.id)
  check('resolution log quotes the reply', !!log && (log.summary ?? '').includes('reply sent'), log?.summary)
}

console.log('\n=== Migration v10 · legacy persisted state ===')
{
  // Simulate a browser that last wrote under persist v6 (before the control
  // panel existed) and ask the store to rehydrate through the real migrate().
  const legacy = {
    state: {
      investors: [],
      txns: [],
      trades: [],
      ledger: [],
      feeEvents: [],
      systemLogs: [],
      settings: {
        portfolioValue: 100,
        benchmarkReturn: 0,
        sectors: [],
        nextUidNumber: 1,
        penaltyWindowDays: 180,
        managementFeePct: 2,
        feeTrackingStart: '2026-01-05',
        feeAccruedThrough: null,
      },
    },
    version: 6,
  }
  // CLEAN-START: the persist key is now kgf-fund-store-v3 (v2 is orphaned).
  localStorage.setItem('kgf-fund-store-v3', JSON.stringify(legacy))
  useFundStore.persist.rehydrate()
  const s = S()
  check('migrated legacy state keeps PV', s.settings.portfolioValue === 100)
  check('migrated legacy settings gain the opening index (locked)', s.settings.nepseOpeningIndex === 2599.43 && s.settings.nepseOpeningIndexLocked === true)
  check('migrated legacy settings gain latest index + FY NAV', s.settings.latestNepseIndex === 2664.06 && s.settings.fyOpeningNav === 8.86)
  check('migrated legacy state gains a socialLinks list', Array.isArray(s.socialLinks))
}

console.log('\n────────────────────────────────────')
if (failures === 0) {
  console.log('✅ FEATURE (control panel & support) test — ALL CHECKS PASSED')
} else {
  console.error(`❌ ${failures} check(s) FAILED`)
  process.exit(1)
}

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
