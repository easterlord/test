// ============================================================================
// KGF FY 83/84 — Domain Types
// Shares are handled ENTIRELY internally by KGF. No NEPSE / external market
// integrations exist anywhere in this application (v3 decision).
// ============================================================================

/**
 * A fund investor. Identity model (spec update):
 *  • `id`     — permanent, non-sequential UUID. NEVER changes, never re-used.
 *               All dependent records (txns, requests, tickets) point at it.
 *  • `kgfUid` — permanent display serial (KGF-001). It is NOT re-sequenced
 *               when another investor is deleted: the historic renumbering
 *               shifted every investor's login ID and broke email references.
 *  • `email`  — the investor's LOGIN UID (like NAASA Securities). Unique
 *               across the registry; portal login accepts email OR KGF UID.
 */
export interface Investor {
  id: string
  /** Permanent display serial (KGF-001 style). Never renumbered on delete. */
  kgfUid: string
  name: string
  phone?: string
  email?: string
  affiliation?: string
  /** Entry date — ISO string when parseable, otherwise the raw sheet string (e.g. "Magh 15, 2082"). */
  entryDate: string
  /** Cost basis (Rs). Increases on Add Money, reduced proportionally on Withdraw Shares. */
  investmentAmount: number
  /**
   * Average cost NAV/share = investmentAmount ÷ shares. Kept in sync after
   * EVERY money event / edit, so the strict rule `shares = investmentAmount ÷
   * entryNav` holds at all times. The original first-entry NAV is preserved
   * on the investor's 'initial' Money History row (navAtTxn).
   */
  entryNav: number
  /** Shares held. STRICT RULE: shares = investmentAmount ÷ entryNav, always derived. */
  shares: number
  /**
   * WATERMARK OVERRIDE (spec update): when set (a positive number), it wins
   * over the derived Σ-deposits value — needed for legacy investors whose
   * initial investment differs from their NAV-based entry value. Blank/absent
   * = auto-calculated from the Money History journal (metrics.investorWatermark).
   */
  watermarkOverride?: number
  // NOTE (Task 1): `watermark` is no longer a stored field. It is DERIVED from
  // the Money History journal as the total sum of capital invested by this
  // investor (Σ of all DEPOSIT rows) — see investorWatermark() in metrics.ts.
  // The `watermarkOverride` above is the only manual input.
  // ---- auth (mock; see IMPLEMENTATION_GUIDE.md §2 for Supabase/Firebase swap) ----
  passwordHash: string
  mustChangePassword: boolean
  createdAt: string
}

export type TxnType = 'DEPOSIT' | 'WITHDRAW'
export type TxnKind = 'initial' | 'adjustment'

/**
 * STEP 4 — FIFO redemption breakdown of one WITHDRAW row against the lots it
 * consumed. Stored on the journal row itself so the redemption is fully
 * auditable and deleting the row reverses it cleanly (lot data rides along).
 */
export interface RedeemSlice {
  /** Money History row (DEPOSIT) this lot came from. */
  lotTxnId: string
  /** Raw lot date as recorded in the journal (may be non-ISO, e.g. "Magh 15, 2082"). */
  lotDate: string
  /** Shares taken from this lot. */
  shares: number
  /** Market value of the slice: shares × NAV/share at redemption. */
  amount: number
  /** Whether the 2% exit load applies to this slice (lot inside the penalty window). */
  penalized: boolean
  /** Exit load charged on this slice (Rs). 0 when not penalized. */
  penalty: number
  /** Lot age in whole days at redemption (rounded down). */
  heldDays: number
  /** Lot date could not be parsed (e.g. Bikram-Sambat string) — no penalty charged, flagged for the admin. */
  dateUnparseable?: boolean
}

/**
 * Money History journal entry. Every share movement is recorded with exact
 * deltas so any row can be deleted and reversed precisely (flow-neutral).
 */
