// ============================================================================
// KGF FY 83/84 — Central Zustand store (client-side, persisted to localStorage)
//
// This store is the single source of truth for the whole app. It is a
// FRONT-END MOCK: persistence is the browser's localStorage. Every place a
// real backend call belongs (Supabase / Firebase / API route) is flagged in
// IMPLEMENTATION_GUIDE.md §2 — search for "BACKEND INSERTION POINT".
// ============================================================================

import { useMemo } from 'react'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { computeFundMetrics } from './metrics'
import { DEFAULT_PENALTY_WINDOW_DAYS, buildFifoLots, planFifoRedemption } from './fifo'
import {
  DEFAULT_MANAGEMENT_FEE_PCT,
  accruedDays,
  clampFeePct,
  dailyManagementFee,
  isIsoDate,
} from './fees'
import { createEmptyState, SEED_FY_OPENING_NAV, SEED_NEPSE_LATEST_INDEX, SEED_NEPSE_OPENING_INDEX } from './seeds'
import { createFundStorage, FUND_STATE_KEY, subscribeRemoteFundState } from './firebase-store'
import { applyInvestorEdit, averageEntryNav, computeTxnDelta, entryNavFromShares, reverseTxn, sharesFromInvestment, syncInitialTxnRows } from './txn-math'
import { oversellError } from './holdings'
import { parseKgfUid } from './kgf-uid'
import {
  hashPassword,
  generateTempPassword,
  round2,
  round6,
  rs,
  uid,
} from './format'
import {
  DECISION_OPTIONS,
  dedupeInvestors,
  DEFAULT_TRADE_DECISION,
  formatKgfUid,
  isLedgerCategory,
  isCorporateActionSide,
  matchLedgerCategory,
  normalizeKgfUid,
  tradeTotal,
  WITHDRAWAL_TX_FEE,
} from './types'
import type {
  FeeEvent,
  FundRequest,
  FundRequestStatus,
  FundRequestType,
  FundSettings,
  FundState,
  Investor,
  InvestorTxn,
  LedgerEntry,
  SignUpRequest,
  SignUpRequestStatus,
  SocialLink,
  SupportTicket,
  SystemLogEntry,
  TeamMember,
  TicketStatus,
  Trade,
  TradeDecision,
  TradeSide,
} from './types'

/** STEP 6: audit-trail cap — the oldest entries fall off beyond this. */
const SYSTEM_LOG_CAP = 1000

/** v8 migrate: valid "Decision Making" values for the strict trade schema. */
const DECISION_GUARD = new Set<string>(DECISION_OPTIONS)

/**
 * Shared password verification for the portal login (email or serial path).
 * Logs the exact attempt and returns the session payload on success.
 */
function verifyInvestorPassword(
  investor: Investor,
  password: string
): { ok: boolean; mustChangePassword?: boolean; investorId?: string; error?: string } {
  if (investor.passwordHash !== hashPassword(password)) {
    logAuthEvent({
      actor: investor.kgfUid,
      category: 'AUTH',
      action: 'LOGIN_FAILED',
      summary: `Failed portal login — wrong password for ${investor.kgfUid} (${investor.name})`,
      severity: 'warning',
      refId: investor.id,
    })
    return { ok: false, error: 'Invalid email or password.' }
  }
  logAuthEvent({
    actor: investor.kgfUid,
    category: 'AUTH',
    action: 'LOGIN_OK',
    summary: `Portal login — ${investor.kgfUid} (${investor.name})`,
    severity: 'info',
    refId: investor.id,
  })
  return { ok: true, mustChangePassword: investor.mustChangePassword, investorId: investor.id }
}

/**
 * The store object is not yet defined when the helper above runs (module init
 * order), so the password verifier logs through a deferred lookup instead of
 * a captured reference. Falls back to console when the store is unavailable.
 */
function logAuthEvent(entry: Omit<SystemLogEntry, 'id' | 'at'>): void {
  const log = storeRef()?.logSystem
  if (log) log(entry)
  else console.info('[kgf-auth]', entry.action, entry.summary)
}

/** Deferred store accessor — assigned once the store is created below. */
let storeInstance: FundStore | null = null
function storeRef(): FundStore | null {
  return storeInstance
}

export interface NewInvestorInput {
  name: string
  phone?: string
  email?: string
  affiliation?: string
  entryDate: string
  investmentAmount: number
  entryNav?: number
  shares?: number
  kgfUid?: string
  /** Optional manual watermark override (spec update — blank = auto-derived). */
  watermarkOverride?: number
}

export interface AddInvestorResult {
  investor: Investor
  tempPassword: string
}

interface FundStore extends FundState {
  // ---- investors ----
  addInvestor: (input: NewInvestorInput, opts?: { liveEntry?: boolean }) => AddInvestorResult
  updateInvestor: (id: string, patch: Partial<Investor>) => void
  deleteInvestor: (id: string) => void
  /**
   * FEATURE (DANGER ZONE) — MASS DELETE: wipes ALL investor-related data in
   * one confirmed action and returns what was removed. Fund-level records
   * (Trade Log, Accounts ledger, Fee Earnings, settings) are KEPT.
   */
  massDeleteInvestorData: () => { investors: number; txns: number; requests: number; tickets: number }
  resetInvestorPassword: (id: string) => string
  loginInvestor: (rawUid: string, password: string) => { ok: boolean; mustChangePassword?: boolean; investorId?: string; error?: string }
  changeInvestorPassword: (investorId: string, newPassword: string) => void

  // ---- money history (share mechanics) ----
  addMoney: (
    investorId: string,
    amount: number,
    date: string,
    note?: string,
    opts?: { manualEntryNav?: number }
  ) => InvestorTxn
  withdrawShares: (
    investorId: string,
    sharesOut: number,
    date: string,
    note?: string,
    opts?: { penaltyWindowDays?: number; exitLoadRate?: number }
  ) => InvestorTxn
  deleteInvestorTxn: (txnId: string) => { ok: boolean; error?: string }

  // ---- trades ----
  addTrade: (t: Omit<Trade, 'id'>) => Trade
  updateTrade: (id: string, patch: Partial<Trade>) => void
  deleteTrade: (id: string) => void
  importTrades: (rows: Omit<Trade, 'id'>[]) => number

  // ---- sectors ----
  addSector: (name: string) => { ok: boolean; error?: string }
  removeSector: (name: string) => { ok: boolean; error?: string }

  // ---- ledger ----
  addLedgerEntry: (e: Omit<LedgerEntry, 'id'>) => void
  updateLedgerEntry: (id: string, patch: Partial<LedgerEntry>) => void
  deleteLedgerEntry: (id: string) => void

  // ---- settings ----
  setPortfolioValue: (v: number) => void
  setBenchmarkReturn: (v: number) => void
  setPenaltyWindowDays: (days: number) => void
  // ---- SPEC UPDATE — NAV-formula components (manual inputs) ----
  /** Cash dividends declared but not yet received. */
  setCashDividendReceivables: (v: number) => void
  /** Other assets outside bank/broker/equity. */
  setOtherAssets: (v: number) => void
  /** Outstanding liabilities EXCLUDING management fees. */
  setPayables: (v: number) => void

  // ---- FEATURE: admin control panel — market data & fiscal-year overrides ----
  /**
   * Set the NEPSE Opening Index (first trading day of the fiscal year).
   * REFUSES while settings.nepseOpeningIndexLocked is true — unlock first.
   */
  setNepseOpeningIndex: (v: number) => void
  /** Lock/unlock editing of the NEPSE Opening Index. */
  setNepseOpeningIndexLocked: (locked: boolean) => void
  /** Manual override of the Latest NEPSE Index. */
  setLatestNepseIndex: (v: number) => void
  /** Manual override of the Fiscal Year Opening NAV/share. REFUSES while locked. */
  setFyOpeningNav: (v: number) => void
  /** SPEC UPDATE — lock/unlock editing of the Fiscal Year Opening NAV. */
  setFyOpeningNavLocked: (locked: boolean) => void

  // ---- FEATURE: admin control panel — social media management ----
  addSocialLink: (input: { platform: string; url: string; handle?: string }) => SocialLink
  updateSocialLink: (id: string, patch: Partial<Pick<SocialLink, 'platform' | 'url' | 'handle'>>) => void
  removeSocialLink: (id: string) => void

  // ---- SPEC UPDATE — bank QR / account identity (shown on deposit tickets) ----
  setBankQrConfig: (patch: { bankQrPayload?: string; bankAccountName?: string; bankAccountNumber?: string; bankName?: string }) => void

  // ---- ★ SPEC UPDATE — sign-up landing content (requirement 1) ----
  /** KGF contact number shown on the public sign-up screen. */
  setKgfContactNumber: (value: string) => void
  /** Upload/replace (or remove with null) the prospectus PDF behind "Learn More". */
  setProspectusPdf: (pdf: { name: string; dataUrl: string } | null) => void
  /** Management Team showcase CRUD (sign-up page). */
  addTeamMember: (input: { name: string; position: string; description?: string; social?: string; photo?: { name: string; dataUrl: string } }) => TeamMember
  /** photo: null clears the photo; undefined leaves it untouched. */
  updateTeamMember: (id: string, patch: Partial<Omit<TeamMember, 'photo'>> & { photo?: { name: string; dataUrl: string } | null }) => void
  removeTeamMember: (id: string) => void

  // ---- SPEC UPDATE — Portfolio Analysis: manual current market price per symbol ----
  /** Set the current market price of a symbol (0/NaN removes the override). */
  setStockPrice: (symbol: string, price: number) => void

  // ---- STEP 5: management fee ----
  setManagementFeePct: (pct: number) => void
  setFeeTrackingStart: (iso: string) => void
  /** Charge the accrued fee: Fund NAV × pct/100 ÷ 365 × days. Throws on bad input. */
  deductManagementFee: (date: string, note?: string) => FeeEvent
  /** SPEC UPDATE — record an EXTRA management fee by hand (amount typed, no accrual clock change). */
  recordManualManagementFee: (input: {
    date: string
    amount: number
    /** 'IN' = Cash Inflow — increases the management fee (default). 'OUT' = Cash Outflow — decreases the management fee (refund/correction). */
    direction?: 'IN' | 'OUT'
    note?: string
  }) => FeeEvent
  /** Exact reversal: removes the linked bank debit and rolls the accrual clock back. */
  deleteFeeEvent: (id: string) => { ok: boolean; error?: string }

  // ---- STEP 6 (portal overhaul): investor requests & support tickets ----
  /** Investor-side submission — NEVER touches the fund; lands as PENDING for the admin. */
  submitFundRequest: (input: {
    investorId: string
    type: FundRequestType
    amount: number
    note?: string
    /** SPEC UPDATE — optional payment proof (deposit receipt / wallet QR image). */
    attachment?: { name: string; dataUrl: string }
  }) => FundRequest
  /**
   * Admin decision. APPROVED executes the same audited addMoney / withdrawShares
   * pipeline the admin dialogs use (withdrawal shares = amount ÷ current NAV/share,
   * FIFO + exit load applied by that action). Throws leave the request PENDING.
   */
  resolveFundRequest: (id: string, decision: Extract<FundRequestStatus, 'APPROVED' | 'REJECTED'>, adminNote?: string) => FundRequest
  /** Investor-side support ticket. */
  submitSupportTicket: (input: { investorId: string; subject: string; message: string }) => SupportTicket
  /**
   * Admin marks an OPEN ticket resolved. FEATURE: the admin composes a reply
   * that is stored on the ticket (adminReply/replyAt) and shown to the
   * investor in their portal.
   */
  resolveSupportTicket: (id: string, reply?: string) => { ok: boolean; error?: string }
  // ---- SPEC UPDATE — Delete resolved tickets so they leave the queue ----
  /** Permanently remove a RESOLVED/REJECTED money request from the inbox. */
  deleteFundRequest: (id: string) => { ok: boolean; error?: string }
  /** Permanently remove a RESOLVED support ticket from the inbox. */
  deleteSupportTicket: (id: string) => { ok: boolean; error?: string }

  // ---- SPEC UPDATE — public sign-up / registration flow ----
  /** Visitor-side submission (no auth): lands as a PENDING sign-up ticket. */
  submitSignUpRequest: (input: {
    name: string
    email: string
    phone?: string
    affiliation?: string
    message?: string
    intendedAmount?: number
    /** ★ Onboarding flow — ISO timestamp of the "Agree" press on Step 2. */
    agreedAt?: string
    /** ★ Onboarding flow — payment proof attached on Step 3 (image/PDF). */
    attachment?: { name: string; dataUrl: string }
  }) => SignUpRequest
  /**
   * Admin decision. APPROVED creates the investor automatically (email = login
   * UID, serial auto-issued, temp password returned in the result).
   */
  resolveSignUpRequest: (
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    opts?: { adminNote?: string; investmentAmount?: number; entryDate?: string; entryNav?: number }
  ) => { ok: boolean; error?: string; tempPassword?: string; investor?: Investor }
  /** Permanently remove a resolved/rejected sign-up ticket. */
  deleteSignUpRequest: (id: string) => { ok: boolean; error?: string }

