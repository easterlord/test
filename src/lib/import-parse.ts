// ============================================================================
// KGF FY 83/84 — ISSUE 2: shared Excel/CSV import parsing helpers.
//
// Both import dialogs (Investors & Trades) previously carried their own
// private copies of the header-mapping / cell-coercion logic, and file-level
// failures surfaced as raw SheetJS errors ("Corrupted zip: missing ... end of
// central directory record") or crashed outright. This module is the single,
// unit-tested home for that logic:
//
//   • buildHeaderMap  — exact-match-first alias mapping (a prefix match can no
//     longer steal a header from an exact alias, and one header can never be
//     claimed by two fields).
//   • cellNumber / cellDateIso / cellText — defensive cell coercion that never
//     throws (garbage in → undefined / raw text out).
//   • rowsFromWorkbook — SheetJS workbook → array of row objects with explicit
//     guards for every empty/corrupt shape (no sheets, empty sheet, …).
//   • classifyImportFileError — maps low-level parse failures onto friendly,
//     actionable English messages (the "meaningful errors" requirement).
//   • readFileRows — end-to-end File → rows pipeline with a uniform error
//     contract (throws ImportFileError with a user-ready message).
// ============================================================================

/** User-ready import failure — message is safe to show verbatim in the UI. */
export class ImportFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportFileError'
  }
}

const ACCEPTED_EXTENSIONS = ['.xlsx', '.xls', '.csv']