export interface InvestorTxn {
  id: string
  investorId: string
  date: string
  type: TxnType
  kind: TxnKind
  /** Cash moved (positive number). Sign of fund impact is in fundDelta. */
  amount: number
  /** Shares issued (+) or redeemed (−). */
  sharesDelta: number
  /** Change applied to investor.investmentAmount (cost basis). */
  costDelta: number
  /**
   * Signed BANK-cash effect of this row (audit info). SPEC UPDATE: it is no
   * longer applied to settings.portfolioValue — the cash effect lives in the
   * auto-created Bank ledger rows linked below.
   */
  fundDelta: number
  /** Fund NAV/share at the time of the transaction (audit snapshot). */
  navAtTxn: number
  note?: string
  // ---- STEP 4 (WITHDRAW rows only) ------------------------------------------
  /** Exit load charged on this redemption (Rs) — 2% of the penalized slices' value. */
  exitLoad?: number
  /** FIFO lot breakdown: exactly which lots paid the load (audit + clean reversal). */
  slices?: RedeemSlice[]
  // ---- SPEC UPDATE (automated bank ledger) -----------------------------------
  /**
   * Ids of the Bank ledger rows auto-created for this money event (deposit:
   * the Cash-In row; withdrawal: the Net-Payout row + the NPR-10 fee row).
   * Deleting/reversing the row removes exactly these entries.
   */
  bankLedgerIds?: string[]
  /** Flat NPR 10 transaction fee charged on withdrawals (0 / absent on deposits). */
  txFee?: number
  /** Cash actually handed to the investor: amount − exitLoad − txFee (withdrawals). */
  netPaid?: number
}

/**
 * SPEC UPDATE — Trade Log transaction sides:
 *  • BUY / SELL   — normal cash trades (SELL validated against holdings).
 *  • BONUS        — bonus shares: share quantity ADJUSTS (units up, cash cost 0
 *                   → average cost per unit falls). No cash movement.
 *  • DIVIDEND     — cash dividend: quantity = entitled shares, entryPrice =
 *                   dividend PER SHARE, so tradeTotal() = the cash dividend
 *                   amount. Optionally auto-credited to the Bank ledger.
 */
export type TradeSide = 'BUY' | 'SELL' | 'BONUS' | 'DIVIDEND'

/** Cash sides that move real money (used for bank automation + badges). */
export const CASH_TRADE_SIDES: ReadonlySet<TradeSide> = new Set<TradeSide>(['BUY', 'SELL'])

/** True when the side is a non-cash corporate action (BONUS / DIVIDEND). */
export function isCorporateActionSide(side: TradeSide): boolean {
  return side === 'BONUS' || side === 'DIVIDEND'
}

/**
 * STEP 5 (overhaul) — "Decision Making" column of the KGF workbook's TRADE LOG
 * sheet: WHO/WHAT drove the decision ("Individual", "Collective", …).
 * Trade logs are FUND-LEVEL records — the old per-investor attribution
 * (investorUid), Status and Exit Price fields were removed per spec.
 */
export const DECISION_OPTIONS = ['Individual', 'Collective', 'AI-Algo', 'Committee'] as const
export type TradeDecision = (typeof DECISION_OPTIONS)[number]
export const DEFAULT_TRADE_DECISION: TradeDecision = 'Individual'

export interface Trade {
  id: string
  date: string
  /** Portfolio manager who made the call (workbook column "Portfolio Manager"). */
  manager: string
  /** Workbook column "Decision Making" — see DECISION_OPTIONS. */
  decisionMaking: TradeDecision
  symbol: string
  sector: string
  side: TradeSide
  quantity: number
  /**
   * Workbook column "Stock Price per Share". For BONUS rows the price is 0
   * (free shares); for DIVIDEND rows it is the dividend PER SHARE, so
   * tradeTotal() yields the cash dividend amount.
   */
  entryPrice: number
  stopLoss?: number
  takeProfit?: number
  /** Editable risk:reward ratio — the "X" in "1 : X". */
  riskReward?: number
  notes?: string
  /**
   * SPEC UPDATE — DIVIDEND rows only: id of the auto-created "Cash Dividend"
   * BANK/IN ledger row (when the admin ticked "credit the bank"). Deleting the
   * trade removes exactly that row so the books stay balanced.
   */
  ledgerEntryId?: string
}

/**
 * STEP 5 (overhaul) — the "Total" column. ALWAYS derived (Share Quantity ×
 * Stock Price per Share), never stored and never editable — exactly like the
 * workbook's own formula cell.
 */
export function tradeTotal(t: Pick<Trade, 'quantity' | 'entryPrice'>): number {
  return Math.round(Number(t.quantity) * Number(t.entryPrice) * 100) / 100
}