  // ---- STEP 6: system logs (audit trail) ----
  systemLogs: SystemLogEntry[]
  /** Append an audit entry (called internally by the mutating actions). */
  logSystem: (entry: Omit<SystemLogEntry, 'id' | 'at'>) => void
  /** Wipe the audit trail (admin-only, logged as its own final entry). */
  clearSystemLogs: () => void
}

export const useFundStore = create<FundStore>()(
  persist(
    (set, get) => ({
      // CLEAN-START BOOT: the store initializes with ZERO data (see
      // seeds.ts → createEmptyState). The legacy demo `seedState` fixture
      // is reserved for the regression-test scripts only.
      ...createEmptyState(),

      // ------------------------------------------------------------------
      // STEP 6 — SYSTEM LOGS (audit trail). Every mutating action below
      // appends one entry via pushLog(); deletions log a full snapshot of
      // what was removed so the event can be reconstructed afterwards.
      // ------------------------------------------------------------------
      logSystem: (entry) =>
        set((s) => ({
          systemLogs: [{ ...entry, id: uid('log'), at: new Date().toISOString() }, ...s.systemLogs].slice(
            0,
            SYSTEM_LOG_CAP
          ),
        })),

      clearSystemLogs: () => {
        set((s) => ({ systemLogs: [] }))
        // The wipe itself is recorded — the trail is never silently empty.
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'LOGS_CLEARED',
          summary: 'System log cleared by admin',
          severity: 'warning',
        })
      },

      // ------------------------------------------------------------------
      // INVESTORS
      // ------------------------------------------------------------------
      addInvestor: (input, opts) => {
        const liveEntry = opts?.liveEntry !== false // default: cash enters the fund now
        const state = get()
        const metrics = computeFundMetrics(state)

        // UID: caller-provided (normalized, must be free) or auto next.
        let kgfUid: string
        let autoUidNumber: number | null = null
        if (input.kgfUid) {
          const norm = normalizeKgfUid(input.kgfUid)
          if (!norm) throw new Error(`Invalid KGF UID: "${input.kgfUid}"`)
          if (state.investors.some((i) => i.kgfUid === norm)) {
            throw new Error(`KGF UID ${norm} is already used by another investor.`)
          }
          kgfUid = norm
        } else {
          // ★ STEP 1 root-cause guard: an explicit/imported UID can sit far
          // ahead of nextUidNumber. The old auto-assign blindly issued
          // formatKgfUid(nextUidNumber) — when the counter caught up with an
          // already-taken UID it minted a SECOND record (the twin "KGF-082"
          // that crashed the UI with a duplicate-key error). Skip taken UIDs.
          const taken = new Set(state.investors.map((i) => i.kgfUid))
          let n = state.settings.nextUidNumber
          while (taken.has(formatKgfUid(n))) n += 1
          kgfUid = formatKgfUid(n)
          autoUidNumber = n
        }

        // ★ SPEC UPDATE — EMAIL UNIQUENESS: the email is the investor's login
        // UID, so two records can never share one (case-insensitive check).
        const email = input.email?.trim() || undefined
        if (email && state.investors.some((i) => (i.email ?? '').toLowerCase() === email.toLowerCase())) {
          throw new Error(`The email ${email} is already registered to another investor — it is their login UID.`)
        }

        const tempPassword = generateTempPassword()
        const amount = round2(input.investmentAmount)

        // Share issuance for a LIVE entry happens at the CURRENT fund NAV/share
        // (flow-neutral). For imported/historical rows the sheet values are used.
        // ★ STRICT RULE (Task 1): shares = investment_amount / entry_nav ALWAYS.
        let shares: number
        let entryNav: number
        if (liveEntry) {
          // ★ STEP 3 — Manual Entry NAV override: when provided (> 0) it is
          // fully authoritative — the system NAV/share is NOT used and any
          // typed share count is ignored (shares = amount ÷ manualNav, strict
          // rule preserved by construction). Cash still enters the fund, so
          // fund NAV/share shifts by design — that is the point of a manual
          // price. Also works on a brand-new fund where no system NAV exists.
          const manualNav = Number(input.entryNav)
          if (Number.isFinite(manualNav) && manualNav > 0) {
            entryNav = manualNav
            shares = sharesFromInvestment(amount, entryNav)
          } else if (input.shares && input.shares > 0) {
            shares = round6(input.shares)
            entryNav = entryNavFromShares(amount, shares)
          } else {
            if (amount > 0 && (!Number.isFinite(metrics.navPerShare) || metrics.navPerShare <= 0)) {
              throw new Error('Fund NAV/share is not available yet — set Market Value of Equity Investments / accounts first, or enter a Manual Entry NAV.')
            }
            // Full-precision NAV → the stored pair satisfies the strict rule exactly.
            entryNav = amount > 0 && metrics.navPerShare > 0 ? metrics.navPerShare : 0
            shares = amount > 0 && entryNav > 0 ? sharesFromInvestment(amount, entryNav) : 0
          }
        } else {
          // Imported/historical row: Entry NAV wins when present (strict rule);
          // sheet shares are only used to imply an Entry NAV when NAV is missing.
          if (input.entryNav && input.entryNav > 0) {
            entryNav = Number(input.entryNav)
            shares = sharesFromInvestment(amount, entryNav)
          } else if (input.shares && input.shares > 0) {
            shares = round6(input.shares)
            entryNav = entryNavFromShares(amount, shares)
          } else {
            entryNav = 0
            shares = 0
          }
        }

        const investor: Investor = {
          id: uid('inv'),
          kgfUid,
          name: input.name.trim(),
          phone: input.phone?.trim() || undefined,
          email,
          affiliation: input.affiliation?.trim() || undefined,
          entryDate: input.entryDate,
          investmentAmount: amount,
          entryNav,
          shares,
          passwordHash: hashPassword(tempPassword),
          mustChangePassword: true,
          createdAt: new Date().toISOString(),
        }

        const initialTxn: InvestorTxn = {
          id: uid('txn'),
          investorId: investor.id,
          date: input.entryDate,
          type: 'DEPOSIT',
          kind: 'initial',
          amount,
          sharesDelta: shares,
          costDelta: amount,
          // SPEC UPDATE: fundDelta is BANK-cash audit info — Portfolio Value is
          // never touched by money events (Market Value is manual-only).
          fundDelta: liveEntry ? amount : 0,
          navAtTxn: liveEntry ? round2(entryNav) : entryNav,
          note: liveEntry ? 'Initial entry (live)' : 'Initial entry (imported/historical)',
        }

        // SPEC UPDATE — AUTOMATED BANK LEDGER: a live entry's cash lands in the
        // Bank account (Cash In) with the investor's name in the Notes. The row
        // id rides on the txn so the record stays auditable end-to-end.
        // Imported/historical rows carry no bank row (their history is already
        // reflected in the opening balances).
        let bankRow: LedgerEntry | undefined
        if (liveEntry && amount > 0) {
          bankRow = {
            id: uid('led'),
            date: input.entryDate,
            account: 'BANK',
            direction: 'IN',
            category: 'Investor Deposit',
            label: 'Investor Deposit',
            amount,
            notes: `${investor.name} — initial entry (${kgfUid})`,
          }
          initialTxn.bankLedgerIds = [bankRow.id]
        }

        set((s) => ({
          investors: [...s.investors, investor],
          txns: [...s.txns, initialTxn],
          ...(bankRow ? { ledger: [bankRow, ...s.ledger] } : {}),
          settings: {
            ...s.settings,
            // SPEC UPDATE: Portfolio Value is MANUAL-ONLY — untouched.
            nextUidNumber:
              !input.kgfUid
                ? // Auto-issued: advance past the UID actually issued (it may
                  // have skipped ahead over already-taken UIDs).
                  (autoUidNumber ?? s.settings.nextUidNumber) + 1
                : normalizeKgfUid(input.kgfUid) === formatKgfUid(s.settings.nextUidNumber)
                  ? s.settings.nextUidNumber + 1
                  : s.settings.nextUidNumber,
          },
        }))
        get().logSystem({
          actor: 'admin',
          category: 'INVESTOR',
          action: 'INVESTOR_CREATED',
          summary: `Investor ${kgfUid} (${investor.name}) created — ${rs(amount)}${liveEntry ? ' live entry, bank credited' : ' imported/historical row'}`,
          severity: 'info',
          refId: investor.id,
        })

        return { investor, tempPassword }
      },

      updateInvestor: (id, patch) =>
        set((s) => {
          const current = s.investors.find((i) => i.id === id)
          if (!current) return {}

          // ★ SPEC UPDATE — EMAIL UNIQUENESS on edit (email = login UID).
          if (patch.email !== undefined) {
            const nextEmail = String(patch.email ?? '').trim().toLowerCase()
            if (nextEmail && s.investors.some((i) => i.id !== id && (i.email ?? '').toLowerCase() === nextEmail)) {
              throw new Error(`The email ${nextEmail} is already registered to another investor — it is their login UID.`)
            }
          }

          // ★ Task 1 fix — strict payload parsing + invariant enforcement.
          // applyInvestorEdit coerces numerics defensively and ALWAYS recomputes
          // shares = investmentAmount ÷ entryNav, so an edit can never leave the
          // record mutually inconsistent (the historic "NAV updates wrong" bug).
          const updated = applyInvestorEdit(current, patch)
          const investors = s.investors.map((i) => (i.id === id ? updated : i))
          const txns = syncInitialTxnRows(s.txns, updated)
          get().logSystem({
            actor: 'admin',
            category: 'INVESTOR',
            action: 'INVESTOR_UPDATED',
            summary: `Investor ${updated.kgfUid} (${updated.name}) edited — shares ${updated.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })}, cost ${rs(updated.investmentAmount)}`,
            severity: 'info',
            refId: id,
          })
          return { investors, txns }
        }),

      // ------------------------------------------------------------------
      // ★ SPEC UPDATE — PERMANENT IDENTIFIERS (replaces ISSUE 3 re-sequencing).
      // Deleting an investor NO LONGER renumbers the survivors. The historic
      // "close the gap" shift was the reported bug: every remaining investor's
      // serial (and therefore their portal login ID) changed when a row above
      // them was removed. Identity is now:
      //   • id     — permanent non-sequential UUID, never re-used;
      //   • kgfUid — permanent display serial, never renumbered;
      //   • email  — the login UID (unique across the registry).
      // The UID counter only moves FORWARD: nextUidNumber is recomputed as
      // (highest remaining number) + 1 so auto-issued serials can never
      // collide, and freed numbers are never re-issued.
      // ------------------------------------------------------------------
      deleteInvestor: (id) => {
        const s = get()
        const victim = s.investors.find((i) => i.id === id)
        if (!victim) return

        // Surviving investors — feeds the UID counter (forward-only).
        const maxNum = s.investors
          .filter((i) => i.id !== id)
          .reduce((a, i) => Math.max(a, parseKgfUid(i.kgfUid) ?? 0), 0)

        // ATOMIC UNIT OF WORK — one set(): delete + counter advance.
        set((st) => ({
          investors: st.investors.filter((i) => i.id !== id),
          txns: st.txns.filter((t) => t.investorId !== id),
          settings: { ...st.settings, nextUidNumber: Math.max(st.settings.nextUidNumber, maxNum + 1) },
        }))

        get().logSystem({
          actor: 'admin',
          category: 'INVESTOR',
          action: 'INVESTOR_DELETED',
          summary: `Investor ${victim.kgfUid} (${victim.name}) deleted along with their whole Money History — was ${victim.shares.toLocaleString('en-US', { maximumFractionDigits: 2 })} sh / ${rs(victim.investmentAmount)}. All other UIDs kept their serials (permanent IDs — no re-sequencing). Next auto UID: KGF-${String(maxNum + 1).padStart(3, '0')}.`,
          severity: 'warning',
          refId: id,
        })
      },

      // ------------------------------------------------------------------
      // FEATURE (DANGER ZONE) — MASS DELETE ALL INVESTOR DATA.
      // One strict, logged, irreversible wipe of every investor record, the
      // whole Money History journal, all money requests and support tickets.
      // The UID counter restarts at KGF-001 so a fresh batch can be imported
      // cleanly. Trades / ledger / fee earnings / Portfolio Value are
      // fund-level and intentionally survive (the confirm modal says so).
      // ------------------------------------------------------------------
      massDeleteInvestorData: () => {
        const s = get()
        const counts = {
          investors: s.investors.length,
          txns: s.txns.length,
          requests: s.fundRequests.length,
          tickets: s.supportTickets.length,
        }
        if (counts.investors === 0 && counts.txns === 0 && counts.requests === 0 && counts.tickets === 0 && s.signUpRequests.length === 0) {
          return counts
        }
        set((st) => ({
          investors: [],
          txns: [],
          fundRequests: [],
          supportTickets: [],
          signUpRequests: [],
          settings: { ...st.settings, nextUidNumber: 1 },
        }))
        get().logSystem({
          actor: 'admin',
          category: 'INVESTOR',
          action: 'INVESTOR_DATA_MASS_DELETE',
          summary: `MASS DELETE executed — ${counts.investors} investor(s), ${counts.txns} Money History row(s), ${counts.requests} money request(s), ${counts.tickets} support ticket(s) permanently removed. Fund-level records (Trade Log, Accounts, Fee Earnings) kept.`,
          severity: 'warning',
        })
        return counts
      },

      resetInvestorPassword: (id) => {
        const temp = generateTempPassword()
        set((s) => ({
          investors: s.investors.map((i) =>
            i.id === id ? { ...i, passwordHash: hashPassword(temp), mustChangePassword: true } : i
          ),
        }))
        const inv = get().investors.find((i) => i.id === id)
        get().logSystem({
          actor: 'admin',
          category: 'AUTH',
          action: 'PASSWORD_RESET',
          summary: `Temp password issued for ${inv?.kgfUid ?? id}${inv ? ` (${inv.name})` : ''} — must change at next login`,
          severity: 'warning',
          refId: id,
        })
        return temp
      },

      // BACKEND INSERTION POINT (auth): replace with Supabase
      // `supabase.auth.signInWithPassword({ email, password })` or Firebase
      // `signInWithEmailAndPassword`. The identifier (email or KGF UID) maps
      // to a profile row.
      // ★ SPEC UPDATE — the EMAIL is the investor's primary login UID (like
      // NAASA Securities). A KGF-001 style serial is still accepted, but the
      // identifier is PERMANENT: deleting another investor never changes it.
      loginInvestor: (rawUid, password) => {
        const raw = String(rawUid ?? '').trim()
        if (!raw) return { ok: false, error: 'Enter your login email.' }

        // Email path — contains "@", matched case-insensitively & uniquely.
        if (raw.includes('@')) {
          const emailKey = raw.toLowerCase()
          const byEmail = get().investors.find((i) => (i.email ?? '').toLowerCase() === emailKey)
          if (!byEmail) {
            get().logSystem({
              actor: raw,
              category: 'AUTH',
              action: 'LOGIN_FAILED',
              summary: `Failed portal login — unknown email ${raw}`,
              severity: 'warning',
            })
            return { ok: false, error: 'Invalid email or password.' }
          }
          return verifyInvestorPassword(byEmail, password)
        }

        // Serial path — KGF-001 style (permanent, never renumbered).
        const norm = normalizeKgfUid(raw)
        if (!norm) return { ok: false, error: 'Enter your login email.' }
        const investor = get().investors.find((i) => i.kgfUid === norm)
        if (!investor) {
          get().logSystem({
            actor: norm,
            category: 'AUTH',
            action: 'LOGIN_FAILED',
            summary: `Failed portal login — unknown KGF UID ${norm}`,
            severity: 'warning',
          })
          return { ok: false, error: 'Invalid email or password.' }
        }
        return verifyInvestorPassword(investor, password)
      },

      changeInvestorPassword: (investorId, newPassword) => {
        set((s) => ({
          investors: s.investors.map((i) =>
            i.id === investorId
              ? { ...i, passwordHash: hashPassword(newPassword), mustChangePassword: false }
              : i
          ),
        }))
        const inv = get().investors.find((i) => i.id === investorId)
        if (inv) {
          get().logSystem({
            actor: inv.kgfUid,
            category: 'AUTH',
            action: 'PASSWORD_CHANGED',
            summary: `Password changed from the portal — ${inv.kgfUid} (${inv.name})`,
            severity: 'info',
            refId: inv.id,
          })
        }
      },

      // ------------------------------------------------------------------
      // MONEY HISTORY — share issuance/redemption at the CURRENT NAV/share.
      //
      // ★ SPEC UPDATE — CASH FLOWS THROUGH THE BANK LEDGER:
      //   • DEPOSIT  → an automatic BANK Cash-In row (category "Investor
      //     Deposit") carrying the investor's NAME in Notes.
      //   • WITHDRAW → two automatic BANK Cash-Out rows: the NET payout to the
      //     investor (gross − exit load − NPR 10) and the flat NPR 10
      //     transaction fee. The EXIT LOAD is retained by the fund inside the
      //     bank balance (income) — never added to Equity Market Value.
      //   • settings.portfolioValue (MARKET VALUE OF EQUITY INVESTMENTS) is
      //     STRICTLY manual-entry only — money events never touch it.
      // ------------------------------------------------------------------
      addMoney: (investorId, amount, date, note, opts) => {
        const s = get()
        const investor = s.investors.find((i) => i.id === investorId)
        if (!investor) throw new Error('Investor not found.')
        const metrics = computeFundMetrics(s)
        // ★ STEP 3 — Manual Entry NAV override: when provided (> 0) it replaces
        // the system NAV/share for THIS deposit only. Shares = cash ÷ manualNav
        // (strict rule preserved); the journal snapshots the manual NAV in
        // navAtTxn for audit. Cash still enters the fund, so the fund NAV/share
        // shifts by design (premium/discount entry chosen by the admin).
        const manualNav = Number(opts?.manualEntryNav)
        const navPerShare =
          Number.isFinite(manualNav) && manualNav > 0 ? manualNav : metrics.navPerShare
        const { txn, investorAfter, fundDelta } = computeTxnDelta(
          { shares: investor.shares, investmentAmount: investor.investmentAmount },
          { investorId, date, type: 'DEPOSIT', kind: 'adjustment', quantity: amount, navPerShare, note }
        )
        const full: InvestorTxn = { ...txn, id: uid('txn') }

        // SPEC UPDATE — automated bank ledger: Cash In with the investor's name.
        const bankRow: LedgerEntry = {
          id: uid('led'),
          date,
          account: 'BANK',
          direction: 'IN',
          category: 'Investor Deposit',
          label: 'Investor Deposit',
          amount: round2(full.amount),
          notes: `${investor.name} (${investor.kgfUid}) — deposit via Add Money${note?.trim() ? ` · ${note.trim()}` : ''}`,
        }
        full.bankLedgerIds = [bankRow.id]

        set((st) => ({
          txns: [...st.txns, full],
          ledger: [bankRow, ...st.ledger],
          investors: st.investors.map((i) =>
            i.id === investorId
              ? {
                  ...i,
                  shares: investorAfter.shares,
                  investmentAmount: investorAfter.investmentAmount,
                  // Strict rule upkeep: entryNav = investmentAmount ÷ shares (avg cost).
                  entryNav: averageEntryNav(investorAfter.investmentAmount, investorAfter.shares, i.entryNav),
                }
              : i
          ),
          // SPEC UPDATE: Portfolio Value untouched — the cash sits in the Bank.
        }))
        get().logSystem({
          actor: 'admin',
          category: 'MONEY',
          action: 'DEPOSIT',
          summary: `${investor.kgfUid} deposited ${rs(amount)} → ${txn.sharesDelta.toLocaleString('en-US', { maximumFractionDigits: 3 })} sh @ ${rs(navPerShare)} — bank credited${Number.isFinite(manualNav) && manualNav > 0 ? ' (manual NAV override)' : ''}`,
          severity: 'info',
          refId: full.id,
        })
        return full
      },

      withdrawShares: (investorId, sharesOut, date, note, opts) => {
        const s = get()
        const investor = s.investors.find((i) => i.id === investorId)
        if (!investor) throw new Error('Investor not found.')
        const metrics = computeFundMetrics(s)
        // ★ STEP 4 — FIFO redemption with exit load. Lots come straight from the
        // Money History journal (no extra stored state). The 2% load applies
        // AFTER management fees by construction: it is computed on the CURRENT
        // NAV/share, which any STEP 5 fee deduction has already lowered.
        const windowDays = Number(
          opts?.penaltyWindowDays ?? s.settings.penaltyWindowDays ?? DEFAULT_PENALTY_WINDOW_DAYS
        )
        const rate = Number(opts?.exitLoadRate ?? 0.02)
        const plan = planFifoRedemption(
          buildFifoLots(s.txns, investorId),
          sharesOut,
          metrics.navPerShare,
          date,
          windowDays,
          rate
        )
        if (plan.insufficient) {
          throw new Error(
            `Cannot redeem ${sharesOut} shares — the FIFO lots only hold ${plan.remainingShares}.`
          )
        }
        if (Math.abs(plan.totalShares - sharesOut) > 1e-6) {
          // Data-integrity guard: the journal lots must exactly cover the
          // redemption. If they don't, refuse rather than silently under-pay.
          throw new Error(
            `FIFO plan mismatch: lots cover ${plan.totalShares} of ${sharesOut} requested shares. Check the Money History journal.`
          )
        }
        const { txn, investorAfter, fundDelta, warnings } = computeTxnDelta(
          { shares: investor.shares, investmentAmount: investor.investmentAmount },
          {
            investorId,
            date,
            type: 'WITHDRAW',
            kind: 'adjustment',
            quantity: sharesOut,
            navPerShare: metrics.navPerShare,
            note,
            fifoPlan: plan,
          }
        )
        const full: InvestorTxn = { ...txn, id: uid('txn') }

        // -----------------------------------------------------------------
        // ★ SPEC UPDATE — AUTOMATED BANK LEDGER + WITHDRAWAL ACCOUNTING RULE.
        //   gross G  = sharesOut × NAV/share (the redemption value)
        //   load L   = FIFO exit load on lots inside the penalty window
        //   fee      = flat NPR 10 transaction charge (WITHDRAWAL_TX_FEE)
        //   investor receives  G − L − fee  (net amount in hand)
        //
        //   Bank rows (investor's name in Notes) — the EXACT ledger story:
        //     1. "Investor Withdrawal" — Cash OUTFLOW −(G − L − fee): the NET
        //        payout the investor actually receives.
        //     2. "Transaction Fees"    — Cash OUTFLOW −fee: the transaction
        //        cost deducted from the Bank Account.
        //     3. "Exit Load"           — Cash INFLOW +L: exit-load income
        //        CREDITED (+) to the Bank Account (retained by the fund).
        //   Reconciliation: G = net payout + fee + load — the three rows
        //   decompose the gross redemption exactly, and the retained load
        //   income stays in the Bank Account as a (+) credit.
        //   Nothing touches Equity Market Value (strictly manual).
        // -----------------------------------------------------------------
        const gross = round2(sharesOut * metrics.navPerShare)
        const load = round2(plan.totalPenalty)
        const fee = WITHDRAWAL_TX_FEE
        const netPaid = round2(gross - load - fee)
        if (netPaid < 0) {
          throw new Error(
            `The redemption value (${rs(gross)}) is smaller than the exit load (${rs(load)}) + the NPR ${fee} transaction fee — nothing would reach the investor. Redeem more shares.`
          )
        }
        const investorTag = `${investor.name} (${investor.kgfUid})`
        const withdrawalRow: LedgerEntry = {
          id: uid('led'),
          date,
          account: 'BANK',
          direction: 'OUT',
          category: 'Investor Withdrawal',
          label: 'Investor Withdrawal',
          amount: netPaid,
          notes: `${investorTag} — net payout for ${sharesOut.toLocaleString('en-US', { maximumFractionDigits: 3 })} sh @ ${rs(metrics.navPerShare)}: gross ${rs(gross)} − exit load ${rs(load)} − transaction fee ${rs(fee)} = ${rs(netPaid)}`,
        }
        const loadRow: LedgerEntry = {
          id: uid('led'),
          date,
          account: 'BANK',
          direction: 'IN',
          category: 'Exit Load',
          label: 'Exit Load',
          amount: load,
          notes: `${investorTag} — 2% early-exit load on ${sharesOut.toLocaleString('en-US', { maximumFractionDigits: 3 })} sh redeemed @ ${rs(metrics.navPerShare)}; CREDITED (+) to the Bank Account as exit-load income (retained by the fund)`,
        }
        const feeRow: LedgerEntry = {
          id: uid('led'),
          date,
          account: 'BANK',
          direction: 'OUT',
          category: 'Transaction Fees',
          label: 'Transaction Fees',
          amount: fee,
          notes: `${investorTag} — flat NPR 10 transaction fee DEDUCTED (−) from the Bank Account as a transaction cost`,
        }
        full.bankLedgerIds = [withdrawalRow.id, loadRow.id, feeRow.id]
        full.txFee = fee
        full.netPaid = netPaid

        set((st) => ({
          txns: [...st.txns, full],
          ledger: [withdrawalRow, loadRow, feeRow, ...st.ledger],
          investors: st.investors.map((i) =>
            i.id === investorId
              ? {
                  ...i,
                  shares: investorAfter.shares,
                  investmentAmount: investorAfter.investmentAmount,
                  // Strict rule upkeep: entryNav = investmentAmount ÷ shares (avg cost).
                  entryNav: averageEntryNav(investorAfter.investmentAmount, investorAfter.shares, i.entryNav),
                }
              : i
          ),
          // SPEC UPDATE: Portfolio Value untouched — bank rows carry the cash.
        }))
        if (warnings.length) console.info('[KGF withdrawShares]', warnings)
        get().logSystem({
          actor: 'admin',
          category: 'MONEY',
          action: 'REDEEM',
          summary: `${investor.kgfUid} redeemed ${sharesOut.toLocaleString('en-US', { maximumFractionDigits: 3 })} sh — gross ${rs(gross)}, exit load ${rs(load)} credited (+) to bank, fee ${rs(fee)} deducted (−) as transaction cost, net payout ${rs(netPaid)} (FIFO; gross = payout + fee + load)`,
          severity: 'info',
          refId: full.id,
        })
        return full
      },

      deleteInvestorTxn: (txnId) => {
        const s = get()
        const txn = s.txns.find((t) => t.id === txnId)
        if (!txn) return { ok: false, error: 'Transaction not found.' }
        if (txn.kind === 'initial') {
          return { ok: false, error: 'The opening entry of an investor cannot be deleted. Delete the investor instead.' }
        }
        const investor = s.investors.find((i) => i.id === txn.investorId)
        if (!investor) return { ok: false, error: 'Investor not found.' }
        const { investorAfter } = reverseTxn(
          { shares: investor.shares, investmentAmount: investor.investmentAmount },
          txn
        )
        if (investorAfter.shares < -1e-9) {
          return { ok: false, error: 'Reversal would produce negative shares — later transactions depend on this one.' }
        }
        // SPEC UPDATE — the reversal also removes the AUTOMATIC bank rows that
        // were created with this event (linked ids), restoring the bank balance.
        const autoLedgerIds = new Set(txn.bankLedgerIds ?? [])
        set((st) => ({
          txns: st.txns.filter((t) => t.id !== txnId),
          ledger: autoLedgerIds.size > 0 ? st.ledger.filter((l) => !autoLedgerIds.has(l.id)) : st.ledger,
          investors: st.investors.map((i) =>
            i.id === txn.investorId
              ? {
                  ...i,
                  shares: Math.max(0, investorAfter.shares),
                  investmentAmount: Math.max(0, investorAfter.investmentAmount),
                  // Strict rule upkeep after the exact reversal.
                  entryNav: averageEntryNav(
                    Math.max(0, investorAfter.investmentAmount),
                    Math.max(0, investorAfter.shares),
                    i.entryNav
                  ),
                }
              : i
          ),
          // SPEC UPDATE: Portfolio Value untouched — bank rows carry the cash.
        }))
        get().logSystem({
          actor: 'admin',
          category: 'MONEY',
          action: 'TXN_DELETE',
          summary: `Journal row deleted & reversed — ${txn.type} ${rs(txn.amount)} / ${txn.sharesDelta.toLocaleString('en-US', { maximumFractionDigits: 3 })} sh for ${investor.kgfUid} (${txn.date})${autoLedgerIds.size > 0 ? ` — ${autoLedgerIds.size} auto bank ledger row(s) removed` : ''}`,
          severity: 'warning',
          refId: txnId,
        })
        return { ok: true }
      },

      // ------------------------------------------------------------------
      // TRADES — STEP 5 (overhaul): trade logs are FUND-LEVEL stock records.
      // No investor attribution, no status, no exit price — the exact
      // workbook columns only. "Total" is ALWAYS derived via tradeTotal()
      // (quantity × price) and decisionMaking falls back to 'Individual' on
      // every write path so imported/legacy rows stay explainable.
      //
      // ★ SPEC UPDATE:
      //   • New sides: BONUS (free shares — units up, avg cost down) and
      //     DIVIDEND (cash income — optionally auto-credited to the Bank).
      //   • OVERSELL VALIDATION: a SELL may never exceed the units the fund
      //     holds of that symbol (holdings.ts average-cost simulation). The
      //     invariant is enforced on add, edit AND import.
      // ------------------------------------------------------------------
      addTrade: (t) => {
        const side = (t.side ?? 'BUY') as TradeSide
        const trade: Trade = {
          ...t,
          side,
          decisionMaking: (t.decisionMaking ?? DEFAULT_TRADE_DECISION) as TradeDecision,
          id: uid('trd'),
        }
        if (side === 'SELL') {
          // OVERSELL VALIDATION — simulate the journal WITH the new sell included.
          const err = oversellError([...get().trades, trade], trade.symbol)
          if (err) throw new Error(err)
        }
        let ledgerRow: LedgerEntry | undefined
        if (side === 'DIVIDEND') {
          // SPEC UPDATE — a cash dividend automatically credits the Bank when
          // the cash has actually been received (the workbook treats the
          // dividend as bank income). Deleting the trade reverses the row.
          ledgerRow = {
            id: uid('led'),
            date: trade.date,
            account: 'BANK',
            direction: 'IN',
            category: 'Cash Dividend',
            label: 'Cash Dividend',
            amount: round2(tradeTotal(trade)),
            notes: `${trade.symbol} cash dividend — ${trade.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 })} sh × ${rs(trade.entryPrice)}/share`,
          }
          trade.ledgerEntryId = ledgerRow.id
        }
        set((s) => ({
          trades: [trade, ...s.trades],
          ...(ledgerRow ? { ledger: [ledgerRow, ...s.ledger] } : {}),
        }))
        get().logSystem({
          actor: trade.manager || 'admin',
          category: 'TRADE',
          action: 'TRADE_ADD',
          summary: `${trade.side} ${trade.quantity} ${trade.symbol} @ ${rs(trade.entryPrice)} — total ${rs(tradeTotal(trade))} (fund-level, ${trade.decisionMaking})${ledgerRow ? ' — bank credited (Cash Dividend)' : ''}`,
          severity: 'info',
          refId: trade.id,
        })
        return trade
      },
      updateTrade: (id, patch) => {
        const before = get().trades.find((t) => t.id === id)
        if (!before) return
        const side = (patch.side ?? before.side) as TradeSide
        // OVERSELL VALIDATION — validate the hypothetical journal AFTER the
        // edit (this trade replaced by its new values, everything else kept).
        if (side === 'SELL') {
          const hypothetical: Trade = { ...before, ...patch, side, id: '__oversell_probe__' }
          const others = get().trades.filter((t) => t.id !== id)
          const err = oversellError([...others, hypothetical], hypothetical.symbol)
          if (err) throw new Error(err)
        }
        const normalized: Partial<Trade> = {
          ...patch,
          ...(patch.side !== undefined ? { side } : {}),
          ...(patch.decisionMaking !== undefined ? { decisionMaking: patch.decisionMaking } : {}),
        }
        set((s) => ({ trades: s.trades.map((t) => (t.id === id ? { ...t, ...normalized } : t)) }))
        const after = get().trades.find((t) => t.id === id)
        if (after) {
          get().logSystem({
            actor: 'admin',
            category: 'TRADE',
            action: 'TRADE_UPDATE',
            summary: `${after.symbol} updated — side ${before.side}→${after.side}, qty ${before.quantity}→${after.quantity}, price ${rs(before.entryPrice)}→${rs(after.entryPrice)}, total now ${rs(tradeTotal(after))}`,
            severity: 'info',
            refId: id,
          })
        }
      },
      deleteTrade: (id) => {
        const victim = get().trades.find((t) => t.id === id)
        // SPEC UPDATE — deleting a DIVIDEND trade also removes its auto-created
        // "Cash Dividend" bank row so the books stay balanced.
        const linkedLedgerId = victim?.ledgerEntryId
        set((s) => ({
          trades: s.trades.filter((t) => t.id !== id),
          ...(linkedLedgerId ? { ledger: s.ledger.filter((l) => l.id !== linkedLedgerId) } : {}),
        }))
        if (victim) {
          // Full snapshot in the summary — the log IS the reversal record.
          get().logSystem({
            actor: 'admin',
            category: 'TRADE',
            action: 'TRADE_DELETE',
            summary: `Trade deleted: ${victim.side} ${victim.quantity} ${victim.symbol} @ ${rs(victim.entryPrice)} (total ${rs(tradeTotal(victim))}), ${victim.date}, manager ${victim.manager || '—'}${linkedLedgerId ? ' — linked Cash Dividend bank row removed' : ''}`,
            severity: 'warning',
            refId: id,
          })
        }
      },
      importTrades: (rows) => {
        const mapped: Trade[] = rows.map((r) => ({
          ...r,
          side: (r.side ?? 'BUY') as TradeSide,
          decisionMaking: (r.decisionMaking ?? DEFAULT_TRADE_DECISION) as TradeDecision,
          id: uid('trd'),
        }))
        // OVERSELL VALIDATION on import: the merged journal must stay feasible
        // per symbol (a historical file may legitimately contain its own sells —
        // the simulation replays it chronologically and refuses violations).
        const symbols = new Set(mapped.map((t) => t.symbol.toUpperCase()))
        const merged = [...get().trades, ...mapped]
        for (const sym of symbols) {
          const err = oversellError(merged, sym)
          if (err) {
            throw new Error(`Import rejected — ${err}`)
          }
        }
        // Dividend rows in imports do NOT auto-create bank rows (bulk history
        // loads would double-credit); the admin can record those in Accounts.
        set((s) => ({ trades: [...mapped, ...s.trades] }))
        get().logSystem({
          actor: 'admin',
          category: 'TRADE',
          action: 'TRADES_IMPORTED',
          summary: `${mapped.length} fund-level trade${mapped.length === 1 ? '' : 's'} imported (total value ${rs(mapped.reduce((a, t) => a + tradeTotal(t), 0))})`,
          severity: 'info',
        })
        return mapped.length
      },

      // ------------------------------------------------------------------
      // SECTORS — dynamic add + delete of UNUSED sectors
      // ------------------------------------------------------------------
      addSector: (name) => {
        const clean = String(name ?? '').trim().toUpperCase()
        if (!clean) return { ok: false, error: 'Sector name cannot be empty.' }
        const s = get()
        if (s.settings.sectors.some((x) => x.toUpperCase() === clean)) {
          return { ok: false, error: `"${clean}" already exists in the sector list.` }
        }
        set((st) => ({ settings: { ...st.settings, sectors: [...st.settings.sectors, clean] } }))
        get().logSystem({ actor: 'admin', category: 'SETTINGS', action: 'SECTOR_ADD', summary: `Sector "${clean}" added`, severity: 'info' })
        return { ok: true }
      },

      removeSector: (name) => {
        const s = get()
        const target = s.settings.sectors.find((x) => x.toUpperCase() === String(name).trim().toUpperCase())
        if (!target) return { ok: false, error: 'Sector not found.' }
        const used = s.trades.filter((t) => (t.sector ?? '').trim().toUpperCase() === target.toUpperCase())
        if (used.length > 0) {
          return {
            ok: false,
            error: `"${target}" is used by ${used.length} trade${used.length > 1 ? 's' : ''} and cannot be deleted. Only unused sectors can be removed.`,
          }
        }
        set((st) => ({
          settings: { ...st.settings, sectors: st.settings.sectors.filter((x) => x !== target) },
        }))
        get().logSystem({ actor: 'admin', category: 'SETTINGS', action: 'SECTOR_REMOVE', summary: `Sector "${target}" removed (unused)`, severity: 'info' })
        return { ok: true }
      },

      // ------------------------------------------------------------------
      // LEDGER
      // ------------------------------------------------------------------
      addLedgerEntry: (e) => {
        // FEATURE (strict transaction dropdown): the category comes from the
        // fixed 15-option list. A garbage/legacy value is downgraded to a
        // best-effort label match so the journal row can never hold a type
        // outside the strict schema.
        const category = isLedgerCategory(e.category)
          ? e.category
          : matchLedgerCategory(e.label) ?? undefined
        set((s) => ({ ledger: [{ ...e, category, id: uid('led') }, ...s.ledger] }))
        get().logSystem({
          actor: 'admin',
          category: 'LEDGER',
          action: 'LEDGER_ADD',
          summary: `${e.account} ${e.direction} ${rs(e.amount)} — ${e.label}`,
          severity: 'info',
        })
      },
      updateLedgerEntry: (id, patch) => {
        set((s) => ({ ledger: s.ledger.map((l) => (l.id === id ? { ...l, ...patch } : l)) }))
        const after = get().ledger.find((l) => l.id === id)
        if (after) {
          get().logSystem({
            actor: 'admin',
            category: 'LEDGER',
            action: 'LEDGER_UPDATE',
            summary: `Ledger row edited — ${after.account} ${after.direction} ${rs(after.amount)} (${after.label})`,
            severity: 'info',
            refId: id,
          })
        }
      },
      deleteLedgerEntry: (id) => {
        const victim = get().ledger.find((l) => l.id === id)
        set((s) => ({ ledger: s.ledger.filter((l) => l.id !== id) }))
        if (victim) {
          get().logSystem({
            actor: 'admin',
            category: 'LEDGER',
            action: 'LEDGER_DELETE',
            summary: `Ledger row deleted — ${victim.account} ${victim.direction} ${rs(victim.amount)} (${victim.label}, ${victim.date})`,
            severity: 'warning',
            refId: id,
          })
        }
      },

      // ------------------------------------------------------------------
      // SETTINGS
      // ------------------------------------------------------------------
      setPortfolioValue: (v) => {
        const before = get().settings.portfolioValue
        set((s) => ({ settings: { ...s.settings, portfolioValue: round2(v) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'PV_SET',
          summary: `Portfolio Value set manually: ${rs(before)} → ${rs(v)}`,
          severity: 'info',
        })
      },
      setBenchmarkReturn: (v) => {
        const before = get().settings.benchmarkReturn
        set((s) => ({ settings: { ...s.settings, benchmarkReturn: round2(v) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'BENCHMARK_SET',
          summary: `Benchmark return set: ${before}% → ${v}% (Alpha recalculated)`,
          severity: 'info',
        })
      },
      // STEP 4: exit-load penalty window (days). Clamped to a sane range;
      // 0 disables the load entirely (all lots penalty-free).
      setPenaltyWindowDays: (days) => {
        const n = Number(days)
        const safe = Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), 36500) : DEFAULT_PENALTY_WINDOW_DAYS
        set((s) => ({ settings: { ...s.settings, penaltyWindowDays: safe } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'EXIT_LOAD_WINDOW_SET',
          summary: `Exit-load penalty window set to ${safe} days`,
          severity: 'info',
        })
      },

      // -----------------------------------------------------------------
      // ★ SPEC UPDATE — NAV-FORMULA COMPONENTS (manual inputs).
      // Cash Dividend Receivables / Other Assets / Payables feed the updated
      // Net Asset formula directly. Payables are SEPARATE from management
      // fees (those are tracked in the Management Fee ledger).
      // -----------------------------------------------------------------
      setCashDividendReceivables: (v) => {
        const n = Number(v)
        if (!Number.isFinite(n) || n < 0) throw new Error('Cash Dividend Receivables must be a non-negative number.')
        const before = get().settings.cashDividendReceivables
        set((s) => ({ settings: { ...s.settings, cashDividendReceivables: round2(n) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'DIVIDEND_RECEIVABLES_SET',
          summary: `Cash Dividend Receivables set: ${rs(before)} → ${rs(round2(n))} (Fund NAV recalculated)`,
          severity: 'info',
        })
      },

      setOtherAssets: (v) => {
        const n = Number(v)
        if (!Number.isFinite(n) || n < 0) throw new Error('Other Assets must be a non-negative number.')
        const before = get().settings.otherAssets
        set((s) => ({ settings: { ...s.settings, otherAssets: round2(n) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'OTHER_ASSETS_SET',
          summary: `Other Assets set: ${rs(before)} → ${rs(round2(n))} (Fund NAV recalculated)`,
          severity: 'info',
        })
      },

      setPayables: (v) => {
        const n = Number(v)
        if (!Number.isFinite(n) || n < 0) throw new Error('Payables must be a non-negative number.')
        const before = get().settings.payables
        set((s) => ({ settings: { ...s.settings, payables: round2(n) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'PAYABLES_SET',
          summary: `Payables set: ${rs(before)} → ${rs(round2(n))} (Fund NAV recalculated)`,
          severity: 'info',
        })
      },

      // -----------------------------------------------------------------
      // FEATURE — MARKET DATA & FISCAL-YEAR CONTROLS.
      // These four values drive the strict spec formulas on the Dashboard:
      //   NEPSE Return = (Latest − Opening) / Opening × 100
      //   Fund ROI     = (Latest NAV/share − FY Opening NAV) / FY Opening NAV × 100
      //   Alpha        = Fund ROI − NEPSE Return
      // The Opening Index is LOCKED by default: the fiscal-year opening value
      // is set once per year, so the store refuses edits until an admin
      // explicitly unlocks it (the lock state itself is logged whenever it
      // flips). Every override lands in the System Log for auditability.
      // -----------------------------------------------------------------
      setNepseOpeningIndex: (v) => {
        const n = Number(v)
        if (!Number.isFinite(n) || n <= 0) {
          throw new Error('The NEPSE Opening Index must be a positive number.')
        }
        if (get().settings.nepseOpeningIndexLocked) {
          throw new Error('The NEPSE Opening Index is LOCKED — unlock it before editing.')
        }
        const before = get().settings.nepseOpeningIndex
        set((s) => ({ settings: { ...s.settings, nepseOpeningIndex: round2(n) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'NEPSE_OPENING_SET',
          summary: `NEPSE Opening Index set: ${before} → ${round2(n)} (NEPSE Return recalculated)`,
          severity: 'info',
        })
      },

      setNepseOpeningIndexLocked: (locked) => {
        const before = get().settings.nepseOpeningIndexLocked
        set((s) => ({ settings: { ...s.settings, nepseOpeningIndexLocked: !!locked } }))
        if (before !== !!locked) {
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'NEPSE_OPENING_LOCK',
            summary: `NEPSE Opening Index ${locked ? 'LOCKED — editing disabled' : 'UNLOCKED — editing enabled'} by admin`,
            severity: 'warning',
          })
        }
      },

      setLatestNepseIndex: (v) => {
        const n = Number(v)
        if (!Number.isFinite(n) || n <= 0) {
          throw new Error('The Latest NEPSE Index must be a positive number.')
        }
        const before = get().settings.latestNepseIndex
        set((s) => ({ settings: { ...s.settings, latestNepseIndex: round2(n) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'NEPSE_LATEST_SET',
          summary: `Latest NEPSE Index set manually: ${before} → ${round2(n)} (NEPSE Return & Alpha recalculated)`,
          severity: 'info',
        })
      },

      setFyOpeningNav: (v) => {
        const n = Number(v)
        if (!Number.isFinite(n) || n <= 0) {
          throw new Error('The Fiscal Year Opening NAV must be a positive number.')
        }
        // ★ SPEC UPDATE — the FY Opening NAV is locked behind an edit toggle
        // exactly like the NEPSE Opening Index (updated only once per year).
        if (get().settings.fyOpeningNavLocked) {
          throw new Error('The Fiscal Year Opening NAV is LOCKED — unlock it before editing.')
        }
        const before = get().settings.fyOpeningNav
        set((s) => ({ settings: { ...s.settings, fyOpeningNav: round2(n) } }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'FY_OPENING_NAV_SET',
          summary: `Fiscal Year Opening NAV set manually: ${before} → ${round2(n)} (Fund ROI & Alpha recalculated)`,
          severity: 'info',
        })
      },

      setFyOpeningNavLocked: (locked) => {
        const before = get().settings.fyOpeningNavLocked
        set((s) => ({ settings: { ...s.settings, fyOpeningNavLocked: !!locked } }))
        if (before !== !!locked) {
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'FY_OPENING_NAV_LOCK',
            summary: `Fiscal Year Opening NAV ${locked ? 'LOCKED — editing disabled' : 'UNLOCKED — editing enabled'} by admin`,
            severity: 'warning',
          })
        }
      },

      // -------------------------------------------------------------
      // ★ SPEC UPDATE — BANK QR CONFIG (deposit tickets) + stock prices.
      // -------------------------------------------------------------
      setBankQrConfig: (patch) => {
        set((s) => ({
          settings: {
            ...s.settings,
            ...(patch.bankQrPayload !== undefined ? { bankQrPayload: String(patch.bankQrPayload).trim() } : {}),
            ...(patch.bankAccountName !== undefined ? { bankAccountName: String(patch.bankAccountName).trim() } : {}),
            ...(patch.bankAccountNumber !== undefined ? { bankAccountNumber: String(patch.bankAccountNumber).trim() } : {}),
            ...(patch.bankName !== undefined ? { bankName: String(patch.bankName).trim() } : {}),
          },
        }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'BANK_QR_CONFIG_SET',
          summary: 'Bank account / QR configuration updated — the investor deposit dialog now shows the new details',
          severity: 'info',
        })
      },

      setStockPrice: (symbol, price) => {
        const sym = String(symbol ?? '').trim().toUpperCase()
        if (!sym) throw new Error('Symbol is required.')
        const n = Number(price)
        set((s) => {
          const next = { ...s.settings.stockPrices }
          if (Number.isFinite(n) && n > 0) next[sym] = round2(n)
          else delete next[sym]
          return { settings: { ...s.settings, stockPrices: next } }
        })
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'STOCK_PRICE_SET',
          summary: `Current market price of ${sym} set to ${Number.isFinite(n) && n > 0 ? rs(round2(n)) : 'the latest trade price (override removed)'}`,
          severity: 'info',
        })
      },

      // -----------------------------------------------------------------
      // FEATURE — SOCIAL MEDIA MANAGEMENT (admin control panel).
      // Platforms/links shown on the investor portal's "Official KGF
      // Socials" card are fully dynamic: add, edit and remove at will. Every
      // change is logged; URLs are stored verbatim (mailto:/https both fine).
      // -----------------------------------------------------------------
      addSocialLink: (input) => {
        const platform = String(input.platform ?? '').trim()
        const url = String(input.url ?? '').trim()
        if (!platform) throw new Error('Enter the platform name (e.g. Facebook).')
        if (!url) throw new Error('Enter the link URL.')
        const link: SocialLink = {
          id: uid('soc'),
          platform,
          url,
          handle: input.handle?.trim() || undefined,
          createdAt: new Date().toISOString(),
        }
        set((s) => ({ socialLinks: [...s.socialLinks, link] }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'SOCIAL_ADD',
          summary: `Social platform added: ${platform} → ${url}`,
          severity: 'info',
          refId: link.id,
        })
        return link
      },

      updateSocialLink: (id, patch) => {
        const before = get().socialLinks.find((l) => l.id === id)
        set((s) => ({
          socialLinks: s.socialLinks.map((l) =>
            l.id === id
              ? {
                  ...l,
                  ...(patch.platform !== undefined ? { platform: String(patch.platform).trim() || l.platform } : {}),
                  ...(patch.url !== undefined ? { url: String(patch.url).trim() || l.url } : {}),
                  ...(patch.handle !== undefined ? { handle: patch.handle.trim() || undefined } : {}),
                }
              : l
          ),
        }))
        const after = get().socialLinks.find((l) => l.id === id)
        if (before && after) {
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'SOCIAL_UPDATE',
            summary: `Social platform edited: ${before.platform} → ${after.platform} (${after.url})`,
            severity: 'info',
            refId: id,
          })
        }
      },

      removeSocialLink: (id) => {
        const victim = get().socialLinks.find((l) => l.id === id)
        set((s) => ({ socialLinks: s.socialLinks.filter((l) => l.id !== id) }))
        if (victim) {
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'SOCIAL_REMOVE',
            summary: `Social platform removed: ${victim.platform} (${victim.url})`,
            severity: 'warning',
            refId: id,
          })
        }
      },

      // ---------------------------------------------------------------
      // ★ SPEC UPDATE — SIGN-UP LANDING CONTENT (requirement 1).
      // Contact number, prospectus PDF and the Management Team showcase
      // rendered on the public sign-up screen. Every change is audited.
      // ---------------------------------------------------------------
      setKgfContactNumber: (value) => {
        const next = String(value ?? '').trim()
        const before = get().settings.kgfContactNumber
        set((s) => ({ settings: { ...s.settings, kgfContactNumber: next } }))
        if (before !== next) {
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'CONTACT_NUMBER_SET',
            summary: `KGF contact number ${next ? `set to ${next}` : 'cleared'} — shown in the sign-up page's Contact KGF card`,
            severity: 'info',
          })
        }
      },

      setProspectusPdf: (pdf) => {
        if (pdf === null) {
          set((s) => ({ settings: { ...s.settings, prospectusPdf: null } }))
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'PROSPECTUS_REMOVED',
            summary: 'Prospectus PDF removed — the sign-up "Learn More" button now shows the coming-soon note',
            severity: 'warning',
          })
          return
        }
        const name = String(pdf.name ?? '').trim() || 'KGF-Prospectus.pdf'
        if (!String(pdf.dataUrl ?? '').startsWith('data:application/pdf')) {
          throw new Error('The prospectus must be a PDF file.')
        }
        set((s) => ({
          settings: { ...s.settings, prospectusPdf: { name, dataUrl: pdf.dataUrl, uploadedAt: new Date().toISOString() } },
        }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'PROSPECTUS_SET',
          summary: `Prospectus PDF published — "${name}" is now behind the sign-up page's Learn More button`,
          severity: 'info',
        })
      },

      addTeamMember: (input) => {
        const name = String(input.name ?? '').trim()
        const position = String(input.position ?? '').trim()
        if (name.length < 2) throw new Error('Enter the team member\'s full name.')
        if (!position) throw new Error('Enter the team member\'s position.')
        const member: TeamMember = {
          id: uid('team'),
          name,
          position,
          description: input.description?.trim() || undefined,
          social: input.social?.trim() || undefined,
          ...(input.photo ? { photo: input.photo } : {}),
          createdAt: new Date().toISOString(),
        }
        set((s) => ({ teamMembers: [...s.teamMembers, member] }))
        get().logSystem({
          actor: 'admin',
          category: 'SETTINGS',
          action: 'TEAM_MEMBER_ADD',
          summary: `Management Team member added — ${name} (${position}) now shows on the sign-up page`,
          severity: 'info',
          refId: member.id,
        })
        return member
      },

      updateTeamMember: (id, patch) => {
        const before = get().teamMembers.find((m) => m.id === id)
        set((s) => ({
          teamMembers: s.teamMembers.map((m) =>
            m.id === id
              ? {
                  ...m,
                  ...(patch.name !== undefined ? { name: String(patch.name).trim() || m.name } : {}),
                  ...(patch.position !== undefined ? { position: String(patch.position).trim() || m.position } : {}),
                  ...(patch.description !== undefined ? { description: patch.description.trim() || undefined } : {}),
                  ...(patch.social !== undefined ? { social: patch.social.trim() || undefined } : {}),
                  // photo: null clears it; a payload replaces it; undefined keeps it.
                  ...(patch.photo !== undefined ? { photo: patch.photo ?? undefined } : {}),
                }
              : m
          ),
        }))
        const after = get().teamMembers.find((m) => m.id === id)
        if (before && after && (before.name !== after.name || before.position !== after.position)) {
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'TEAM_MEMBER_UPDATE',
            summary: `Management Team member edited — ${before.name} (${before.position}) → ${after.name} (${after.position})`,
            severity: 'info',
            refId: id,
          })
        }
      },

      removeTeamMember: (id) => {
        const victim = get().teamMembers.find((m) => m.id === id)
        set((s) => ({ teamMembers: s.teamMembers.filter((m) => m.id !== id) }))
        if (victim) {
          get().logSystem({
            actor: 'admin',
            category: 'SETTINGS',
            action: 'TEAM_MEMBER_REMOVE',
            summary: `Management Team member removed — ${victim.name} (${victim.position}) no longer shows on the sign-up page`,
            severity: 'warning',
            refId: id,
          })
        }
      },

      // ------------------------------------------------------------------
      // STEP 5 — MANAGEMENT FEE (accrual + manual deduction)
      // The fee ACCRUES at (Fund NAV × rate/100) ÷ 365 per day but is NEVER
      // auto-charged: cash only leaves the fund when the admin confirms the
      // deduction modal.
      //
      // ISSUE 1 — WHERE THE MONEY GOES: the charge is paid out of the BANK
      // (EBL) account. The deduction is one ATOMIC unit of work (a single
      // set() = one consistent snapshot) that:
      //   1. appends the immutable FeeEvent (audit trail),
      //   2. appends the matching "Management fee" ledger row — BANK / OUT —
      //      whose notes quote the exact date AND time of the deduction, and
      //   3. advances the accrual clock (feeAccruedThrough).
      // The bank balance is DERIVED from the ledger (ledgerBalance → Fund NAV
      // = Portfolio Value + Bank + Broker), so the debit flows through every
      // metric with no second bookkeeping copy. Portfolio Value is therefore
      // NOT touched here — deducting both would double-count the same rupee.
      // Fund NAV still falls by exactly the fee, so the STEP 4 ordering
      // ("exit load applies AFTER management fees") holds by design.
      // ------------------------------------------------------------------
      setManagementFeePct: (pct) => {
        const before = get().settings.managementFeePct
        const next = clampFeePct(pct)
        set((s) => ({ settings: { ...s.settings, managementFeePct: next } }))
        if (before !== next) {
          get().logSystem({
            actor: 'admin',
            category: 'FEE',
            action: 'FEE_RATE_SET',
            summary: `Management fee rate set: ${before}% → ${next}% p.a.`,
            severity: 'info',
          })
        }
      },

      setFeeTrackingStart: (iso) => {
        if (!isIsoDate(iso)) return // garbage input → no-op (never corrupt settings)
        const before = get().settings.feeTrackingStart
        set((s) => ({ settings: { ...s.settings, feeTrackingStart: iso } }))
        if (before !== iso) {
          get().logSystem({
            actor: 'admin',
            category: 'FEE',
            action: 'FEE_START_SET',
            summary: `Fee tracking start moved: ${before} → ${iso}`,
            severity: 'info',
          })
        }
      },

      deductManagementFee: (date, note) => {
        if (!isIsoDate(date)) {
          throw new Error('Enter a valid deduction date (yyyy-mm-dd).')
        }
        const todayIso = new Date().toISOString().slice(0, 10)
        if (date > todayIso) {
          throw new Error('The deduction date cannot be in the future.')
        }
        const s = get()
        const metrics = computeFundMetrics(s)
        if (!(metrics.fundNav > 0)) {
          throw new Error('Fund NAV is zero — there is nothing to charge the fee on.')
        }
        const feePct = clampFeePct(s.settings.managementFeePct)
        const dailyFee = dailyManagementFee(metrics.fundNav, feePct)
        if (dailyFee <= 0) {
          // Rate check precedes the window check: with a 0% rate the accrual is
          // meaningless regardless of how many days have passed.
          throw new Error('The fee rate is 0% — nothing to deduct.')
        }
        const through = s.settings.feeAccruedThrough ?? s.settings.feeTrackingStart
        const days = accruedDays(through, date)
        if (days <= 0) {
          throw new Error('Nothing to deduct — the fee is already up to date through ' + through + '.')
        }
        const amount = round2(dailyFee * days)
        if (amount > metrics.fundNav) {
          throw new Error('The accrued fee exceeds the whole Fund NAV — check the tracking start date.')
        }
        // ISSUE 1 — audit: the exact moment this deduction was executed and
        // the id of the ledger row that debits the bank account.
        const recordedAt = new Date().toISOString()
        const ledgerEntryId = uid('led')
        const event: FeeEvent = {
          id: uid('fee'),
          date,
          days,
          navAtFee: metrics.fundNav,
          dailyFee,
          amount,
          feeRatePct: feePct,
          throughAfter: date,
          kind: 'auto',
          note: note?.trim() || undefined,
          recordedAt,
          ledgerEntryId,
        }
        const feeLedgerEntry: LedgerEntry = {
          id: ledgerEntryId,
          // The statement places the debit on the fee's business date; the
          // notes below carry the exact execution date AND time.
          date,
          account: 'BANK',
          direction: 'OUT',
          category: 'Management fee',
          label: 'Management fee',
          amount,
          notes: [
            `Management fee charged through ${date}`,
            `${days} day${days === 1 ? '' : 's'} × ${rs(dailyFee)}/day @ ${feePct}% p.a. on NAV ${rs(metrics.fundNav)}`,
            `deducted at ${recordedAt}`,
            note?.trim() ? `note: ${note.trim()}` : '',
          ]
            .filter(Boolean)
            .join(' — '),
        }
        // ATOMIC UNIT OF WORK — one set(): fee event + bank debit + accrual
        // clock advance land together or not at all (a throw above leaves the
        // whole state untouched; there is no partial commit to clean up).
        set((st) => ({
          feeEvents: [event, ...st.feeEvents],
          ledger: [feeLedgerEntry, ...st.ledger],
          settings: {
            ...st.settings,
            // Bank balance derives from the ledger row above (BANK / OUT).
            // Portfolio Value intentionally unchanged — no double-count.
            feeAccruedThrough: date,
          },
        }))
        get().logSystem({
          actor: 'admin',
          category: 'FEE',
          action: 'FEE_DEDUCT',
          summary: `Management fee deducted: ${rs(amount)} = ${days}d × ${rs(dailyFee)} (${feePct}% p.a. on NAV ${rs(metrics.fundNav)}) — bank (EBL) debited, "Management fee" ledger entry recorded${note?.trim() ? ` — ${note.trim()}` : ''}`,
          severity: 'info',
          refId: event.id,
        })
        return event
      },

      // ------------------------------------------------------------------
      // ★ SPEC UPDATE — MANUAL MANAGEMENT FEE (Cash Inflow / Cash Outflow).
      // Inside the Management Fee section the admin records a manual fee
      // entry by hand: a typed amount + date + note + DIRECTION, in CASH
      // INFLOW / CASH OUTFLOW terms:
      //   • direction 'IN' (default) — CASH INFLOW: INCREASES the management
      //     fee (fee income / charge recorded by hand).
      //   • direction 'OUT' — CASH OUTFLOW: DECREASES the management fee
      //     (a fee refund / correction).
      // ★ DECOUPLED FROM THE BANK: manual entries are pure fee-ledger
      // records — they NEVER create a bank ledger row and never move the
      // Bank balance. ONLY the automated daily-accrual deduction
      // (deductManagementFee below) subtracts from the Bank account. Manual
      // entries also never move the accrual clock (throughAfter stays null).
      // ------------------------------------------------------------------
      recordManualManagementFee: (input) => {
        if (!isIsoDate(input.date)) {
          throw new Error('Enter a valid fee date (yyyy-mm-dd).')
        }
        const amount = round2(Number(input.amount))
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error('The fee amount must be a positive number.')
        }
        // 'IN' (default) = Cash Inflow — the management fee INCREASES.
        // 'OUT' = Cash Outflow — the management fee DECREASES.
        const direction = input.direction === 'OUT' ? 'OUT' : 'IN'
        const s = get()
        const metrics = computeFundMetrics(s)
        if (!(metrics.fundNav > 0)) {
          throw new Error('Fund NAV is zero — record the fee after the fund has assets.')
        }
        const feePct = clampFeePct(s.settings.managementFeePct)
        const recordedAt = new Date().toISOString()
        const event: FeeEvent = {
          id: uid('fee'),
          date: input.date,
          days: 0,
          navAtFee: metrics.fundNav,
          dailyFee: amount, // manual entries carry the typed amount as their "daily" figure
          amount,
          feeRatePct: feePct,
          throughAfter: null, // never moves the accrual clock
          kind: 'manual',
          direction, // 'IN' = Cash Inflow (fee increases) · 'OUT' = Cash Outflow (fee decreases)
          note: input.note?.trim() || undefined,
          recordedAt,
          // NO ledgerEntryId — manual entries are deliberately decoupled from
          // the Bank account (requirement 3).
        }
        // ATOMIC UNIT OF WORK — the fee-ledger record lands alone; no bank row.
        set((st) => ({
          feeEvents: [event, ...st.feeEvents],
        }))
        get().logSystem({
          actor: 'admin',
          category: 'FEE',
          action: 'FEE_MANUAL_RECORD',
          summary: `Management fee manual entry: ${rs(amount)} ${direction === 'IN' ? 'CASH INFLOW (fee increased)' : 'CASH OUTFLOW (fee decreased)'} on ${input.date} — fee-ledger record only (Bank account untouched), accrual clock unchanged${input.note?.trim() ? ` — ${input.note.trim()}` : ''}`,
          severity: 'info',
          refId: event.id,
        })
        return event
      },

      // ISSUE 1 + SPEC UPDATE — exact reversal of a fee charge. Three eras
      // and three kinds of events exist:
      //  • Ledger-linked events (ledgerEntryId set — auto accrual deductions
      //    and LEGACY manual fees that still debited the bank): removing the
      //    linked "Management fee" ledger row restores the bank balance.
      //  • Legacy PV-era events (no ledgerEntryId, kind 'auto'): those
      //    lowered Portfolio Value, so the reversal restores it.
      //  • NEW manual fee entries (kind 'manual', direction IN/OUT, no
      //    ledger link): pure fee-ledger records — reversal just removes the
      //    record; neither Bank nor Portfolio Value was ever touched.
      //  • 'auto' events participate in the accrual clock; 'manual' events do
      //    not. Deleting an auto event rolls feeAccruedThrough back to the
      //    latest surviving AUTO deduction (or null = tracking start) so the
      //    deleted days become chargeable again. Manual events are ignored
      //    when recomputing the clock.
      // All mutations share one set() — atomic.
      deleteFeeEvent: (id) => {
        const s = get()
        const event = s.feeEvents.find((e) => e.id === id)
        if (!event) return { ok: false, error: 'Fee event not found.' }
        const remaining = s.feeEvents.filter((e) => e.id !== id)
        // Roll the accrual clock back to the latest surviving AUTO deduction
        // (or to null = tracking start) so the deleted days become chargeable.
        const autoRemaining = remaining.filter((e) => (e.kind ?? 'auto') === 'auto')
        const restoredThrough = autoRemaining.length
          ? autoRemaining.reduce((a, e) => (e.date > a ? e.date : a), autoRemaining[0].date)
          : null
        const kind = event.kind ?? 'auto'
        const hadLedgerLink = typeof event.ledgerEntryId === 'string' && !!event.ledgerEntryId
        const legacyPvEra = !hadLedgerLink && kind === 'auto'
        set((st) => ({
          feeEvents: remaining,
          ledger: hadLedgerLink
            ? st.ledger.filter((l) => l.id !== event.ledgerEntryId)
            : st.ledger,
          settings: {
            ...st.settings,
            // Only legacy PV-era events ever lowered Portfolio Value.
            portfolioValue: legacyPvEra
              ? round2(st.settings.portfolioValue + event.amount)
              : st.settings.portfolioValue,
            feeAccruedThrough: restoredThrough,
          },
        }))
        const reversalEffect = hadLedgerLink
          ? 'credited back to the bank (its linked ledger row was removed)'
          : legacyPvEra
            ? 'returned to Portfolio Value (legacy event without a ledger link)'
            : 'removed from the fee ledger (manual entry — Bank and Portfolio Value were never touched)'
        get().logSystem({
          actor: 'admin',
          category: 'FEE',
          action: 'FEE_REVERSE',
          summary: `Fee entry reversed: ${rs(event.amount)} ${reversalEffect} (${kind === 'manual' ? `manual ${event.direction === 'OUT' ? 'Cash Outflow' : 'Cash Inflow'} entry` : `${event.days}d @ ${rs(event.dailyFee)}`}, ${event.date})`,
          severity: 'warning',
          refId: id,
        })
        return { ok: true }
      },

      // ------------------------------------------------------------------
      // STEP 6 (portal overhaul) — FUND REQUESTS & SUPPORT TICKETS
      // Requests are a QUEUE, not a money movement: submitting never changes
      // investors, txns or PV. Only an admin approval executes money, and it
      // does so through the SAME audited actions the admin dialogs use, so an
      // approval lands in the System Log twice (request decision + money event).
      // ------------------------------------------------------------------
      submitFundRequest: (input) => {
        const investor = get().investors.find((i) => i.id === input.investorId)
        if (!investor) throw new Error('Investor not found.')
        const amount = round2(Number(input.amount))
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error('Enter an amount greater than zero.')
        }
        const type: FundRequestType = input.type === 'WITHDRAW_MONEY' ? 'WITHDRAW_MONEY' : 'ADD_MONEY'
        const request: FundRequest = {
          id: uid('req'),
          investorId: investor.id,
          investorName: investor.name,
          kgfUid: investor.kgfUid,
          type,
          amount,
          note: input.note?.trim() || undefined,
          status: 'PENDING',
          createdAt: new Date().toISOString(),
          ...(input.attachment ? { attachment: input.attachment } : {}),
        }
        set((s) => ({ fundRequests: [request, ...s.fundRequests] }))
        get().logSystem({
          actor: investor.kgfUid,
          category: 'REQUEST',
          action: type === 'ADD_MONEY' ? 'ADD_MONEY_REQUESTED' : 'WITHDRAW_MONEY_REQUESTED',
          summary: `${investor.kgfUid} requested to ${type === 'ADD_MONEY' ? 'ADD' : 'WITHDRAW'} ${rs(amount)}${request.note ? ` — "${request.note}"` : ''} (awaiting admin approval)`,
          severity: 'info',
          refId: request.id,
        })
        return request
      },

      resolveFundRequest: (id, decision, adminNote) => {
        const s = get()
        const request = s.fundRequests.find((r) => r.id === id)
        if (!request) throw new Error('Request not found.')
        if (request.status !== 'PENDING') {
          throw new Error(`This request was already ${request.status.toLowerCase()}.`)
        }
        const note = adminNote?.trim() || undefined

        if (decision === 'REJECTED') {
          const resolved: FundRequest = {
            ...request,
            status: 'REJECTED',
            resolvedAt: new Date().toISOString(),
            adminNote: note,
          }
          set((st) => ({ fundRequests: st.fundRequests.map((r) => (r.id === id ? resolved : r)) }))
          get().logSystem({
            actor: 'admin',
            category: 'REQUEST',
            action: 'FUND_REQUEST_REJECTED',
            summary: `${request.type === 'ADD_MONEY' ? 'Add' : 'Withdraw'}-money request of ${rs(request.amount)} by ${request.kgfUid} REJECTED${note ? ` — ${note}` : ''}`,
            severity: 'warning',
            refId: id,
          })
          return resolved
        }

        // APPROVED — execute through the exact audited money pipeline. Pricing
        // uses the CURRENT NAV/share at approval time (a queued request is not
        // a price lock). Any failure (e.g. insufficient FIFO shares) throws
        // BEFORE the request is mutated, so it stays PENDING for the admin.
        const metrics = computeFundMetrics(s)
        if (!(metrics.navPerShare > 0)) {
          throw new Error('Fund NAV/share is not available — cannot price this request.')
        }
        const todayIso = new Date().toISOString().slice(0, 10)
        let txn: InvestorTxn
        let summary: string
        if (request.type === 'ADD_MONEY') {
          txn = get().addMoney(
            request.investorId,
            request.amount,
            todayIso,
            `Approved request ${request.id}${note ? ` — ${note}` : ''}`
          )
          summary = `Add-money request approved for ${request.kgfUid}: ${rs(txn.amount)} → ${txn.sharesDelta.toLocaleString('en-US', { maximumFractionDigits: 3 })} sh @ ${rs(txn.navAtTxn)}`
        } else {
          const sharesOut = round6(request.amount / metrics.navPerShare)
          txn = get().withdrawShares(
            request.investorId,
            sharesOut,
            todayIso,
            `Approved request ${request.id}${note ? ` — ${note}` : ''}`
          )
          summary = `Withdraw-money request approved for ${request.kgfUid}: ${Math.abs(txn.sharesDelta).toLocaleString('en-US', { maximumFractionDigits: 3 })} sh redeemed, net ${rs(txn.amount)} (exit load ${rs(txn.exitLoad ?? 0)})`
        }
        const resolved: FundRequest = {
          ...request,
          status: 'APPROVED',
          resolvedAt: new Date().toISOString(),
          adminNote: note,
          txnId: txn.id,
        }
        set((st) => ({ fundRequests: st.fundRequests.map((r) => (r.id === id ? resolved : r)) }))
        get().logSystem({
          actor: 'admin',
          category: 'REQUEST',
          action: 'FUND_REQUEST_APPROVED',
          summary,
          severity: 'info',
          refId: id,
        })
        return resolved
      },

      submitSupportTicket: (input) => {
        const investor = get().investors.find((i) => i.id === input.investorId)
        if (!investor) throw new Error('Investor not found.')
        const subject = String(input.subject ?? '').trim()
        const message = String(input.message ?? '').trim()
        if (!subject) throw new Error('Enter a subject for your ticket.')
        if (message.length < 5) throw new Error('Describe your issue in at least 5 characters.')
        const ticket: SupportTicket = {
          id: uid('tkt'),
          investorId: investor.id,
          investorName: investor.name,
          kgfUid: investor.kgfUid,
          // FEATURE: contact snapshots — the admin panel offers WhatsApp /
          // Email actions for this ticket even if the record changes later.
          investorPhone: investor.phone || undefined,
          investorEmail: investor.email || undefined,
          subject,
          message,
          status: 'OPEN',
          createdAt: new Date().toISOString(),
        }
        set((st) => ({ supportTickets: [ticket, ...st.supportTickets] }))
        get().logSystem({
          actor: investor.kgfUid,
          category: 'SUPPORT',
          action: 'TICKET_SUBMITTED',
          summary: `Support ticket opened — "${subject}"`,
          severity: 'info',
          refId: ticket.id,
        })
        return ticket
      },

      // FEATURE (support upgrade): resolving a ticket now carries an admin
      // REPLY — the admin composes the answer directly in the resolve dialog;
      // it is stored on the ticket (adminReply / replyAt) and rendered back to
      // the investor in their portal. An empty reply resolves without one.
      resolveSupportTicket: (id, reply) => {
        const ticket = get().supportTickets.find((t) => t.id === id)
        if (!ticket) return { ok: false, error: 'Ticket not found.' }
        if (ticket.status !== 'OPEN') return { ok: false, error: 'This ticket is already resolved.' }
        const trimmedReply = String(reply ?? '').trim()
        const resolved: SupportTicket = {
          ...ticket,
          status: 'RESOLVED',
          resolvedAt: new Date().toISOString(),
          ...(trimmedReply ? { adminReply: trimmedReply, replyAt: new Date().toISOString() } : {}),
        }
        set((st) => ({ supportTickets: st.supportTickets.map((t) => (t.id === id ? resolved : t)) }))
        get().logSystem({
          actor: 'admin',
          category: 'SUPPORT',
          action: 'TICKET_RESOLVED',
          summary: `Support ticket resolved — "${ticket.subject}" (${ticket.kgfUid})${trimmedReply ? ` — reply sent: "${trimmedReply}"` : ''}`,
          severity: 'info',
          refId: id,
        })
        return { ok: true }
      },

      // ------------------------------------------------------------------
      // ★ SPEC UPDATE — DELETE RESOLVED TICKETS.
      // Resolved/rejected requests and resolved tickets no longer stay in the
      // list forever: the admin can delete them (PENDING items must first be
      // approved/rejected). Deletion is logged with a full snapshot.
      // ------------------------------------------------------------------
      deleteFundRequest: (id) => {
        const victim = get().fundRequests.find((r) => r.id === id)
        if (!victim) return { ok: false, error: 'Request not found.' }
        if (victim.status === 'PENDING') {
          return { ok: false, error: 'This request is still PENDING — approve or reject it before deleting.' }
        }
        set((s) => ({ fundRequests: s.fundRequests.filter((r) => r.id !== id) }))
        get().logSystem({
          actor: 'admin',
          category: 'REQUEST',
          action: 'FUND_REQUEST_DELETED',
          summary: `Resolved request deleted from the inbox — ${victim.kgfUid} ${victim.type === 'ADD_MONEY' ? 'ADD' : 'WITHDRAW'} ${rs(victim.amount)} (${victim.status}${victim.resolvedAt ? `, resolved ${victim.resolvedAt}` : ''})`,
          severity: 'warning',
          refId: id,
        })
        return { ok: true }
      },

      deleteSupportTicket: (id) => {
        const victim = get().supportTickets.find((t) => t.id === id)
        if (!victim) return { ok: false, error: 'Ticket not found.' }
        if (victim.status !== 'RESOLVED') {
          return { ok: false, error: 'Only RESOLVED tickets can be deleted — resolve it first.' }
        }
        set((s) => ({ supportTickets: s.supportTickets.filter((t) => t.id !== id) }))
        get().logSystem({
          actor: 'admin',
          category: 'SUPPORT',
          action: 'TICKET_DELETED',
          summary: `Resolved ticket deleted from the inbox — "${victim.subject}" (${victim.kgfUid})`,
          severity: 'warning',
          refId: id,
        })
        return { ok: true }
      },

      // ------------------------------------------------------------------
      // ★ SPEC UPDATE — PUBLIC SIGN-UP / REGISTRATION FLOW.
      //  • submitSignUpRequest: any visitor can register interest from the
      //    portal login screen — no auth. Lands as a PENDING ticket.
      //  • resolveSignUpRequest(APPROVED): creates the investor AUTOMATICALLY
      //    (email = permanent login UID, serial auto-issued, temp password
      //    generated). REJECTED leaves the fund untouched.
      //  • Existing investors may also re-register: approval just updates
      //    nothing twice — a duplicate email is refused with a clear error.
      // ------------------------------------------------------------------
      submitSignUpRequest: (input) => {
        const name = String(input.name ?? '').trim()
        const email = String(input.email ?? '').trim()
        if (name.length < 2) throw new Error('Enter your full name.')
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error('Enter a valid email address — it becomes your login UID.')
        }
        const intended = Number(input.intendedAmount)
        const request: SignUpRequest = {
          id: uid('su'),
          name,
          email,
          phone: input.phone?.trim() || undefined,
          affiliation: input.affiliation?.trim() || undefined,
          message: input.message?.trim() || undefined,
          ...(Number.isFinite(intended) && intended > 0 ? { intendedAmount: round2(intended) } : {}),
          // ★ Onboarding flow — agreement acceptance + payment proof.
          ...(input.agreedAt ? { agreedAt: input.agreedAt } : {}),
          ...(input.attachment ? { attachment: input.attachment } : {}),
          status: 'PENDING',
          createdAt: new Date().toISOString(),
        }
        set((s) => ({ signUpRequests: [request, ...s.signUpRequests] }))
        get().logSystem({
          actor: email,
          category: 'REQUEST',
          action: 'SIGNUP_REQUESTED',
          summary: `Onboarding application submitted — ${name} <${email}>${request.intendedAmount ? ` (intends ${rs(request.intendedAmount)})` : ''}${request.agreedAt ? ' · agreement accepted' : ''}${request.attachment ? ' · payment proof attached' : ''} (awaiting admin approval)`,
          severity: 'info',
          refId: request.id,
        })
        return request
      },

      resolveSignUpRequest: (id, decision, opts) => {
        const s = get()
        const request = s.signUpRequests.find((r) => r.id === id)
        if (!request) return { ok: false, error: 'Sign-up request not found.' }
        if (request.status !== 'PENDING') {
          return { ok: false, error: `This sign-up request was already ${request.status.toLowerCase()}.` }
        }
        const adminNote = opts?.adminNote?.trim() || undefined

        if (decision === 'REJECTED') {
          const resolved: SignUpRequest = {
            ...request,
            status: 'REJECTED',
            resolvedAt: new Date().toISOString(),
            adminNote,
          }
          set((st) => ({ signUpRequests: st.signUpRequests.map((r) => (r.id === id ? resolved : r)) }))
          get().logSystem({
            actor: 'admin',
            category: 'REQUEST',
            action: 'SIGNUP_REJECTED',
            summary: `Sign-up request of ${request.name} <${request.email}> REJECTED${adminNote ? ` — ${adminNote}` : ''}`,
            severity: 'warning',
            refId: id,
          })
          return { ok: true }
        }

        // APPROVED — create the investor automatically. The email is the
        // login UID and must still be free (it may have been taken since).
        if (s.investors.some((i) => (i.email ?? '').toLowerCase() === request.email.toLowerCase())) {
          return {
            ok: false,
            error: `The email ${request.email} is already registered — approve a different sign-up or edit the existing investor instead.`,
          }
        }
        const amount = round2(Number(opts?.investmentAmount ?? request.intendedAmount ?? 0))
        if (!Number.isFinite(amount) || amount < 0) {
          return { ok: false, error: 'The initial investment amount must be zero or more.' }
        }
        let created: AddInvestorResult
        try {
          created = get().addInvestor({
            name: request.name,
            email: request.email,
            phone: request.phone,
            affiliation: request.affiliation,
            entryDate: opts?.entryDate?.trim() || new Date().toISOString().slice(0, 10),
            investmentAmount: amount,
            entryNav: opts?.entryNav,
            // Live entry (default): the cash enters the Bank ledger at approval.
          })
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Could not create the investor.' }
        }
        const resolved: SignUpRequest = {
          ...request,
          status: 'APPROVED',
          resolvedAt: new Date().toISOString(),
          adminNote,
          createdInvestorId: created.investor.id,
          createdKgfUid: created.investor.kgfUid,
        }
        set((st) => ({ signUpRequests: st.signUpRequests.map((r) => (r.id === id ? resolved : r)) }))
        get().logSystem({
          actor: 'admin',
          category: 'REQUEST',
          action: 'SIGNUP_APPROVED',
          summary: `Sign-up approved — investor ${created.investor.kgfUid} (${created.investor.name}) added to Investor Data with login email ${request.email}; temp password issued`,
          severity: 'info',
          refId: id,
        })
        return { ok: true, tempPassword: created.tempPassword, investor: created.investor }
      },

      deleteSignUpRequest: (id) => {
        const victim = get().signUpRequests.find((r) => r.id === id)
        if (!victim) return { ok: false, error: 'Sign-up request not found.' }
        if (victim.status === 'PENDING') {
          return { ok: false, error: 'This sign-up request is still PENDING — approve or reject it before deleting.' }
        }
        set((s) => ({ signUpRequests: s.signUpRequests.filter((r) => r.id !== id) }))
        get().logSystem({
          actor: 'admin',
          category: 'REQUEST',
          action: 'SIGNUP_DELETED',
          summary: `Sign-up request deleted from the inbox — ${victim.name} <${victim.email}> (${victim.status})`,
          severity: 'warning',
          refId: id,
        })
        return { ok: true }
      },
    }),
    {
      // CLEAN-START: the key was bumped v2 → v3 so every browser orphans its
      // previously persisted demo/seeded state and boots at zero — no manual
      // localStorage clear is needed on any device.
      name: FUND_STATE_KEY,
      version: 13,
      // SHARED BACKEND (Firebase RTDB): when firebase-config.ts is filled in,
      // the persist layer reads/writes the Realtime Database (all devices see
      // the same fund); otherwise it falls back to per-browser localStorage.
      storage: createJSONStorage(() => createFundStorage()),
      // v3 (Task 1): Investor.watermark became a DERIVED value (Σ of DEPOSIT
      // rows). Strip any stale stored value from previously persisted state.
      // v4 (STEP 4): inject the penaltyWindowDays default into settings that
      // predate the exit-load feature (persisted value wins when present).
      // v5 (STEP 5): inject the management-fee defaults + empty feeEvents for
      // state that predates the fee feature (persisted values win when present).
      // v6 (STEP 6): inject the empty systemLogs audit trail for state that
      // predates the logging feature (existing logs win when present).
      // v7 (STEP 6 overhaul): inject empty fundRequests/supportTickets queues
      // for state that predates the portal request system.
      // v8 (STEP 5 overhaul): trades became STRICT fund-level workbook rows —
      // strip investorUid / status / exitPrice from persisted trades and
      // default decisionMaking to 'Individual'.
      // v9 (FEATURE: strict transaction dropdown) — backfill the strict
      // category on legacy free-text ledger rows (best-effort label match).
      // v10 (FEATURE: admin control panel) — inject the market-data defaults
      // (opening/latest NEPSE index, FY opening NAV, lock) + the socialLinks
      // list for state that predates the control-panel feature.
      // v11 (SPEC UPDATE 2026-11) — inject the new NAV-formula settings
      // (payables / cash dividend receivables / other assets), the FY-opening
      // NAV lock, the bank-QR config, the stockPrices map and the empty
      // sign-up queue; backfill feeEvents without a `kind` as 'auto'.
      // v12 — manual fee direction re-mapped to Cash Inflow / Cash Outflow:
      // 'IN' now means the fee INCREASES (charge), 'OUT' means it DECREASES
      // (refund). Legacy rows are converted once at migration time.
      // v13 (SPEC UPDATE — onboarding) — inject the sign-up landing settings
      // (KGF contact number, prospectus PDF) and the empty teamMembers list
      // for state that predates the sign-up landing / onboarding feature.
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<FundState>
        const investors = (p.investors ?? []).map((i) => {
          const legacy = i as Investor & { watermark?: number }
          const { watermark: _stale, ...rest } = legacy
          return rest
        })
        // v8 — legacy trades carry the removed investorUid/status/exitPrice
        // fields; strip them and give decisionMaking a sane fallback.
        const trades: Trade[] = (p.trades ?? []).map((t) => {
          const legacy = t as Trade & { investorUid?: string; status?: string; exitPrice?: number }
          const { investorUid: _uid, status: _status, exitPrice: _exit, ...rest } = legacy
          return {
            ...rest,
            side: (rest.side ?? 'BUY') as Trade['side'],
            decisionMaking:
              rest.decisionMaking && DECISION_GUARD.has(rest.decisionMaking)
                ? rest.decisionMaking
                : DEFAULT_TRADE_DECISION,
          }
        })
        // v9 — categorise legacy free-text ledger rows where possible; rows
        // that match nothing stay label-only and still render everywhere.
        const ledger: LedgerEntry[] = (p.ledger ?? []).map((e) => {
          if (isLedgerCategory(e.category)) return e
          const matched = matchLedgerCategory(e.label)
          return matched ? { ...e, category: matched } : e
        })
        // v11 — feeEvents recorded before the manual-fee feature default to
        // 'auto' (they were accrual deductions, which do move the clock).
        // v12 — manual entries re-map to the Cash Inflow / Cash Outflow
        // semantics: rows WITHOUT a direction were charges → 'IN' (fee
        // increases); rows recorded by the previous build carry the OPPOSITE
        // meaning ('OUT' = charge, 'IN' = refund) → swap them once.
        const feeEvents: FeeEvent[] = (p.feeEvents ?? []).map((e) => {
          const base: FeeEvent = {
            ...e,
            kind: e.kind ?? 'auto',
            throughAfter: e.throughAfter ?? null,
          }
          if (base.kind !== 'manual') return base
          base.direction = base.direction === undefined ? 'IN' : base.direction === 'IN' ? 'OUT' : 'IN'
          return base
        })
        // Explicit field-level fallbacks — spreading `p.settings` wholesale
        // would type required fields as `number | undefined` (TS2322).
        const settings: FundSettings = {
          portfolioValue: p.settings?.portfolioValue ?? 0,
          benchmarkReturn: p.settings?.benchmarkReturn ?? 0,
          sectors: p.settings?.sectors ?? [],
          nextUidNumber: p.settings?.nextUidNumber ?? 1,
          penaltyWindowDays: p.settings?.penaltyWindowDays ?? DEFAULT_PENALTY_WINDOW_DAYS,
          managementFeePct: p.settings?.managementFeePct ?? DEFAULT_MANAGEMENT_FEE_PCT,
          // Tracking starts the day the fee feature first migrates — never
          // back-charge days the admin could not see accruing.
          feeTrackingStart: p.settings?.feeTrackingStart ?? new Date().toISOString().slice(0, 10),
          feeAccruedThrough: p.settings?.feeAccruedThrough ?? null,
          // v10 — market data & fiscal-year controls. Defaults are the KGF
          // workbook's "IMPORTANT DATA" strip (opening 2599.43 / latest
          // 2664.06 / FY NAV 8.86); the opening index seeds LOCKED.
          nepseOpeningIndex: p.settings?.nepseOpeningIndex ?? SEED_NEPSE_OPENING_INDEX,
          nepseOpeningIndexLocked: p.settings?.nepseOpeningIndexLocked ?? true,
          latestNepseIndex: p.settings?.latestNepseIndex ?? SEED_NEPSE_LATEST_INDEX,
          fyOpeningNav: p.settings?.fyOpeningNav ?? SEED_FY_OPENING_NAV,
          // v11 — SPEC UPDATE fields (safe defaults for pre-update state).
          cashDividendReceivables: p.settings?.cashDividendReceivables ?? 0,
          otherAssets: p.settings?.otherAssets ?? 0,
          payables: p.settings?.payables ?? 0,
          fyOpeningNavLocked: p.settings?.fyOpeningNavLocked ?? true,
          stockPrices: p.settings?.stockPrices ?? {},
          bankQrPayload: p.settings?.bankQrPayload ?? '',
          // v13 — empty default (was the placeholder 'Kalash Growth Fund'):
          // a clean boot shows the designated agreement details until the
          // admin configures Accounts → Bank Account.
          bankAccountName: p.settings?.bankAccountName ?? '',
          bankAccountNumber: p.settings?.bankAccountNumber ?? '',
          bankName: p.settings?.bankName ?? '',
          // v13 — sign-up landing content (safe defaults for pre-update state).
          kgfContactNumber: p.settings?.kgfContactNumber ?? '',
          prospectusPdf: p.settings?.prospectusPdf ?? null,
        }
        return {
          ...p,
          investors,
          trades,
          ledger,
          feeEvents,
          systemLogs: p.systemLogs ?? [],
          fundRequests: p.fundRequests ?? [],
          supportTickets: p.supportTickets ?? [],
          signUpRequests: p.signUpRequests ?? [],
          socialLinks: p.socialLinks ?? [],
          teamMembers: p.teamMembers ?? [],
          settings,
        } as FundState
      },
    }
  )
)

