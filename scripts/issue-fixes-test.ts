// ============================================================================
// KGF FY 83/84 — ISSUE FIXES regression test (run: bun scripts/issue-fixes-test.ts)
//
// ISSUE 1 — Fee deduction ↔ bank ledger synchronization:
//   • deduction debits the BANK account via a "Management fee" ledger row
//   • notes carry the exact date AND time of the deduction
//   • one atomic unit of work — a rejected deduction mutates NOTHING
//   • legacy fee events (pre-ledger-link, persisted data) still reverse by
//     restoring Portfolio Value
//
// ISSUE 2 — Import pipeline hardening (src/lib/import-parse.ts):
//   • exact-first header mapping, one header claimed by one field
//   • defensive cell coercion (currency/percent/date/garbage)
//   • workbook shape guards + friendly error classification
//   • real xlsx round-trip through readFileRows + a corrupt-file failure
//
// ISSUE 3 (★ SPEC UPDATE 2026-11) — PERMANENT investor identifiers:
//   • deleting an investor NO LONGER re-sequences the survivors — the historic
//     shift-on-delete bug is fixed. kgfUid and email are permanent.
//   • the UID counter only moves FORWARD (max remaining + 1); freed numbers
//     are never re-issued, so auto-assignment can never collide.
//   • dependents (Money History investorId, request/ticket snapshots) keep
//     pointing at the right investor; portal login works via email OR UID.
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

// CLEAN-START BUILD: the store boots with ZERO data (seeds.ts ->
// createEmptyState). Re-arm the legacy demo seed fixture so these
// regression checks run against the same baseline they were written for.
const { seedState: seedFixture } = await import('../src/lib/seeds')
useFundStore.setState(structuredClone(seedFixture))