/**
 * STEP 5 — one management-fee charge against the whole fund.
 * Stored in FundState.feeEvents so every charge is auditable and deleting an
 * event reverses it exactly (linked bank ledger row removed, accrual clock
 * rolled back to the previous deduction date).
 *
 * SPEC UPDATE — two kinds exist:
 *  • 'auto'   — the daily-accrual deduction (days × dailyFee at the fund NAV;
 *               advances the accrual clock, throughAfter set).
 *  • 'manual' — an extra management fee the admin records by hand (days 0,
 *               dailyFee = amount; never moves the accrual clock).
 */
export interface FeeEvent {
  id: string
  /** Deduction date (ISO yyyy-mm-dd). */
  date: string
  /** Days charged in this deduction (previous accrual date → date, exclusive). 0 for manual entries. */
  days: number
  /** Fund NAV (AUM) snapshot the daily fee was computed from. */
  navAtFee: number
  /** Daily fee actually used: (navAtFee × feeRatePct/100) ÷ 365, 2dp. Equals amount for manual entries. */
  dailyFee: number
  /** Total deducted = dailyFee × days (2dp); the typed amount for manual entries. */
  amount: number
  /** Annual fee rate (%) applied — recorded so historic rows stay explainable. */
  feeRatePct: number
  /** Value settings.feeAccruedThrough was advanced to (audit + reversal). Null for manual entries. */
  throughAfter: string | null
  /** 'auto' = accrual deduction; 'manual' = hand-recorded fee. Legacy rows default to 'auto'. */
  kind?: 'auto' | 'manual'
  /**
   * SPEC UPDATE (manual fee — Cash Inflow / Cash Outflow semantics):
   * direction of a MANUAL fee entry, from the FEE LEDGER's cash perspective:
   *   • 'IN'  = CASH INFLOW — INCREASES the management fee (a fee charge
   *     recorded as income). Default for new manual entries.
   *   • 'OUT' = CASH OUTFLOW — DECREASES the management fee (a fee refund /
   *     correction).
   * Absent on legacy rows (the v12 migrate defaults them to 'IN' — they were
   * charges). AUTO accrual deductions carry no direction (they always
   * increase the fee). MANUAL entries never touch the Bank account — only
   * the automated daily accrual deduction writes its "Management fee" bank
   * debit.
   */
  direction?: 'IN' | 'OUT'
  note?: string
  /**
   * ISSUE 1 — exact moment the deduction was executed (ISO timestamp, ms
   * precision). The linked ledger row's notes quote this value verbatim, so
   * every bank debit states WHEN the money actually left the account.
   */
  recordedAt?: string
  /**
   * ISSUE 1 — id of the "Management fee" ledger row this deduction created
   * (BANK / OUT). The bank debit is that row: bankBalance() derives the bank
   * balance from the journal, so event + ledger can never drift apart.
   * Deleting (reversing) the event removes exactly this row.
   * Optional: deductions recorded before the ledger link existed (legacy
   * persisted data) have none and reverse by restoring Portfolio Value.
   */
  ledgerEntryId?: string
}

/**
 * STEP 6 (portal overhaul) — an investor-submitted money request. Requests are
 * NOT instant: they land in the admin "Requests" tab as PENDING and only touch
 * the fund when an admin approves them (approval executes the exact same
 * audited addMoney / withdrawShares pipeline the admin dialogs use).
 */
export type FundRequestType = 'ADD_MONEY' | 'WITHDRAW_MONEY'
export type FundRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface FundRequest {
  id: string
  investorId: string
  /** Snapshots at submit time — the request survives investor renames/deletes. */
  investorName: string
  kgfUid: string
  type: FundRequestType
  /** Cash requested (Rs, 2dp). For withdrawals the exact net depends on the NAV and exit load at approval time. */
  amount: number
  note?: string
  status: FundRequestStatus
  createdAt: string
  resolvedAt?: string
  adminNote?: string
  /** Money History row created by the approval (APPROVED only) — full audit link. */
  txnId?: string
  /**
   * SPEC UPDATE — payment proof attached by the investor (deposit: bank/screenshot
   * receipt; withdrawal: personal wallet/bank QR image). Stored as a compressed
   * data-URL so it renders everywhere without object storage.
   */
  attachment?: { name: string; dataUrl: string }
}