// REALTIME SYNC (Firebase RTDB): when another device writes the shared fund
// node, re-hydrate through the persist layer (fresh read → migrate → merge)
// so every open device converges. No-op when Firebase is not configured or
// outside a browser (SSR, regression tests).
subscribeRemoteFundState(() => {
  void useFundStore.persist.rehydrate()
})

// Wire the deferred accessor used by the login password verifier.
storeInstance = useFundStore.getState()

// Convenience selector hooks ----------------------------------------------
// NOTE: never return a freshly-built array from a Zustand selector — React 19
// requires a cached snapshot. Subscribe to raw arrays and filter via useMemo.

export function useInvestorById(id: string | undefined): Investor | undefined {
  return useFundStore((s) => (id ? s.investors.find((i) => i.id === id) : undefined))
}

/**
 * STEP 1 (duplicate-key crash): render-safe investor list for dropdowns.
 * Dedupes by id and kgfUid so <SelectItem> key/value pairs can never collide,
 * even if persisted browser data contains twin records (e.g. two "KGF-082").
 * The raw array is untouched — the Investors table keeps showing twin rows so
 * the admin can delete the stale one.
 */
export function useUniqueInvestors(): Investor[] {
  const investors = useFundStore((s) => s.investors)
  return useMemo(() => dedupeInvestors(investors), [investors])
}

export function sectorUsageCount(trades: Trade[], sector: string): number {
  return trades.filter((t) => (t.sector ?? '').trim().toUpperCase() === sector.trim().toUpperCase()).length
}

export type { FundSettings, FundState, Investor, InvestorTxn, LedgerEntry, FeeEvent, SystemLogEntry, TeamMember, Trade, TradeDecision, TradeSide, FundRequest, FundRequestStatus, FundRequestType, SupportTicket, SignUpRequest, SignUpRequestStatus, TicketStatus, SocialLink }