/** True when the file has an extension the SheetJS reader can actually parse. */
export function hasAcceptedExtension(fileName: string): boolean {
  const lower = String(fileName ?? '').toLowerCase()
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

/**
 * Normalize a header cell for comparison: lowercase, collapse whitespace,
 * strip quotes/colons and trailing punctuation so "Entry NAV:", '"Entry NAV"'
 * and "entry  nav" all compare equal.
 */
export function normHeaderKey(h: unknown): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/["'“”‘’]/g, '')
    .replace(/[:*]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * ISSUE 2 root cause #1 — header mapping.
 * The old matcher accepted the FIRST alias whose prefix matched, so a header
 * like "Date of Birth" was grabbed by the 'date' alias for Entry Date and an
 * "Amount" alias could shadow a longer exact alias. Now: pass 1 claims EXACT
 * alias matches only; pass 2 falls back to prefix matches. A header claimed
 * by one field is never offered to another field, and within a field the
 * first alias in declaration order wins.
 */
export function buildHeaderMap(
  sampleKeys: string[],
  aliases: Record<string, string[]>
): Record<string, string> {
  const map: Record<string, string> = {}
  const claimed = new Set<string>()

  // Pass 1 — exact matches win over any prefix match.
  for (const [field, list] of Object.entries(aliases)) {
    if (map[field]) continue
    for (const rawHeader of sampleKeys) {
      if (claimed.has(rawHeader)) continue
      const n = normHeaderKey(rawHeader)
      if (!n) continue
      if (list.some((a) => n === normHeaderKey(a))) {
        map[field] = rawHeader
        claimed.add(rawHeader)
        break
      }
    }
  }

  // Pass 2 — prefix fallback for whatever is still unmapped.
  for (const [field, list] of Object.entries(aliases)) {
    if (map[field]) continue
    for (const rawHeader of sampleKeys) {
      if (claimed.has(rawHeader)) continue
      const n = normHeaderKey(rawHeader)
      if (!n) continue
      if (list.some((a) => n.startsWith(normHeaderKey(a)))) {
        map[field] = rawHeader
        claimed.add(rawHeader)
        break
      }
    }
  }

  return map
}

/**
 * Defensive numeric coercion: "" / null / undefined → undefined; strips
 * currency marks ("Rs"), thousands commas, spaces and percent signs before
 * Number(). Garbage text → undefined (never NaN, never a throw).
 */
export function cellNumber(v: unknown): number | undefined {
  if (v === '' || v == null) return undefined
  const cleaned = String(v).replace(/[,\s%Rs\u00A0]/gi, '')
  if (!cleaned) return undefined
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : undefined
}

/**
 * Date-cell coercion. Excel dates arrive as Date objects (cellDates: true) —
 * they become yyyy-mm-dd. Parseable strings become yyyy-mm-dd. Anything else
 * (e.g. the Bikram-Sambat "Magh 15, 2082") is returned trimmed as-is — the
 * app displays such raw strings untouched and its guards treat them as
 * unparseable rather than guessing a Gregorian date.
 */
export function cellDateIso(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    // toISOString would shift the calendar day for negative UTC offsets;
    // build yyyy-mm-dd from the LOCAL calendar instead.
    const y = v.getFullYear()
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  const s = String(v ?? '').trim()
  if (!s) return ''
  const parsed = new Date(s)
  if (Number.isNaN(parsed.getTime())) return s
  const y = parsed.getFullYear()
  const m = String(parsed.getMonth() + 1).padStart(2, '0')
  const d = String(parsed.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Trimmed text or undefined for blank cells. */
export function cellText(v: unknown): string | undefined {
  const s = String(v ?? '').trim()
  return s ? s : undefined
}

interface MinimalSheet {
  ['!ref']?: string
}

/**
 * SheetJS's `sheet_to_json` is heavily overloaded; typing the sheet parameter
 * as `never` lets any of its overloads be passed directly by callers while
 * the internals stay honest about what they hand over (the raw first-sheet
 * object guarded above).
 */
type SheetToJsonFn = (sheet: never, opts: { defval: string }) => Record<string, unknown>[]

/**
 * Workbook → row objects. Guards every degenerate shape the old code fed
 * straight into sheet_to_json (no sheets at all, missing first sheet, an
 * empty/!ref-less sheet) with clear ImportFileError messages instead of raw
 * SheetJS internals.
 */
export function rowsFromWorkbook(
  wb: unknown,
  sheetToJson: SheetToJsonFn
): Record<string, unknown>[] {
  const book = wb as { SheetNames?: string[]; Sheets?: Record<string, MinimalSheet> } | null
  if (!book || !Array.isArray(book.SheetNames) || book.SheetNames.length === 0 || !book.Sheets) {
    throw new ImportFileError('This file contains no readable sheets. Re-save it as .xlsx or .csv and try again.')
  }
  const first = book.SheetNames[0]
  const sheet = book.Sheets?.[first]
  if (!sheet || !sheet['!ref']) {
    throw new ImportFileError(`The first sheet ("${first}") is empty. Put your data on the first sheet and try again.`)
  }
  const rows = sheetToJson(sheet as never, { defval: '' })
  if (!Array.isArray(rows)) {
    throw new ImportFileError('Could not read any rows from the first sheet.')
  }
  return rows
}

/**
 * ISSUE 2 root cause #2 — raw library errors surfaced verbatim (or a generic
 * "Could not parse this file"). Map the known failure classes onto messages
 * that tell the admin what to DO next.
 */
export function classifyImportFileError(e: unknown): string {
  if (e instanceof ImportFileError) return e.message
  const raw = e instanceof Error ? e.message : String(e ?? '')
  const lower = raw.toLowerCase()
  if (lower.includes('encrypted') || lower.includes('password')) {
    return 'This file is password-protected. Remove the password (Save As → uncheck encryption) and try again.'
  }
  if (
    lower.includes('corrupted zip') ||
    lower.includes('end of central directory') ||
    lower.includes('bad zip') ||
    lower.includes('zip64')
  ) {
    return 'This file is not a readable Excel workbook (the file may be corrupted or misnamed). Re-save it as .xlsx or .csv and try again.'
  }
  if (lower.includes('unsupported') || lower.includes('format')) {
    return 'Unsupported file format. Accepted formats: .xlsx, .xls and .csv.'
  }
  if (lower.includes('out of memory')) {
    return 'This file is too large to import. Split it into smaller files and try again.'
  }
  return raw ? `Import failed: ${raw}` : 'Import failed: the file could not be parsed.'
}

/**
 * End-to-end File → rows pipeline used by BOTH import dialogs. Uniform error
 * contract: every failure throws ImportFileError with a user-ready message —
 * the dialogs only need one catch block.
 */
export async function readFileRows(
  file: File,
  read: (buf: ArrayBuffer, opts: { cellDates: boolean }) => unknown,
  sheetToJson: SheetToJsonFn
): Promise<Record<string, unknown>[]> {
  if (!hasAcceptedExtension(file.name)) {
    throw new ImportFileError(
      `"${file.name}" is not a supported spreadsheet. Upload a .xlsx, .xls or .csv file (or export your sheet as CSV).`
    )
  }
  let buf: ArrayBuffer
  try {
    buf = await file.arrayBuffer()
  } catch {
    throw new ImportFileError('The file could not be read. It may have been moved or deleted — pick it again.')
  }
  let wb: unknown
  try {
    wb = read(buf, { cellDates: true })
  } catch (e) {
    throw new ImportFileError(classifyImportFileError(e))
  }
  return rowsFromWorkbook(wb, sheetToJson)
}