/**
 * STEP 6 (portal overhaul) — an investor support ticket to the admins.
 * FEATURE (support upgrade): the investor's phone/email are SNAPSHOTTED at
 * submit time so the admin panel can offer WhatsApp + Email contact actions
 * for the ticket even after the investor record changes or is deleted.
 */
export type TicketStatus = 'OPEN' | 'RESOLVED'

export interface SupportTicket {
  id: string
  investorId: string
  investorName: string
  kgfUid: string
  subject: string
  message: string
  status: TicketStatus
  createdAt: string
  resolvedAt?: string
  /** Snapshot of the investor's WhatsApp number at submit time. */
  investorPhone?: string
  /** Snapshot of the investor's email at submit time. */
  investorEmail?: string
  /** FEATURE: admin reply composed when the ticket was marked RESOLVED. */
  adminReply?: string
  /** ISO timestamp of the admin reply. */
  replyAt?: string
}

/**
 * FEATURE (admin control panel) — one admin-managed social platform shown in
 * the investor portal's "Official KGF Socials" card. `platform` is a free
 * label ("Facebook", "X / Twitter", …); the UI picks an icon by keyword.
 * `handle` is the short caption under the label (e.g. "KGF official page").
 */
export interface SocialLink {
  id: string
  /** Display label, e.g. "Facebook" or "WhatsApp". */
  platform: string
  /** Full URL (mailto:/https:) — rendered as the link target. */
  url: string
  /** Short caption shown under the platform label. */
  handle?: string
  createdAt: string
}

export type LedgerAccount = 'BANK' | 'BROKER'
export type LedgerDirection = 'OPENING' | 'IN' | 'OUT'

/**
 * SPEC UPDATE — flat transaction fee charged on every investor withdrawal.
 * It is accounted as a separate BANK/CASH-OUT row (category "Transaction Fees")
 * alongside the net payout, so the investor receives exactly
 * gross − exit load − WITHDRAWAL_TX_FEE in hand.
 */
export const WITHDRAWAL_TX_FEE = 10

/**
 * STEP 6 — one immutable audit-trail row. Every mutating store action appends
 * an entry, so the admin "System Logs" tab can show WHO did WHAT and WHEN —
 * including deletions, which carry enough detail to be reconstructed (the
 * "delete reversal" audit trail). Capped by the store (oldest dropped).
 */
export interface SystemLogEntry {
  id: string
  /** ISO timestamp of the event (ms precision). */
  at: string
  /** 'admin' for back-office actions, or the KGF UID for portal logins. */
  actor: string
  /** REQUEST/SUPPORT = investor portal submissions (STEP 6 overhaul). */
  category: 'MONEY' | 'TRADE' | 'FEE' | 'INVESTOR' | 'LEDGER' | 'AUTH' | 'SETTINGS' | 'REQUEST' | 'SUPPORT'
  /** Machine-readable action key, e.g. 'DEPOSIT', 'TRADE_DELETE', 'FEE_DEDUCT'. */
  action: string
  /** Human-readable one-liner for the logs table. */
  summary: string
  /** warning = destructive/suspicious events (deletions, failed logins). */
  severity: 'info' | 'warning'
  /** Related record id (txn id, trade id, fee event id…) for drill-down. */
  refId?: string
}

// ============================================================================
// FEATURE — STRICT TRANSACTION CATEGORIES (Accounts / Ledger journal)
// The admin Add-Entry dialog is a STRICT dropdown: free-text transaction
// names are no longer accepted. Exactly these 16 categories exist, in this
// order. `label` keeps mirroring the category so legacy tables and the
// System Log summaries keep rendering unchanged.
// ============================================================================
export const LEDGER_CATEGORIES = [
  'Investor Deposit',
  'Investor Withdrawal',
  'Funds Transfer',
  'Interest Income',
  'Miscellaneous Expense',
  'Miscellaneous Income',
  'Securities Purchases',
  'Securities Sales',
  'EBL Security Deposit',
  'Transaction Fees',
  'Exit Load',
  'Operating Expenses',
  'Cash Dividend',
  'Management fee',
  'Performance fee',
  'Tax Paid',
] as const

