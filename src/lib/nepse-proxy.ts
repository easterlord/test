/* ============================================================
   KGF FY 83/84 — NEPSE price proxy (server-side module)
   ------------------------------------------------------------
   ⚙️  THIS FILE IS THE SINGLE NEPSE INTEGRATION POINT.

   ⚠️  HOSTING NOTE: GitHub Pages (and any static host) cannot run
   server code, so the `/api/nepse` route handler is NOT part of the
   static export (`bun run build:static`). The client fetchers in
   `src/lib/nepse.ts` detect the missing endpoint and fall back to
   the manual-override inputs, which is the intended behavior on
   static hosting.

   To re-enable live NEPSE quotes, deploy the app to a Node/bun
   server (standalone build: `bun run build` + `bun run start`) and
   re-create this route handler:

       src/app/api/nepse/route.ts

       import { NextRequest, NextResponse } from "next/server";
       import { NEPSE_TICKERS } from "@/lib/nepse";
       import {
         fetchQuoteFromProvider,
         fetchIndexFromProvider,
       } from "@/lib/nepse-proxy";

       export const dynamic = "force-dynamic";

       // GET /api/nepse?ticker=NABIL → { ok, symbol, price, source }
       // GET /api/nepse?index=1      → { ok, value, source }
       // GET /api/nepse?list=1       → { ok, tickers: [...] }
       export async function GET(request: NextRequest) { ... }

   🔌 HOW TO GO LIVE (see IMPLEMENTATION_GUIDE.md → "NEPSE API"):
   1. Set NEPSE_QUOTES_URL in .env.local to a JSON endpoint that
      accepts a {symbol} placeholder, e.g.
        NEPSE_QUOTES_URL="https://nepse-api.example.com/quote?symbol={symbol}"
        NEPSE_INDEX_URL="https://nepse-api.example.com/index/nepse"
   2. Or replace `fetchQuoteFromProvider` / `fetchIndexFromProvider`
      below with your own scraper (e.g. fetch the NEPSE website and
      parse the HTML server-side).
   3. Keep the response contract identical — the UI already handles
      failures by falling back to the manual-override input.
   ============================================================ */

/** Tolerant numeric extractor: finds the first usable price-like number */
export function extractNumber(payload: unknown, depth = 0): number | null {
  if (depth > 6) return null;
  if (typeof payload === "number" && Number.isFinite(payload) && payload > 0) return payload;
  if (typeof payload === "string") {
    const cleaned = payload.replace(/,/g, "").trim();
    const n = Number(cleaned);
    if (Number.isFinite(n) && n > 0) return n;
    return null;
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const found = extractNumber(item, depth + 1);
      if (found !== null) return found;
    }
    return null;
  }
  if (payload && typeof payload === "object") {
    // Prefer common NEPSE/quote field names first
    const preferred = [
      "lastTradedPrice",
      "ltp",
      "close",
      "closePrice",
      "price",
      "lastPrice",
      "value",
      "nepseIndex",
      "index",
    ];
    const record = payload as Record<string, unknown>;
    for (const key of preferred) {
      if (key in record) {
        const found = extractNumber(record[key], depth + 1);
        if (found !== null) return found;
      }
    }
    for (const value of Object.values(record)) {
      const found = extractNumber(value, depth + 1);
      if (found !== null) return found;
    }
  }
  return null;
}

export async function fetchWithTimeout(url: string, ms = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; KGF-FundOS/1.0) Accept: application/json,text/html",
        Accept: "application/json, text/html;q=0.9, */*;q=0.8",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/* ── Provider adapters (replace or extend here) ───────────── */

/**
 * 👉 PUT YOUR NEPSE QUOTE API / SCRAPER HERE.
 * Default implementation: NEPSE_QUOTES_URL env template with {symbol}.
 * Returns the raw price (number) or null when unavailable.
 */
export async function fetchQuoteFromProvider(
  symbol: string
): Promise<{ price: number | null; source: string }> {
  const template = process.env.NEPSE_QUOTES_URL;
  if (!template) {
    // No provider configured — the UI falls back to manual override.
    return { price: null, source: "unconfigured" };
  }
  const url = template.replace("{symbol}", encodeURIComponent(symbol));
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Provider responded ${res.status}`);
  const text = await res.text();
  // Try JSON first; otherwise treat the body as HTML for a scraper-style parse.
  let price: number | null = null;
  try {
    price = extractNumber(JSON.parse(text));
  } catch {
    // Crude HTML fallback: first number after the symbol occurrence.
    const idx = text.toUpperCase().indexOf(symbol.toUpperCase());
    if (idx >= 0) {
      const window = text.slice(idx, idx + 2000);
      const match = window.match(/\d[\d,]*(?:\.\d+)?/);
      if (match) price = extractNumber(match[0]);
    }
  }
  return { price, source: "NEPSE_QUOTES_URL" };
}

/**
 * 👉 PUT YOUR NEPSE INDEX ENDPOINT HERE (Fund Settings → Current NEPSE Index).
 * Default implementation: NEPSE_INDEX_URL env returning JSON/HTML with the
 * index value (e.g. 2664.06).
 */
export async function fetchIndexFromProvider(): Promise<{ value: number | null; source: string }> {
  const url = process.env.NEPSE_INDEX_URL;
  if (!url) {
    return { value: null, source: "unconfigured" };
  }
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Provider responded ${res.status}`);
  const text = await res.text();
  let value: number | null = null;
  try {
    value = extractNumber(JSON.parse(text));
  } catch {
    const match = text.match(/\d[\d,]*(?:\.\d+)?/);
    if (match) value = extractNumber(match[0]);
  }
  return { value, source: "NEPSE_INDEX_URL" };
}
