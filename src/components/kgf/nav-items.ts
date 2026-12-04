/* ============================================================
   KGF FY 83/84 — SPA module registry
   ============================================================ */

export type ModuleId = "dashboard" | "investors" | "trades" | "ledger";

export const NAV_ITEMS: { id: ModuleId; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "investors", label: "Investors" },
  { id: "trades", label: "Trade Log" },
  { id: "ledger", label: "Ledger" },
];
