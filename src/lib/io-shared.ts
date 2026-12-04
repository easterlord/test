/* ============================================================
   KGF FY 83/84 — Shared spreadsheet parsing engine
   ------------------------------------------------------------
   Used by the spreadsheet importers (investor-import-dialog,
   trade-import-dialog). SheetJS (xlsx) makes one code path handle
   .xlsx/.xls/.csv.

   Hardened against the common "import didn't populate values"
   failures:
   · header matching is case/spacing/punctuation-insensitive
     with alias tables (NAME, KGF UID, EMAIL ADDRESS, …)
   · numbers tolerate "Rs 1,23,456.00", "1 234,56", "(500)",
     "12.5%", "NPR 800" and full-width digits
   · dates accept JS Date cells, Excel serials, ISO, D/M/Y and
     M/D/Y text; Bikram Sambat falls back to today with a notice
   ============================================================ */

import * as XLSX from "xlsx";

/** Read a File (.xlsx / .xls / .csv) into an array of objects keyed by raw header */
export async function readSheetRows(file: File): Promise<Record<string, unknown>[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];
  // defval "" keeps empty cells so column positions stay stable
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
}

/** Lowercase, collapse spaces, strip punctuation — "No. of Shares" ≈ "no of shares" */
function headerKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d"'_().:/\\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Map a spreadsheet row (object keyed by raw header) through an alias table */
export function canonicalizeRow(
  row: Record<string, unknown>,
  aliases: Record<string, string>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(row)) {
    const key = aliases[headerKey(rawKey)];
    // First header wins — keeps "Watermark" from clobbering an earlier column
    if (key && out[key] === undefined) out[key] = value;
  }
  return out;
}

/**
 * Normalize a date cell to yyyy-MM-dd.
 * Handles: JS Date (cellDates), Excel serial numbers, ISO strings,
 * "DD/MM/YYYY" and "MM/DD/YYYY" text. Nepali (Bikram Sambat) dates
 * such as "Magh 15, 2082" cannot be converted offline — they fall
 * back to today and are reported as an import warning.
 */
export function toISODate(value: unknown): { iso: string | null; warning?: string } {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return { iso: `${y}-${m}-${d}` };
  }
  if (typeof value === "number" && value > 20000 && value < 80000) {
    // Excel serial date (1900 epoch)
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) {
      const y = parsed.y;
      const m = String(parsed.m).padStart(2, "0");
      const d = String(parsed.d).padStart(2, "0");
      return { iso: `${y}-${m}-${d}` };
    }
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return { iso: null };
    // Already ISO?
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
    if (isoMatch) return { iso: isoMatch[0] };
    // Contains Nepali month names → BS date, not convertible offline
    if (
      /[A-Za-z]{3,}/.test(trimmed) &&
      /\d{4}/.test(trimmed) &&
      !/\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}/.test(trimmed)
    ) {
      return {
        iso: null,
        warning: `Bikram Sambat date “${trimmed}” kept as today — adjust manually.`,
      };
    }
    // DD/MM/YYYY or MM/DD/YYYY
    const slash = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/.exec(trimmed);
    if (slash) {
      let [, a, b, yRaw] = slash;
      let day = Number(a);
      let month = Number(b);
      // If first part looks like a month, treat as MM/DD/YYYY
      if (day > 12 && month <= 12) {
        [day, month] = [month, day];
      }
      let year = Number(yRaw);
      if (year < 100) year += 2000;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return {
          iso: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        };
      }
    }
    const native = new Date(trimmed);
    if (!Number.isNaN(native.getTime())) {
      const y = native.getFullYear();
      const m = String(native.getMonth() + 1).padStart(2, "0");
      const d = String(native.getDate()).padStart(2, "0");
      return { iso: `${y}-${m}-${d}` };
    }
  }
  return { iso: null };
}

/** Full-width digits → ASCII so "１２３" parses */
function toAsciiDigits(s: string): string {
  return s.replace(/[\uFF10-\uFF19]/g, (d) =>
    String.fromCharCode(d.charCodeAt(0) - 0xff10 + 48)
  );
}

/**
 * Parse a numeric cell that may carry commas, currency text, spaces or
 * parentheses negatives: "Rs 1,23,456.00" → 123456 · "(500)" → −500 ·
 * "1 234,56" → 1234.56 · "12.5%" → 12.5
 */
export function toNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value !== "string") return 0;
  let s = toAsciiDigits(value).trim();
  if (!s) return 0;
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/[^\d.\-]/g, ""));
  s = s.replace(/[()]/g, " ");
  s = s.replace(/(rs|npr|nrp|usd|USD|Rs|％|%)/g, " ");
  s = s.replace(/\s/g, "");
  // Nepali/Indian grouping (1,23,456.00) and European decimal (1.234,56)
  if (/,\d{2}$/.test(s) && /\.\d{3}(\.\d{3})*,/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else {
    s = s.replace(/,/g, "");
  }
  const parsed = Number(s);
  if (!Number.isFinite(parsed)) return 0;
  return negative ? -Math.abs(parsed) : parsed;
}

/** Parse a percent cell: "12.5%", "0.125" (≤1 with % column semantics), "12.5" */
export function toPercent(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const s = toAsciiDigits(String(value)).trim();
  if (!s) return null;
  const hasPct = /%|％/.test(s);
  const n = toNumber(s);
  if (!Number.isFinite(n) || (n === 0 && !hasPct && !/\d/.test(s))) return null;
  return n;
}

/** Parse "1:2.5", "1 : 2.5", "2.5" → 2.5 (the x of "1 : x") */
export function toRiskReward(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  const s = toAsciiDigits(String(value)).trim();
  if (!s) return null;
  const m = /^1\s*[:／/]\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (m) return Number(m[1]) || null;
  const n = toNumber(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Build a template CSV string with \uFEFF BOM so Excel opens it cleanly */
export function templateCsv(header: string, example: string): string {
  return "\uFEFF" + header + "\n" + example + "\n";
}