export type LedgerCategory = (typeof LEDGER_CATEGORIES)[number]

const LEDGER_CATEGORY_SET: ReadonlySet<string> = new Set<string>(LEDGER_CATEGORIES)

/** Runtime guard at the store boundary (persisted rows / edited patches). */
export function isLedgerCategory(v: unknown): v is LedgerCategory {
  return typeof v === 'string' && LEDGER_CATEGORY_SET.has(v)
}

/**
 * Sensible money direction per category — the Add-Entry form pre-picks the
 * direction when a type is chosen (the admin can still override it, e.g. a
 * refund of an EBL Security Deposit comes back IN).
 */
export const CATEGORY_DEFAULT_DIRECTION: Record<LedgerCategory, 'IN' | 'OUT'> = {
  'Investor Deposit': 'IN',
  'Investor Withdrawal': 'OUT',
  'Funds Transfer': 'OUT',
  'Interest Income': 'IN',
  'Miscellaneous Expense': 'OUT',
  'Miscellaneous Income': 'IN',
  'Securities Purchases': 'OUT',
  'Securities Sales': 'IN',
  'EBL Security Deposit': 'OUT',
  'Transaction Fees': 'OUT',
  /**
   * Early-exit load charged to redeeming investors — income CREDITED (+) to
   * the Bank account (the fund retains it). Auto-created withdrawal rows
   * book it IN; an admin can still override the direction by hand.
   */
  'Exit Load': 'IN',
  'Operating Expenses': 'OUT',
  'Cash Dividend': 'IN',
  'Management fee': 'OUT',
  'Performance fee': 'OUT',
  'Tax Paid': 'OUT',
}

/**
 * Best-effort categorisation of a LEGACY free-text ledger label (store v9
 * migration). Case-insensitive exact match first, then a single trailing-"s"
 * forgiveness ("Miscellaneous Expenses" → "Miscellaneous Expense"). Returns
 * null when nothing matches — the row keeps its raw label, uncategorised.
 */
export function matchLedgerCategory(label: string | undefined | null): LedgerCategory | null {
  const raw = String(label ?? '').trim().toLowerCase()
  if (!raw) return null
  for (const c of LEDGER_CATEGORIES) {
    if (c.toLowerCase() === raw) return c
  }
  const singular = raw.endsWith('s') ? raw.slice(0, -1) : null
  if (singular) {
    for (const c of LEDGER_CATEGORIES) {
      if (c.toLowerCase() === singular) return c
    }
  }
  return null
}

export interface LedgerEntry {
  id: string
  date: string
  account: LedgerAccount
  direction: LedgerDirection
  label: string
  /**
   * Strict transaction type picked from the fixed 15-option dropdown.
   * Optional because rows persisted before the dropdown existed carry only
   * their free-text label (the v9 store migration backfills what it can
   * match; the rest stay label-only and still render everywhere).
   */
  category?: LedgerCategory
  notes?: string
  amount: number
}

