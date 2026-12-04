// ============================================================================
// KGF FY 83/84 — Formatting helpers, mock-crypto & CSV export
// ============================================================================

/** Rs 1,234,567.89 */
export function rs(n: number | undefined | null, decimals = 2): string {
  const v = Number(n)
  if (!Number.isFinite(v)) return 'Rs —'
  const sign = v < 0 ? '-' : ''
  const abs = Math.abs(v)
  const s = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  return `${sign}Rs ${s}`
}

/** Rs 1.2M / Rs 34.5K — compact for tight UI spots. */
export function rsCompact(n: number | undefined | null): string {
  const v = Number(n)
  if (!Number.isFinite(v)) return 'Rs —'
  const sign = v < 0 ? '-' : ''
  const abs = Math.abs(v)
  if (abs >= 1_000_000) return `${sign}Rs ${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${sign}Rs ${(abs / 1_000).toFixed(1)}K`
  return rs(v)
}

/** 12.34 */
export function pct(n: number | undefined | null, decimals = 2): string {
  const v = Number(n)
  if (!Number.isFinite(v)) return '—'
  return `${v >= 0 ? '' : '-'}${Math.abs(v).toFixed(decimals)}%`
}

/** "27 Oct 2026" for ISO dates; non-ISO strings pass through untouched (e.g. "Magh 15, 2082"). */
export function kgfDate(iso: string | undefined | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Date input value (yyyy-mm-dd) for a given ISO string / today. */
export function dateInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date()
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10)
  return d.toISOString().slice(0, 10)
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/** Round to 2dp, tolerant of garbage. */
export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}

export function round6(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 1e6) / 1e6
}

// ---------------------------------------------------------------------------
// Mock password hashing — FRONT-END DEMO ONLY.
// Real deployments MUST replace this with server-side hashing
// (Supabase Auth / Firebase Auth handle this automatically).
// See IMPLEMENTATION_GUIDE.md §2.
// ---------------------------------------------------------------------------
export function hashPassword(pw: string): string {
  const salted = `kgf-fy-83-84::${pw}`
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const big = 4294967296
  return ((h2 >>> 0) * big + (h1 >>> 0)).toString(36)
}

const TEMP_PW_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'

/** Random 8-char temporary password, e.g. "kR7mQx2P". */
export function generateTempPassword(): string {
  let out = ''
  const bytes = new Uint32Array(8)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 2 ** 32)
  }
  for (let i = 0; i < 8; i++) out += TEMP_PW_ALPHABET[bytes[i] % TEMP_PW_ALPHABET.length]
  return out
}

/** Case-insensitive name normalizer used by the Name Collision flow. */
export function normalizeName(name: string): string {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
}

// ---------------------------------------------------------------------------
// CSV export (client download)
// ---------------------------------------------------------------------------
export function exportToCsv(filename: string, headers: string[], rows: (string | number | undefined)[][]) {
  const esc = (v: string | number | undefined) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n')
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
