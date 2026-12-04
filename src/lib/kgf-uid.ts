/* ============================================================
   KGF FY 83/84 — KGF UID utilities
   The KGF UID ("KGF-001") replaced the old numeric SN. It is
   the unique identifier of an investor identity AND their
   investor-portal login ID.
   ============================================================ */

import type { Investor } from "@/lib/types";

const UID_PREFIX = "KGF-";
const UID_PAD = 3;

/** 1 → "KGF-001" · 1042 → "KGF-1042" */
export function formatKgfUid(n: number): string {
  return `${UID_PREFIX}${String(Math.max(1, Math.floor(n))).padStart(UID_PAD, "0")}`;
}

/** "KGF-007" → 7 · malformed → null */
export function parseKgfUid(value: string): number | null {
  const m = new RegExp(`^${UID_PREFIX}(\\d+)$`, "i").exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Uppercase + canonical spacing for comparisons ("kgf-7" ≈ "KGF-007") */
export function normalizeKgfUid(value: string): string {
  const n = parseKgfUid(value);
  return n === null ? value.trim().toUpperCase() : formatKgfUid(n);
}

/** Next free KGF UID — max numeric suffix across the registry + 1 */
export function nextKgfUid(investors: Pick<Investor, "kgfUid">[]): string {
  let max = 0;
  for (const inv of investors) {
    const n = parseKgfUid(inv.kgfUid ?? "");
    if (n !== null && n > max) max = n;
  }
  return formatKgfUid(max + 1);
}

/** True when the raw sheet cell "3" / "SN 3" / "kgf-3" means KGF-003 */
export function coerceToKgfUid(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return formatKgfUid(value);
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return formatKgfUid(Number(raw));
  const stripped = raw.replace(/^SN[\s.:-]*/i, "").trim();
  if (/^\d+$/.test(stripped)) return formatKgfUid(Number(stripped));
  return normalizeKgfUid(stripped);
}