export interface FundSettings {
  /**
   * Manual MARKET VALUE OF EQUITY INVESTMENTS (mark-to-market of the stock
   * portfolio). SPEC UPDATE — STRICTLY manual-entry only: investor deposits,
   * withdrawals and exit loads never touch this value (that cash flows
   * through the Bank ledger instead). Renamed from the old "Portfolio Value".
   */
  portfolioValue: number
  /** Cash dividends declared but not yet received (part of the NAV formula). */
  cashDividendReceivables: number
  /** Other assets held outside bank/broker/equity (part of the NAV formula). */
  otherAssets: number
  /**
   * Outstanding liabilities EXCLUDING management fees (part of the NAV
   * formula: subtracted from total assets).
   */
  payables: number
  /** Manual benchmark return (%) — replaced the removed NEPSE integration. */
  benchmarkReturn: number
  sectors: string[]
  /** Counter for generating KGF-001 style UIDs. */
  nextUidNumber: number
  /**
   * STEP 4: exit-load penalty window (days). Lots younger than this at
   * redemption pay the 2% exit load; older lots are penalty-free. Default 180
   * (6 months) — the value implied by the spec's Jan-free / June-penalized
   * example. Configurable on the Dashboard.
   */
  penaltyWindowDays: number
  /**
   * STEP 5: annual management fee rate (% of Fund NAV). The daily accrual is
   * (Fund NAV × rate/100) ÷ 365 per the spec. Default 2.
   */
  managementFeePct: number
  /**
   * STEP 5: ISO date the fee tracking starts from. Used as the accrual start
   * while no deduction exists yet; editable on the Dashboard.
   */
  feeTrackingStart: string
  /**
   * STEP 5: ISO date through which the fee has been DEDUCTED. Null = no
   * deduction ever recorded (accrual runs from feeTrackingStart).
   */
  feeAccruedThrough: string | null
  // ---------------------------------------------------------------------------
  // FEATURE — MARKET DATA & FISCAL-YEAR CONTROLS (admin control panel).
  // The three formulas on the Dashboard are computed strictly as:
  //   NEPSE Return (%) = (Latest Index − Opening Index) / Opening Index × 100
  //   Fund ROI (%)     = (Latest NAV/share − FY Opening NAV) / FY Opening NAV × 100
  //   Alpha (%)        = Fund ROI − NEPSE Return
  // ---------------------------------------------------------------------------
  /** NEPSE index on the first trading day of the fiscal year (workbook: 2599.43, Shrawan 01). */
  nepseOpeningIndex: number
  /**
   * When true the Opening Index is LOCKED — the store refuses edits until an
   * admin unlocks it. Defaults to locked: the fiscal-year opening value is
   * set once per year and must not drift accidentally.
   */
  nepseOpeningIndexLocked: boolean
  /** Manually maintained Latest NEPSE Index (workbook: 2664.06). */
  latestNepseIndex: number
  /** Fiscal Year Opening NAV/share (workbook: "NAV FY 83/84 START" = 8.86). */
  fyOpeningNav: number
  /**
   * When true the Fiscal Year Opening NAV is LOCKED — the store refuses edits
   * until an admin unlocks it. Yearly-only input, protected like the opening
   * index (spec update: lock BOTH benchmark inputs behind edit toggles).
   */
  fyOpeningNavLocked: boolean
  /**
   * SPEC UPDATE — manual current market price per stock symbol, used by the
   * Portfolio Analysis module (Current Value / P/L and the allocation pies).
   * Falls back to the symbol's latest trade price when absent.
   */
  stockPrices: Record<string, number>
  /**
   * SPEC UPDATE — payload encoded in the KGF bank-account QR code shown to
   * investors on the Add-Money dialog (bank transfer / eSewa string).
   * Managed by the admin in Accounts → Bank Account.
   */
  bankQrPayload: string
  /** Display-only bank account fields shown next to the QR code. */
  bankAccountName: string
  bankAccountNumber: string
  bankName: string

  // ---------------------------------------------------------------------------
  // ★ SPEC UPDATE — SIGN-UP LANDING CONTENT (admin-managed, requirement 1).
  // Everything the public sign-up screen shows besides the login card:
  // the contact number, the "Learn More" prospectus PDF and (on FundState)
  // the management-team showcase. All editable from the admin Dashboard.
  // ---------------------------------------------------------------------------
  /** KGF contact number shown in the sign-up page's "Contact KGF" card. */
  kgfContactNumber: string
  /**
   * Prospectus PDF behind the sign-up page's "Learn More" button, stored as a
   * data-URL (same pattern as ticket attachments). Null = nothing uploaded yet
   * — the button then explains that the prospectus is coming soon.
   */
  prospectusPdf: { name: string; dataUrl: string; uploadedAt: string } | null
}

/**
 * ★ SPEC UPDATE (requirement 1) — one KGF Management Team member showcased on
 * the public sign-up screen. The photo is a compressed JPEG data-URL (same
 * budget as ticket attachments); `social` is the member's public contact
 * handle/link (rendered verbatim — mailto:/https:/plain handle all fine).
 * Managed by the admin in Dashboard → Sign-Up Page & Onboarding.
 */
export interface TeamMember {
  id: string
  name: string
  position: string
  description?: string
  /** Social media ID / contact link or handle shown under the member. */
  social?: string
  /** Compressed photo (JPEG data-URL). Undefined renders the initial placeholder. */
  photo?: { name: string; dataUrl: string }
  createdAt: string
}