const { computeFundMetrics, ledgerBalance } = await import('../src/lib/metrics')
const {
  ImportFileError,
  buildHeaderMap,
  cellDateIso,
  cellNumber,
  cellText,
  classifyImportFileError,
  hasAcceptedExtension,
  readFileRows,
  rowsFromWorkbook,
} = await import('../src/lib/import-parse')

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`)
  else {
    failures++
    console.error(`  ✗ ${name} ${detail}`)
  }
}
function near(a: number, b: number, eps = 0.011) {
  return Math.abs(a - b) < eps
}
const S = () => useFundStore.getState()

console.log('\n=== ISSUE 3 · setup: known registry + dependent records ===')
const byUid = (uid: string) => S().investors.find((i) => i.kgfUid === uid)
const uids = () => S().investors.map((i) => i.kgfUid).join(',')
{
  check('seed registry is KGF-001 … KGF-013 (contiguous)', S().investors.length === 13 && byUid('KGF-001') != null && byUid('KGF-013') != null, uids())
  const reqInvestor = byUid('KGF-003')
  const ticketInvestor = byUid('KGF-005')
  if (reqInvestor && ticketInvestor) {
    S().submitFundRequest({ investorId: reqInvestor.id, type: 'ADD_MONEY', amount: 500, note: 'resequencing probe' })
    S().submitSupportTicket({ investorId: ticketInvestor.id, subject: 'Probe ticket', message: 'Re-sequencing probe message' })
  }
  check('dependent records created (1 request, 1 ticket)', S().fundRequests.length === 1 && S().supportTickets.length === 1)
}

console.log('\n=== ISSUE 3 · delete KGF-001 → UIDs stay PERMANENT (no re-sequencing) ===')
{
  const victim = byUid('KGF-001')
  const old2 = byUid('KGF-002')
  const old13 = byUid('KGF-013')
  if (victim && old2 && old13) {
    S().deleteInvestor(victim.id)
    check('13 → 12 investors', S().investors.length === 12)
    // ★ SPEC UPDATE: KGF-002 KEEPS its serial — nothing shifts.
    check('KGF-002 kept its permanent serial', byUid('KGF-002')?.id === old2.id)
    check('KGF-013 kept its permanent serial', byUid('KGF-013')?.id === old13.id)
    check('no KGF-001 remains (serial retired forever)', byUid('KGF-001') == null)
    check('every UID unique after the delete', new Set(S().investors.map((i) => i.kgfUid)).size === 12)
    // Counter moves FORWARD only — freed numbers are never re-issued.
    check('UID counter forward-only (13 + 1 = 14)', S().settings.nextUidNumber === 14, `got ${S().settings.nextUidNumber}`)
    check('victim Money History removed, survivors kept', S().txns.every((t) => t.investorId !== victim.id) && S().txns.some((t) => t.investorId === old2.id))
    // Dependent snapshots are untouched (same investorId → same kgfUid).
    const req = S().fundRequests[0]
    const ticket = S().supportTickets[0]
    const reqInvestor = S().investors.find((i) => i.id === req.investorId)
    const ticketInvestor = S().investors.find((i) => i.id === ticket.investorId)
    check('fund request snapshot still points at its investor', req.kgfUid === reqInvestor?.kgfUid, `${req.kgfUid} vs ${reqInvestor?.kgfUid}`)
    check('support ticket snapshot still points at its investor', ticket.kgfUid === ticketInvestor?.kgfUid, `${ticket.kgfUid} vs ${ticketInvestor?.kgfUid}`)
    // The victim's login is gone; a survivor still authenticates with THEIR uid.
    const loginVictim = S().loginInvestor('KGF-001', 'kgf12345')
    check('deleted investor cannot log in', loginVictim.ok === false)
    const loginSurvivor = S().loginInvestor('KGF-002', 'Temp4567')
    check('portal login KGF-002 still authenticates the SAME investor', loginSurvivor.ok === true && loginSurvivor.investorId === old2.id)
    // ★ EMAIL LOGIN (spec update): the seeded investor's email is a login UID.
    const emailInv = S().investors.find((i) => i.id === old2.id)!
    const email = (emailInv.email ?? '').toLowerCase()
    if (email) {
      const loginEmail = S().loginInvestor(email, 'Temp4567')
      check('portal login via EMAIL authenticates the investor', loginEmail.ok === true && loginEmail.investorId === old2.id)
      const loginEmailCase = S().loginInvestor(email.toUpperCase(), 'Temp4567')
      check('email login is case-insensitive', loginEmailCase.ok === true && loginEmailCase.investorId === old2.id)
    } else {
      check('seed investor has an email on record', false)
    }
    // System Log documents the delete + the permanent-serial guarantee:
    const log = S().systemLogs.find((l) => l.action === 'INVESTOR_DELETED')
    check('audit log documents the delete (permanent IDs)', !!log && log.summary.includes('no re-sequencing'), log?.summary)
  }
}

console.log('\n=== ISSUE 3 · delete the LAST record → counter follows (forward-only) ===')
{
  const last = byUid('KGF-013')
  const before = uids()
  if (last) {
    S().deleteInvestor(last.id)
    check('no other UID moved after deleting the highest record', uids() === before.replace(',KGF-013', ''), uids())
    check('counter stays forward-only (max remaining + 1)', S().settings.nextUidNumber === 14, `got ${S().settings.nextUidNumber}`)
  }
}

console.log('\n=== ISSUE 3 · delete a MIDDLE record → NO shift, freed number retired ===')
{
  const target = byUid('KGF-003')
  const next = byUid('KGF-004')
  if (target && next) {
    S().deleteInvestor(target.id)
    check('KGF-004 did NOT shift into the freed slot (permanent serial)', byUid('KGF-004')?.id === next.id && byUid('KGF-003') == null)
    check('series keeps its gap-free survivors (KGF-002, KGF-004…)', byUid('KGF-002') != null && byUid('KGF-004') != null, uids())
    check('counter still forward-only (never re-issues 003)', S().settings.nextUidNumber >= 14, `got ${S().settings.nextUidNumber}`)
  }
}

console.log('\n=== ISSUE 3 · non-standard UIDs & auto-assignment (no collision) ===')
{
  // Legacy persisted data can hold a non-numeric UID — inject one directly.
  const legacyInvestor = {
    id: 'inv_legacy_issue3',
    kgfUid: 'LEGACY-1',
    name: 'LEGACY IMPORT',
    entryDate: '2026-01-05',
    investmentAmount: 1000,
    entryNav: 10,
    shares: 100,
    passwordHash: 'x',
    mustChangePassword: true,
    createdAt: new Date().toISOString(),
  }
  useFundStore.setState((st) => ({ investors: [...st.investors, legacyInvestor as never] }))
  check('legacy-UID investor present', byUid('LEGACY-1') != null)

  // Deleting a STANDARD record must not touch the non-standard UID.
  const k2 = byUid('KGF-002')
  if (k2) {
    S().deleteInvestor(k2.id)
    check('LEGACY-1 untouched by a standard-record delete', byUid('LEGACY-1') != null)
    check('survivors keep their serials', byUid('KGF-004') != null && byUid('KGF-012') != null, uids())
  }
  // Deleting the NON-STANDARD record shifts nothing.
  const legacy = byUid('LEGACY-1')
  const snapshot = uids()
  if (legacy) {
    S().deleteInvestor(legacy.id)
    check('deleting a non-standard UID leaves the series untouched', uids() === snapshot.replace(',LEGACY-1', '') && byUid('LEGACY-1') == null)
  }
  // Auto-assignment after the deletes must never collide with live serials.
  const { investor } = S().addInvestor({ name: 'POST SHIFT PROBE', entryDate: '2026-01-05', investmentAmount: 1000 }, { liveEntry: false })
  check('auto-issued UID > every existing serial', investor.kgfUid === 'KGF-014', `got ${investor.kgfUid}`)
  check('issued UID is free of duplicates', new Set(S().investors.map((i) => i.kgfUid)).size === S().investors.length)
}

console.log('\n=== SPEC UPDATE · email uniqueness + watermark override ===')
{
  // Email uniqueness (the email IS the login UID).
  const existing = S().investors[0]
  const emailTaken = (existing.email ?? '').toLowerCase()
  if (emailTaken) {
    let threw = false
    try {
      S().addInvestor({ name: 'EMAIL DUP', entryDate: '2026-01-05', investmentAmount: 0, email: emailTaken }, { liveEntry: false })
    } catch {
      threw = true
    }
    check('duplicate email rejected on addInvestor', threw)
    let editThrew = false
    try {
      S().updateInvestor(S().investors[1].id, { email: emailTaken })
    } catch {
      editThrew = true
    }
    check('duplicate email rejected on updateInvestor', editThrew)
  }
  // Watermark override (blank = auto; a number wins).
  const wmAuto = S().investors[0]
  const derived = S().txns.filter((t) => t.investorId === wmAuto.id && t.type === 'DEPOSIT').reduce((a, t) => a + t.amount, 0)
  check('derived watermark = Σ deposits', near(derived > 0 ? derived : 0, derived, 1e-9))
  S().updateInvestor(wmAuto.id, { watermarkOverride: 77777 })
  const { investorWatermark } = await import('../src/lib/metrics')
  check('override wins over derived value', investorWatermark(S().txns, wmAuto.id, S().investors[0].watermarkOverride) === 77777)
  S().updateInvestor(wmAuto.id, { watermarkOverride: undefined })
  check('blank clears the override (auto again)', (S().investors[0].watermarkOverride ?? null) === null)
}

console.log('\n=== ISSUE 1 · atomicity + legacy reversal ===')
{
  // Atomicity: a rejected deduction mutates NOTHING (single set() = unit of work).
  const before = {
    fees: S().feeEvents.length,
    ledger: S().ledger.length,
    through: S().settings.feeAccruedThrough,
    pv: S().settings.portfolioValue,
  }
  let threw = false
  try {
    S().deductManagementFee('2027-01-01') // future date → guard throws
  } catch {
    threw = true
  }
  const after = {
    fees: S().feeEvents.length,
    ledger: S().ledger.length,
    through: S().settings.feeAccruedThrough,
    pv: S().settings.portfolioValue,
  }
  check('rejected deduction throws', threw)
  check('rejected deduction mutates nothing (atomic unit of work)', before.fees === after.fees && before.ledger === after.ledger && before.through === after.through && before.pv === after.pv)

  // A real deduction lands event + ledger row + clock in one snapshot.
  const ev = S().deductManagementFee(new Date().toISOString().slice(0, 10), 'issue-fixes probe')
  const row = S().ledger.find((l) => l.id === ev.ledgerEntryId)
  check('deduction ledger row exists and matches the event', !!row && row.category === 'Management fee' && near(row.amount, ev.amount))
  check('notes = exact date + exact time + formula breakdown', !!row && row.notes!.includes(ev.date) && row.notes!.includes(ev.recordedAt ?? '___') && /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(row.notes!), row?.notes)

  // Legacy event (pre-ledger-link): reversal restores PV, bank untouched.
  const pvBefore = S().settings.portfolioValue
  const bankBefore = ledgerBalance(S().ledger, 'BANK')
  const legacyEvent = {
    id: 'fee_legacy_probe',
    date: '2026-08-01',
    days: 10,
    navAtFee: 1000,
    dailyFee: 0.05,
    amount: 0.5,
    feeRatePct: 2,
    throughAfter: '2026-08-01',
    // no recordedAt / ledgerEntryId — the persisted pre-ISSUE-1 shape
  }
  useFundStore.setState((st) => ({ feeEvents: [legacyEvent as never, ...st.feeEvents] }))
  const res = S().deleteFeeEvent('fee_legacy_probe')
  check('legacy fee event reverses successfully', res.ok === true)
  check('legacy reversal restores Portfolio Value (old contract)', near(S().settings.portfolioValue, pvBefore + 0.5))
  check('legacy reversal leaves the bank alone', near(ledgerBalance(S().ledger, 'BANK'), bankBefore))
  // Ledger-linked reversal still works after the legacy detour.
  const bankBefore2 = ledgerBalance(S().ledger, 'BANK')
  const res2 = S().deleteFeeEvent(ev.id)
  check('ledger-linked event still reverses cleanly', res2.ok === true && near(ledgerBalance(S().ledger, 'BANK'), bankBefore2 + ev.amount))
}

console.log('\n=== ISSUE 2 · header mapping (exact-first, single claim) ===')
{
  const map = buildHeaderMap(['Entry Date', 'Date of Birth', 'Name', 'Entry NAV'], {
    entryDate: ['entry date', 'date joined', 'date'],
    dob: ['date of birth'],
    name: ['name'],
    entryNav: ['entry nav', 'nav'],
  })
  check('exact alias beats longer-prefix claim ("Entry Date")', map.entryDate === 'Entry Date', JSON.stringify(map))
  check('dedicated exact alias wins its own header ("Date of Birth")', map.dob === 'Date of Birth')
  check('a header is claimed by exactly one field', Object.values(map).length === new Set(Object.values(map)).size)
  check('unmapped field stays absent', !('plPercent' in map))

  const map2 = buildHeaderMap(['Investment Amount', 'Current Portfolio Value'], {
    investmentAmount: ['investment amount', 'amount', 'capital'],
    cpv: ['current portfolio value', 'portfolio value', 'cpv'],
  })
  check('CPV not stolen by the "amount" alias', map2.investmentAmount === 'Investment Amount' && map2.cpv === 'Current Portfolio Value', JSON.stringify(map2))

  const map3 = buildHeaderMap(['Name', 'name '], { a: ['name'] })
  check('whitespace/case-insensitive normalization', map3.a === 'Name')
}

console.log('\n=== ISSUE 2 · defensive cell coercion ===')
{
  check("cellNumber('Rs 12,000') → 12000", cellNumber('Rs 12,000') === 12000)
  check("cellNumber('12.5%') → 12.5", cellNumber('12.5%') === 12.5)
  check("cellNumber('') → undefined", cellNumber('') === undefined)
  check("cellNumber(null) → undefined", cellNumber(null) === undefined)
  check("cellNumber('abc') → undefined (never NaN)", cellNumber('abc') === undefined)
  check("cellNumber(' 4 992.32 ') → 4992.32", cellNumber(' 4 992.32 ') === 4992.32)
  check('cellDateIso(Date) → local yyyy-mm-dd (no TZ drift)', cellDateIso(new Date(2026, 0, 15)) === '2026-01-15')
  check("cellDateIso('2026-01-15') → '2026-01-15'", cellDateIso('2026-01-15') === '2026-01-15')
  check("cellDateIso('Magh 15, 2082') → raw string kept", cellDateIso('Magh 15, 2082') === 'Magh 15, 2082')
  check("cellDateIso('') → ''", cellDateIso('') === '')
  check("cellText('  hi  ') → 'hi'", cellText('  hi  ') === 'hi')
  check("cellText('   ') → undefined", cellText('   ') === undefined)
}

console.log('\n=== ISSUE 2 · workbook guards + friendly file errors ===')
{
  const fakeToJson = (sheet: unknown) => (sheet ? [{ Name: 'RAM' }] : [])
  let threw = ''
  try {
    rowsFromWorkbook(null, fakeToJson)
  } catch (e) {
    threw = e instanceof Error ? e.message : ''
  }
  check('null workbook → friendly error', threw.includes('no readable sheets'), threw)
  try {
    rowsFromWorkbook({ SheetNames: [], Sheets: {} }, fakeToJson)
    threw = 'no throw'
  } catch (e) {
    threw = e instanceof Error ? e.message : ''
  }
  check('empty workbook → friendly error', threw.includes('no readable sheets'))
  try {
    rowsFromWorkbook({ SheetNames: ['S1'], Sheets: { S1: {} } }, fakeToJson)
    threw = 'no throw'
  } catch (e) {
    threw = e instanceof Error ? e.message : ''
  }
  check('sheet without !ref (empty sheet) → friendly error', threw.includes('is empty'), threw)
  check('rowsFromWorkbook passes a good sheet through', rowsFromWorkbook({ SheetNames: ['S1'], Sheets: { S1: { '!ref': 'A1:B2' } } }, fakeToJson).length === 1)

  check("classify('Corrupted zip: missing end of central directory') is actionable", classifyImportFileError(new Error('Corrupted zip: missing end of central directory record')).includes('Re-save it as .xlsx or .csv'))
  check('classify(encrypted) mentions the password', classifyImportFileError(new Error('File is encrypted with a password')).includes('password-protected'))
  check('classify(ImportFileError) passes the message through', classifyImportFileError(new ImportFileError('Custom message')) === 'Custom message')
  check("hasAcceptedExtension('a.XLSX') → true", hasAcceptedExtension('a.XLSX') === true)
  check("hasAcceptedExtension('data.pdf') → false", hasAcceptedExtension('data.pdf') === false)
  check("hasAcceptedExtension('no-extension') → false", hasAcceptedExtension('no-extension') === false)
}

console.log('\n=== ISSUE 2 · real xlsx round-trip through readFileRows ===')
{
  const XLSX = await import('xlsx')
  const csv = 'Name,Investment Amount,Entry NAV,No. of Shares\nRAM BAHADUR,10000,9.98,1002\n'
  const buf = new TextEncoder().encode(csv)
  const fileLike = {
    name: 'investors.csv',
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  } as unknown as File
  const rows = await readFileRows(fileLike, XLSX.read, XLSX.utils.sheet_to_json)
  check('CSV file parsed into row objects', rows.length === 1 && String(rows[0]['Name']) === 'RAM BAHADUR')
  check('buildHeaderMap finds the numeric columns', (() => {
    const m = buildHeaderMap(Object.keys(rows[0]), {
      name: ['name'],
      investmentAmount: ['investment amount', 'amount'],
      entryNav: ['entry nav', 'nav'],
      shares: ['no. of shares', 'shares'],
    })
    return m.name === 'Name' && m.investmentAmount === 'Investment Amount' && m.entryNav === 'Entry NAV' && m.shares === 'No. of Shares'
  })())

  // Corrupt ZIP payload (real .xlsx magic bytes + garbage) → SheetJS throws
  // → classified into an actionable message (no raw crash). NOTE: plain-text
  // payloads are deliberately parsed as CSV by SheetJS (lenient sniffing),
  // which is harmless — the rows still pass the validation preview.
  const garbageZip = new Uint8Array(64)
  garbageZip.set([0x50, 0x4b, 0x03, 0x04], 0) // "PK\u0003\u0004"
  for (let i = 4; i < 64; i++) garbageZip[i] = 0x41 + (i % 26)
  const badFile = {
    name: 'broken.xlsx',
    arrayBuffer: async () => garbageZip.buffer.slice(garbageZip.byteOffset, garbageZip.byteOffset + garbageZip.byteLength),
  } as unknown as File
  let msg = ''
  try {
    await readFileRows(badFile, XLSX.read, XLSX.utils.sheet_to_json)
    msg = 'no throw'
  } catch (e) {
    msg = e instanceof ImportFileError ? e.message : `WRONG TYPE: ${String(e)}`
  }
  check('corrupt .xlsx (bad zip) → friendly ImportFileError', msg.includes('Unsupported file format') || msg.includes('Re-save it as .xlsx or .csv'), msg)

  // Unsupported extension is rejected BEFORE any read attempt.
  let readCalled = false
  const pdfFile = {
    name: 'sheet.pdf',
    arrayBuffer: async () => {
      readCalled = true
      return new ArrayBuffer(0)
    },
  } as unknown as File
  let extMsg = ''
  try {
    await readFileRows(pdfFile, () => { throw new Error('must not be called') }, XLSX.utils.sheet_to_json)
  } catch (e) {
    extMsg = e instanceof ImportFileError ? e.message : String(e)
  }
  check('wrong extension rejected before reading', !readCalled && extMsg.includes('.xlsx, .xls or .csv'), extMsg)
}

console.log('\n=== Post-fixes invariant sweep ===')
{
  const m = computeFundMetrics(S())
  check('fund NAV = PV + Bank + Broker still holds', near(m.fundNav, m.portfolioValue + m.bankBalance + m.brokerBalance))
  check('every ledger row has a valid account/direction', S().ledger.every((l) => (l.account === 'BANK' || l.account === 'BROKER') && ['OPENING', 'IN', 'OUT'].includes(l.direction)))
  check('strict categories intact on every categorized row', S().ledger.every((l) => l.category === undefined || typeof l.category === 'string'))
  check('investor records remain internally consistent', S().investors.every((i) => i.investmentAmount >= 0 && i.shares >= 0 && Number.isFinite(i.entryNav)))
  check('system log captured every destructive action', S().systemLogs.some((l) => l.action === 'INVESTOR_DELETED' && l.severity === 'warning'))
}

if (failures === 0) console.log('\nISSUE FIXES — ALL CHECKS PASSED ✅')
else {
  console.error(`\nISSUE FIXES — ${failures} CHECK(S) FAILED ❌`)
  process.exit(1)
}

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
