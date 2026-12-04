/* ============================================================
   KGF FY 83/84 — NEPSE (Nepal Stock Exchange) integration
   ------------------------------------------------------------
   Client-side helpers + the static NEPSE ticker seed list.

   ⚙️ LIVE PRICE PIPELINE
   fetchNepseQuote() → GET /api/nepse?ticker=SYMBOL
   fetchNepseIndex() → GET /api/nepse?index=1

   The actual network call happens server-side inside
   src/app/api/nepse/route.ts — that file is the single place
   where you plug in a real NEPSE API / scraper.
   Every caller must also offer a MANUAL OVERRIDE input, because
   NEPSE data can be unavailable outside market hours.
   ============================================================ */

export interface NepseTicker {
  symbol: string;
  name: string;
  /** Sector label aligned with the KGF Trade Log sectors */
  sector: string;
}

/**
 * Static seed list of NEPSE-listed securities used by ticker selects.
 * 👉 This is a curated seed, NOT live data — see IMPLEMENTATION_GUIDE.md
 *    ("NEPSE ticker list") to serve a dynamic list from /api/nepse?list=1.
 */
export const NEPSE_TICKERS: NepseTicker[] = [
  // Commercial Banks
  { symbol: "NABIL", name: "Nabil Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "NICA", name: "NIC Asia Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "GBIME", name: "Global IME Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "SCB", name: "Standard Chartered Bank Nepal", sector: "COMMERCIAL BANKING" },
  { symbol: "EBL", name: "Everest Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "HBL", name: "Himalayan Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "SBI", name: "Nepal SBI Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "NMB", name: "NMB Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "CZBIL", name: "Citizens Bank International", sector: "COMMERCIAL BANKING" },
  { symbol: "PRVU", name: "Prabhu Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "SANIMA", name: "Sanima Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "KBL", name: "Kumari Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "LBL", name: "Laxmi Sunrise Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "ADBL", name: "Agriculture Development Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "NBL", name: "Nepal Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "BOKL", name: "Bank of Kathmandu", sector: "COMMERCIAL BANKING" },
  { symbol: "NIMB", name: "Nepal Investment Mega Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "PCBL", name: "Prime Commercial Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "SBL", name: "Siddhartha Bank", sector: "COMMERCIAL BANKING" },
  { symbol: "CBL", name: "Civil Bank", sector: "COMMERCIAL BANKING" },

  // Life Insurance
  { symbol: "NLIC", name: "Nepal Life Insurance", sector: "LIFEINSU" },
  { symbol: "LICN", name: "Life Insurance Corporation Nepal", sector: "LIFEINSU" },
  { symbol: "CLI", name: "Citizen Life Insurance", sector: "LIFEINSU" },
  { symbol: "ALICL", name: "Asian Life Insurance", sector: "LIFEINSU" },
  { symbol: "SJLIC", name: "Sun Nepal Life Insurance", sector: "LIFEINSU" },
  { symbol: "JHLC", name: "Jyoti Life Insurance", sector: "LIFEINSU" },
  { symbol: "SNLI", name: "Surya Jyoti Life Insurance", sector: "LIFEINSU" },
  { symbol: "ILI", name: "Ime Life Insurance", sector: "LIFEINSU" },
  { symbol: "RLI", name: "Reliable Nepal Life Insurance", sector: "LIFEINSU" },
  { symbol: "MPFL", name: "Mahalaxmi Life Insurance", sector: "LIFEINSU" },
  { symbol: "NLICL", name: "Nepal LIC Limited", sector: "LIFEINSU" },

  // Non-Life Insurance
  { symbol: "NICL", name: "Nepal Insurance", sector: "NONLIFEINSU" },
  { symbol: "SICL", name: "Shikhar Insurance", sector: "NONLIFEINSU" },
  { symbol: "PICL", name: "Prabhu Insurance", sector: "NONLIFEINSU" },
  { symbol: "PILI", name: "Prabhu Iceu Insurance", sector: "NONLIFEINSU" },
  { symbol: "RBCL", name: "Rastriya Beema Sansthan", sector: "NONLIFEINSU" },
  { symbol: "NIL", name: "Nepal Insurance Council", sector: "NONLIFEINSU" },
  { symbol: "HEI", name: "Himalayan Everest Insurance", sector: "NONLIFEINSU" },
  { symbol: "IGI", name: "Insurance General International", sector: "NONLIFEINSU" },
  { symbol: "SAL", name: "Sagarmatha Insurance", sector: "NONLIFEINSU" },
  { symbol: "SPIL", name: "Surya general Insurance", sector: "NONLIFEINSU" },
  { symbol: "UIC", name: "United Insurance", sector: "NONLIFEINSU" },
  { symbol: "RICL", name: "Reliance Insurance", sector: "NONLIFEINSU" },

  // Microfinance
  { symbol: "RSDC", name: "Rural Microfinance Development Center", sector: "MICROFINANCE" },
  { symbol: "CBBL", name: "Chhimek Bikas Bank", sector: "MICROFINANCE" },
  { symbol: "NMFBS", name: "Nirdhan Utthan Bikas Bank", sector: "MICROFINANCE" },
  { symbol: "LBBL", name: "Laxmi Bubble Bikas Bank", sector: "MICROFINANCE" },
  { symbol: "SMHL", name: "Swabalamban Laghubitta Bikas Bank", sector: "MICROFINANCE" },
  { symbol: "FMDBL", name: "First Microfinance Bikas Bank", sector: "MICROFINANCE" },
  { symbol: "CIML", name: "Chilime Microfinance", sector: "MICROFINANCE" },
  { symbol: "MLBSL", name: "Mero Microfinance", sector: "MICROFINANCE" },
  { symbol: "NMFBL", name: "Naasa Microfinance", sector: "MICROFINANCE" },
  { symbol: "DDBL", name: "Deprosc Bikas Bank", sector: "MICROFINANCE" },

  // Hydropower
  { symbol: "NHPC", name: "Nepal Hydro Developers", sector: "HYDROPOWER" },
  { symbol: "CHCL", name: "Chilime Hydropower", sector: "HYDROPOWER" },
  { symbol: "AHPC", name: "Arun Hydropower", sector: "HYDROPOWER" },
  { symbol: "BHCL", name: "Butwal Power Company", sector: "HYDROPOWER" },
  { symbol: "GHL", name: "GMrG Infrastructure Developers", sector: "HYDROPOWER" },
  { symbol: "HRL", name: "Himalayan Reinsurance", sector: "HYDROPOWER" },
  { symbol: "UPPER", name: "Upper Tamakoshi Hydropower", sector: "HYDROPOWER" },
  { symbol: "NYADI", name: "Nyadi Hydropower", sector: "HYDROPOWER" },
  { symbol: "MLEC", name: "Mai Khola Hydropower", sector: "HYDROPOWER" },
  { symbol: "LEC", name: "Liku Power", sector: "HYDROPOWER" },
  { symbol: "AKJCL", name: "Arun Kabeli Power", sector: "HYDROPOWER" },
  { symbol: "SGHC", name: "Sanima Ghyamlani Hydropower", sector: "HYDROPOWER" },
  { symbol: "SPDL", name: "Suryodaya Womi Microfinance", sector: "HYDROPOWER" },
  { symbol: "RURBL", name: "Ruru Hydropower", sector: "HYDROPOWER" },
  { symbol: "PIDR", name: "Panchakanya Mai Hydropower", sector: "HYDROPOWER" },
  { symbol: "CFCL", name: "Chilime Finco", sector: "HYDROPOWER" },

  // Investment
  { symbol: "CIT", name: "Citizen Investment Trust", sector: "INVESTMENT" },
  { symbol: "NRN", name: "Nepal Republic Media", sector: "INVESTMENT" },
  { symbol: "HATHY", name: "Hathway Investment", sector: "INVESTMENT" },
  { symbol: "NIFRA", name: "Nepal Infrastructure Bank", sector: "INVESTMENT" },
  { symbol: "NRIC", name: "Nepal Reinsurance", sector: "INVESTMENT" },
  { symbol: "CITY", name: "City Hotel", sector: "INVESTMENT" },
  { symbol: "PRSF", name: "Prudential Investment Fund", sector: "INVESTMENT" },
  { symbol: "EICL", name: "Everest Investment Company", sector: "INVESTMENT" },

  // Hotels & Tourism
  { symbol: "HOTL", name: "Oriental Hotels", sector: "HOTELS" },
  { symbol: "SHL", name: "Soaltee Hotel", sector: "HOTELS" },
  { symbol: "TRH", name: "Taragaon Regency Hotel", sector: "HOTELS" },
  { symbol: "CGH", name: "CG Hospitality", sector: "HOTELS" },

  // Development Banks
  { symbol: "GBBL", name: "Garima Bikas Bank", sector: "DEVBANK" },
  { symbol: "MNBBL", name: "Muktinath Bikas Bank", sector: "DEVBANK" },
  { symbol: "MLBL", name: "Mabel Bikas Bank", sector: "DEVBANK" },
  { symbol: "SHINE", name: "Shine Resunga Development Bank", sector: "DEVBANK" },
  { symbol: "JSLBB", name: "Jhapa Laxmi Development Bank", sector: "DEVBANK" },
  { symbol: "KSBBL", name: "Karnali Development Bank", sector: "DEVBANK" },

  // Finance
  { symbol: "ICFC", name: "ICFC Finance", sector: "FINANCE" },
  { symbol: "MFIL", name: "Manjushree Finance", sector: "FINANCE" },
  { symbol: "GFCL", name: "Grameen Finance", sector: "FINANCE" },
  { symbol: "PROFL", name: "Progressive Finance", sector: "FINANCE" },
  { symbol: "NIFL", name: "Nepal Investment Finance", sector: "FINANCE" },

  // Manufacturing & Processing
  { symbol: "SARBTM", name: "Sarbottam Cement", sector: "MANUFACTURING & PROCESSING" },
  { symbol: "BNT", name: "Bhotekoshi Ink", sector: "MANUFACTURING & PROCESSING" },
  { symbol: "SHIVM", name: "Shivam Cement", sector: "MANUFACTURING & PROCESSING" },
  { symbol: "UNHPL", name: "Unilever Nepal", sector: "MANUFACTURING & PROCESSING" },
  { symbol: "HDLPC", name: "Himalayan Distillery", sector: "MANUFACTURING & PROCESSING" },

  // Others / Mutual Funds / Promoter
  { symbol: "HRL", name: "Himalayan Reinsurance", sector: "OTHERS" },
  { symbol: "RSML", name: "Relative Share Nepal", sector: "OTHERS" },
  { symbol: "PRVU", name: "Prabhu Bank Promoter Share", sector: "OTHERS" },
  { symbol: "NIBLGF", name: "NIBL Global Fund", sector: "MUTUAL FUND" },
  { symbol: "H8020", name: "Himalayan Debenture 8020", sector: "OTHERS" },
];

/** Symbols sorted for select options (deduplicated, uppercase) */
export const NEPSE_SYMBOLS: string[] = Array.from(
  new Set(NEPSE_TICKERS.map((t) => t.symbol.toUpperCase()))
).sort();

/** Look up the curated metadata for a symbol (case-insensitive) */
export function findNepseTicker(symbol: string): NepseTicker | undefined {
  const s = symbol.trim().toUpperCase();
  return NEPSE_TICKERS.find((t) => t.symbol.toUpperCase() === s);
}

/** Shape returned by /api/nepse?ticker=… */
export interface NepseQuote {
  ok: boolean;
  symbol: string;
  /** Last traded price in NPR */
  price: number | null;
  /** Where the price came from, e.g. "nepse-api" | "scraper" | "fallback" */
  source?: string;
  fetchedAt?: string;
  error?: string;
}

/** Shape returned by /api/nepse?index=1 */
export interface NepseIndexQuote {
  ok: boolean;
  value: number | null;
  source?: string;
  fetchedAt?: string;
  error?: string;
}

/**
 * Fetch a live NEPSE quote through the server route.
 * ⚠️ ALWAYS pair the result with a manual-override input in the UI —
 * callers of this function must handle the thrown error by letting the
 * user type the price by hand.
 */
export async function fetchNepseQuote(symbol: string, signal?: AbortSignal): Promise<NepseQuote> {
  const res = await fetch(`/api/nepse?ticker=${encodeURIComponent(symbol.trim().toUpperCase())}`, {
    signal,
  });
  // Static hosting (GitHub Pages) has no API route — the response is a 404
  // HTML page, so `res.json()` itself can throw. Degrade gracefully.
  let data: NepseQuote;
  try {
    data = (await res.json()) as NepseQuote;
  } catch {
    throw new Error(
      `NEPSE quote service unavailable (HTTP ${res.status}) — enter the price manually.`
    );
  }
  if (!res.ok || !data.ok || data.price === null) {
    throw new Error(data.error ?? `No NEPSE quote available for ${symbol}`);
  }
  return data;
}

/**
 * Fetch the live NEPSE Index value through the server route
 * (used by Fund Settings to update "Current NEPSE Index").
 */
export async function fetchNepseIndex(signal?: AbortSignal): Promise<NepseIndexQuote> {
  const res = await fetch("/api/nepse?index=1", { signal });
  // Static hosting (GitHub Pages) has no API route — the response is a 404
  // HTML page, so `res.json()` itself can throw. Degrade gracefully.
  let data: NepseIndexQuote;
  try {
    data = (await res.json()) as NepseIndexQuote;
  } catch {
    throw new Error(
      `NEPSE index service unavailable (HTTP ${res.status}) — enter the index manually.`
    );
  }
  if (!res.ok || !data.ok || data.value === null) {
    throw new Error(data.error ?? "No NEPSE index value available");
  }
  return data;
}