/**
 * SPEC UPDATE — public sign-up/registration request (requirement 3). Visitors
 * submit the form from the investor portal login screen; it lands here as a
 * PENDING ticket for the admin "Requests" tab. Approving creates the investor
 * record automatically (email = login UID, KGF serial auto-issued).
 */
export type SignUpRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface SignUpRequest {
  id: string
  name: string
  /** Login UID candidate — uniqueness enforced at approval time. */
  email: string
  phone?: string
  affiliation?: string
  message?: string
  /** Intended initial investment (Rs, informational — the admin can adjust at approval). */
  intendedAmount?: number
  status: SignUpRequestStatus
  createdAt: string
  resolvedAt?: string
  adminNote?: string
  /**
   * ★ SPEC UPDATE (onboarding flow) — ISO timestamp recorded when the
   * applicant pressed "Agree" on Step 2 of the onboarding form.
   */
  agreedAt?: string
  /**
   * ★ SPEC UPDATE (onboarding flow) — payment proof attached on Step 3
   * (bank/wallet transfer screenshot or PDF receipt). Same compressed
   * data-URL pattern as FundRequest attachments.
   */
  attachment?: { name: string; dataUrl: string }
  /** Investor record created by the approval (APPROVED only) — audit link. */
  createdInvestorId?: string
  createdKgfUid?: string
}

export interface FundState {
  investors: Investor[]
  txns: InvestorTxn[]
  trades: Trade[]
  ledger: LedgerEntry[]
  /** STEP 5: audit trail of management-fee charges, newest first. */
  feeEvents: FeeEvent[]
  /** SPEC UPDATE: public sign-up/registration requests, newest first. */
  signUpRequests: SignUpRequest[]
  /**
   * STEP 6: system-wide audit trail (newest first) — the fund's System Log.
   * Persisted state, so it lives on FundState (it previously sat only on the
   * store interface — a type-model gap this line closes).
   */
  systemLogs: SystemLogEntry[]
  /** STEP 6 (overhaul): investor money requests, newest first. */
  fundRequests: FundRequest[]
  /** STEP 6 (overhaul): investor support tickets, newest first. */
  supportTickets: SupportTicket[]
  /** FEATURE (admin control panel): admin-managed social platforms shown in the portal. */
  socialLinks: SocialLink[]
  /** ★ SPEC UPDATE — KGF Management Team showcased on the public sign-up screen. */
  teamMembers: TeamMember[]
  settings: FundSettings
}

export const DEFAULT_SECTORS = [
  'COMMERCIAL BANKING',
  'DEVELOPMENT BANKING',
  'FINANCE',
  'LIFE INSURANCE',
  'NON-LIFE INSURANCE',
  'INVESTMENT',
  'HYDROPOWER',
  'MANUFACTURING & PROCESSING',
  'HOTELS & TOURISM',
  'TRADING',
  'MICROFINANCE',
  'MUTUAL FUND',
  'OTHERS',
]

/** Format: KGF-001 */
export function formatKgfUid(n: number): string {
  return `KGF-${String(n).padStart(3, '0')}`
}

/** Normalize any raw uid-ish input ("1", "SN 1", "kgf-2", "KGF-010") → canonical "KGF-001". */
export function normalizeKgfUid(raw: string): string | null {
  const cleaned = String(raw ?? '').trim().toUpperCase().replace(/[^0-9]/g, '')
  if (!cleaned) return null
  const n = parseInt(cleaned, 10)
  if (!Number.isFinite(n) || n <= 0) return null
  return formatKgfUid(n)
}

/**
 * STEP 1 (duplicate-key crash): the store must never hold two records with the
 * same id or kgfUid, but legacy persisted browser data can — the reported React
 * crash was `Encountered two children with the same key, KGF-082`.
 * Keeps the FIRST occurrence of every id/kgfUid so dropdowns render safely.
 * The Investors table intentionally does NOT dedupe: twin rows stay visible
 * there so the admin can delete the stale record.
 */
export function dedupeInvestors(investors: Investor[]): Investor[] {
  const seenIds = new Set<string>()
  const seenUids = new Set<string>()
  const out: Investor[] = []
  for (const inv of investors) {
    if (seenIds.has(inv.id) || seenUids.has(inv.kgfUid)) continue
    seenIds.add(inv.id)
    seenUids.add(inv.kgfUid)
    out.push(inv)
  }
  return out
}
