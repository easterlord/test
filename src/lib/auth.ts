/* ============================================================
   KGF FY 83/84 — Client-side auth helpers (DEMO GRADE)
   ------------------------------------------------------------
   ⚠️ This module is the ONLY place that touches passwords.
   It intentionally contains no crypto dependencies so it runs
   in the browser and in Node (tests / migration).

   🔐 PRODUCTION SWAP (see IMPLEMENTATION_GUIDE.md §2):
   Replace hashPassword() with Supabase (supabase.auth) or
   Firebase Auth (firebase/auth) — the store keeps only a
   passwordHash string, so the storage shape does not change.
   ============================================================ */

/** FNV-1a 32-bit → hex, iterated with a KGF salt. Demo-only; NOT bcrypt. */
export function hashPassword(password: string): string {
  const salted = `kgf-fy83/84::${password}`;
  let h1 = 0x811c9dc5;
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < salted.length; i++) {
      h1 ^= salted.charCodeAt(i) + round;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
    }
  }
  return h1.toString(16).padStart(8, "0") + (h1 >>> 16).toString(16).padStart(4, "0");
}

/** Random readable temporary password, e.g. "KGF-k7Rp2m9Q" */
export function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `KGF-${out}`;
}

/** Minimum policy for a new investor-chosen password */
export const MIN_PASSWORD_LENGTH = 6;

export function passwordIssue(pw: string): string | null {
  if (pw.length < MIN_PASSWORD_LENGTH)
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw))
    return "Password must contain both letters and numbers.";
  return null;
}
