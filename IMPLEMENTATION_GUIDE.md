# KGF FY 83/84 — IMPLEMENTATION GUIDE (v3)

Implementation map for developers: routing/auth architecture, every formula's
execution point, the Excel import parsing structure, the Name Collision modal
trigger, and exactly where to insert a real backend (Supabase / Firebase).

> **v3 headline change:** all NEPSE (Nepal Stock Exchange) live-fetch
> integrations have been **removed**. Benchmark return is a manual input.
> Shares are handled **entirely internally by KGF** — nothing in this codebase
> calls any external market data service.

---

## 1. Routing & Authentication Architecture

### 1.1 Route map

| Route | File | Portal | Protection |
|---|---|---|---|
| `/` | `src/app/page.tsx` | **Investor Portal** — login → forced password change → investor dashboard | Investor session (`localStorage`) |
| `/finance` | `src/app/finance/page.tsx` | **Admin Portal** — Dashboard, Investor Data, Trade Log, Accounts | Strict admin gate (`sessionStorage`) |

### 1.2 Hidden admin protection (verified)

* The investor portal contains **zero** links, buttons, or hints pointing to
  `/finance` (search the investor components for "finance" — only this guide
  mentions it).
* Navigating directly to `/finance` renders **only** `AdminLogin`
  (`src/components/kgf/admin-login.tsx`) until authenticated. Nothing about
  the admin app (module bar, data, layout) is rendered before auth.
* The master password is hardcoded to **exactly `Original`**, declared once in
  `src/lib/auth-store.ts` → `ADMIN_PASSWORD`, checked in
  `useAdminAuth.loginAdmin()`.
* The admin session is stored in **`sessionStorage`** (`kgf-admin-session`),
  so it is **tab-scoped**: a new tab/always a fresh authentication. The
  investor session is `localStorage` (`kgf-investor-session`) so investors
  survive refreshes on their device.
* To harden further (production): replace the client gate with HTTP Basic Auth
  at the reverse proxy for `/finance`, or middleware + httpOnly cookie session.

### 1.3 Auth flows

**Investor first login (forced password change):**

```
Login (KGF UID + temp password)
  → store.loginInvestor() verifies hash, returns mustChangePassword
  → page.tsx renders <ForceChangePassword/> if mustChangePassword
  → changeInvestorPassword() sets the new hash + clears the flag
  → only then is the investor dashboard rendered
```

**Admin adds an investor:**
`InvestorFormDialog → store.addInvestor()` → `generateTempPassword()`
(`src/lib/format.ts`, 8-char crypto-random, ambiguous chars excluded) →
stored as `passwordHash = hashPassword(temp)` with `mustChangePassword: true`
→ the temp password is revealed **once** to the admin in a copyable dialog.
Admin can regenerate any time via "Reset password" (row action).

---

## 2. BACKEND INSERTION POINTS (Supabase / Firebase)

The app is a **client-side mock**: Zustand `persist` (localStorage, key
`kgf-fund-store-v2`) holds all data and mock auth hashes passwords with a
salted djb2 (`src/lib/format.ts → hashPassword`). **This is demo-grade only.**
Swap in a real backend at these exact seams:

| Concern | File / function today | Supabase insertion | Firebase insertion |
|---|---|---|---|
| Investor login | `src/lib/store.ts → loginInvestor()` | `supabase.auth.signInWithPassword({ email: '<uid>@kgf.local', password })`; keep KGF UID in a `profiles` table keyed by `auth.uid` | `signInWithEmailAndPassword` with a mapped `uid@kgf.local` |
| Forced password change | `store.changeInvestorPassword()` | `supabase.auth.updateUser({ password })` + flip `must_change_password` column | `updatePassword(user, newPw)` via Admin SDK after reauth |
| Temp password creation | `store.addInvestor()` / `resetInvestorPassword()` | Admin-SDK `admin.createUser({ email, password })`; invite by email instead of copy-paste | `createUser({ email, password })` Admin SDK |
| Admin gate | `src/lib/auth-store.ts → useAdminAuth` | Custom claim `role: 'admin'` checked in RLS policies + middleware | Custom claim `admin: true` + Security Rules |
| Fund data (investors/txns/trades/ledger/settings) | whole `src/lib/store.ts` | Tables mirroring `src/lib/types.ts`; replace each `set(...)` with insert/update + `useSyncExternalStore` or React Query over `supabase.from(...)` | Firestore collections `investors/`, `txns/`, `trades/`, `ledger/`, `settings/config` |
| Password hashing | `format.ts → hashPassword` | delete — Supabase/Argon2 handles it | delete — Firebase handles it |

Practical migration order: (1) auth, (2) investors + txns, (3) trades, (4)
ledger/settings. Keep `src/lib/metrics.ts` and `src/lib/txn-math.ts` as pure
shared logic — they are backend-agnostic and unit-tested
(`scripts/flow-test.ts`).

---

## 3. ★ ALPHA FORMULA — EXECUTION LOCATION

**Single source of truth:** `src/lib/metrics.ts → computeFundMetrics()`

```ts
roi     = (fundNav − totalInvested) / totalInvested × 100
fundNav = portfolioValue + bankBalance + brokerBalance   // ledger-derived
alpha   = roi − settings.benchmarkReturn                 // ★ the formula
```

* **Fund ROI** is derived automatically from state — no input needed.
* **Benchmark Return** is a **manual input** on the Dashboard
  (`DashboardModule → setBenchmarkReturn()` → `settings.benchmarkReturn`).
  This replaced the removed NEPSE integration.
* **Alpha is therefore fully automatic**: edit Portfolio Value, record a money
  event, or change the benchmark — any state change re-runs
  `computeFundMetrics` and the ALPHA card updates instantly
  (`src/components/kgf/dashboard/dashboard-module.tsx`, "Alpha — Automatic
  Calculation" panel shows both inputs live).

**Semantics (important):** NAV/share is flow-neutral (share mechanics below),
but **ROI is money-weighted**: a deposit at fair NAV grows Total Invested
without growing Rs profit, so pooled ROI%/Alpha dilute toward 0 exactly like a
spreadsheet would. This is by design and asserted numerically in
`scripts/flow-test.ts` Step 1.

---

## 4. EXCEL IMPORT — PARSING STRUCTURE

Both importers share the same 4-stage pipeline (drag & drop → parse → preview →
commit). Files are parsed with the `xlsx` package (`cellDates: true`,
first sheet, `sheet_to_json({ defval: '' })`).

### 4.1 Investor import — `src/components/kgf/investors/investor-import-dialog.tsx`

**Exact 12-field mapping (spec order):**

| # | Column header | Alias list (case/space-insensitive) | Notes |
|---|---|---|---|
| 1 | Entry Date | `entry date`, `date joined`, `date` | Excel dates → ISO; unparseable strings (e.g. `Magh 15, 2082`) pass through |
| 2 | KGF UID | `kgf uid`, `kgfuid`, `uid`, `investor uid`, `sn` | normalized via `normalizeKgfUid()` (`"2"`, `"SN 2"`, `"kgf-2"` → `KGF-002`); blank → auto next UID |
| 3 | Name | `name`, `investor name` | required |
| 4 | Phone | `phone`, `phone number`, `number`, `contact`, `mobile` | maps the workbook's `NUMBER` column |
| 5 | Email | `email`, `e-mail`, `email address` | |
| 6 | Affiliation | `affiliation`, `relationship` | |
| 7 | Investment Amount | `investment amount`, `invested`, `amount`, `capital` | required > 0 |
| 8 | Entry NAV | `entry nav`, `nav` | if blank: derived from Amount/Shares. **When present it wins** — shares are always recomputed as Amount ÷ Entry NAV |
| 9 | No. of Shares | `no. of shares`, `number of shares`, `shares`, `units` | **always derived** (`Amount ÷ Entry NAV`); the sheet value is only used to imply Entry NAV when the NAV column is blank |
| 10 | Watermark | `watermark`, `total money raised` | parsed for the preview note but **ignored** — Watermark is auto-derived from Money History (Σ of the investor's DEPOSIT rows) |
| 11 | Current Portfolio Value | `current portfolio value`, `cpv`, `portfolio value` | parsed + shown in preview, then **recalculated live** (Shares × fund NAV/share) |
| 12 | P/L (%) | `p/l (%)`, `p/l`, `profit/loss (%)` | same — recalculated live |

Implementation map: `HEADER_ALIASES` (constants) → `mapHeaders()` → row loop
(validation, UID dedupe) → `ParsedRow[]` preview table → **Import** calls
`store.addInvestor(row, { liveEntry: false })` per row (historical cash —
does **not** bump Portfolio Value; every imported investor gets a temp
password + forced change). Existing KGF UIDs are **skipped**; duplicate names
are allowed (collision policy, §5). `downloadTemplate()` exports a CSV with
the exact 12 headers.

### 4.2 Trade import — `src/components/kgf/trades/trade-import-dialog.tsx`

`TRADE_ALIASES` covers the real KGF workbook headers (`Portfolio Manager`,
`Stock Ticker`, `Sector`, `Action`, `Date`, `Share Quantity`,
`Stock Price per Share`, `Thesis`, `Take profit`, `Stop Loss`, `Risk:Reward`)
plus generic aliases. Normalizers:
`normalizeSide()` (Buy/Sell), `normalizeStatus()` (defaults: exitPrice →
CLOSED else OPEN), `parseRR()` (**`"1:3"` text → `3`**, plain numbers pass),
`toISODate()`. Unknown sectors are imported as-is and flagged in the preview.
Commit via `store.importTrades(rows)`.

### 4.3 Risk:Reward UI & the "shows 0" bug fix

File: `src/components/kgf/trades/trade-form.tsx` + `src/lib/metrics.ts →
suggestRiskReward()`.

* Root cause of the old bug: uncoerced inputs / divide-by-zero rendered `0`
  or blank. `suggestRiskReward()` now coerces with `Number()` and returns
  **`null` for impossible inputs** (missing prices, SL ≥ entry, TP ≤ entry) —
  it can never emit a bogus `0`.
* `ratio = (TP − entry) / (entry − SL)`; reward = `TP − entry`;
  risk = `entry − SL` (per-share Rs amounts).
* The input box is **editable**: typing stores
  `{ sig: entry|tp|sl, value }`; the manual value wins only while prices are
  unchanged — any Entry/TP/SL change auto-refills a fresh suggestion
  (no stale overrides). "Reset to suggestion" clears the override.
* The helper line below the input renders **exactly**:

  ```
  Suggested 1 : [X] — from Take Profit & Stop Loss (Rs [reward] vs Rs [risk]) · editable
  ```

  e.g. `Suggested 1 : 3.32 — from Take Profit & Stop Loss (Rs 134.5 vs Rs 40.5) · editable`.
  Format string builder: `metrics.ts → riskRewardHelperText()`. When no
  suggestion is possible it degrades to guidance text instead of `0`.

---

## 5. NAME COLLISION MODAL — TRIGGER LOCATION

File: `src/components/kgf/investors/investor-form.tsx`

1. **Trigger point:** `handleSubmit()` → **add path** →
   `findNameCollision(form.name)` (normalizes case/spaces/punctuation via
   `format.ts → normalizeName`; edit path excluded by id).
2. If a different investor shares the name → sets `collision` state → opens
   the **Name Collision Modal** with the exact spec copy:

   > *"An investor with this name already exists. Do you want to edit the
   > existing investor, or add this as a completely new investor?"*

3. Buttons:
   * **Edit Existing Investor** — closes the add dialog, reopens it bound to
     the existing record (`onSwitchToExisting`, wired in
     `investors-module.tsx`).
   * **Add As New Investor** — `proceedWithAdd()` → `store.addInvestor()`
     (KGF UID remains the unique identifier; same-name investors are legal).
   * **Cancel** — aborts.

The store itself does **not** block duplicate names — the gate lives entirely
in the form so admins get the explicit choice every time.

---

## 6. SHARE MECHANICS (Withdraw Shares / Add Money / Money History)

Files: `src/lib/txn-math.ts` (pure math, unit-tested) +
`src/lib/store.ts → addMoney / withdrawShares / deleteInvestorTxn`.

### 6.1 ★ STRICT SHARE RULE (Task 1 — single source of truth)

```
shares = investment_amount / entry_nav        ← sharesFromInvestment()
```

* **`Investor.entryNav` is the LIVE AVERAGE cost NAV** (`investmentAmount ÷
  shares`, full float precision via `averageEntryNav()`). It is recomputed
  after **every** money event and every edit, so the equation holds at all
  times. The ORIGINAL first-entry NAV is preserved on the investor's
  `initial` Money History row (`navAtTxn`) for audit.
* **`shares` is a derived value, never an input.** `applyInvestorEdit()` (the
  Edit Investor payload parser) ignores any `shares` key and always recomputes
  it from `(investmentAmount, entryNav)`; garbage payloads (`NaN`, `''`, `≤ 0`
  NAV) fall back to the current values instead of NaN-poisoning the record.
* **Edit Investor journal sync** — `syncInitialTxnRows()` rebuilds the opening
  row as `total − every other row's delta`, so later Add Money rows are never
  double-counted into the derived Watermark, and its `navAtTxn` snapshot is
  refreshed (the historic stale-NAV bug).
* Edit-form floor: Investment Amount cannot go below the capital added after
  the initial entry (would force a negative opening deposit).
* **WATERMARK = Σ of all DEPOSIT rows for that investor**
  (`investorWatermark()` in metrics.ts) — total capital invested. Grows on
  Add Money, NOT reduced by Withdraw Shares (withdrawals are capital
  returned). Never stored, never manually editable; `Investor.watermark` was
  removed and the persist migration (store v3) strips stale values.
* Regression proof: `bun run scripts/task1-verify.ts` (must be ALL PASS).

### 6.2 Flow mechanics (unchanged core)

Files: `src/lib/txn-math.ts` (pure math, unit-tested) +
`src/lib/store.ts → addMoney / withdrawShares / deleteInvestorTxn`.

* **Add Money A** → issue `A / NAV/share` shares at the **current** fund
  NAV/share; `investmentAmount += A`; `Portfolio Value += A`.
* **Withdraw Shares S** (v3 replacement for "Take Out Money") → redeem
  `S` shares at the current NAV/share → payout `S × NAV/share`; cost basis
  reduced **proportionally** (`investmentAmount × S/sharesHeld`), which keeps
  the investor's P/L% invariant; `Portfolio Value −= payout`.
* Every event is journaled as an `InvestorTxn` with exact deltas
  (`amount`, `sharesDelta`, `costDelta`, `fundDelta`, `navAtTxn`).
* **Deleting an adjustment row reverses exactly** (`reverseTxn`); the opening
  row is anchored and cannot be deleted.
* **Invariants** (proved in `scripts/flow-test.ts`): NAV/share unchanged by
  money events; Rs investor profit unchanged by a deposit at fair NAV;
  full exit zeroes cleanly; over-withdrawal rejected. The pre-v3 bug —
  issuing at the investor's original Entry NAV, which diluted NAV/share and
  crashed Alpha — is guarded against by an explicit regression test.
* New investors created via the form are **live entries**: their cash enters
  the fund at the current NAV/share (flow-neutral). Imported rows are
  historical (`liveEntry: false`, no Portfolio Value bump).

---

## 7. DATA MODEL REFERENCE

`src/lib/types.ts` — `Investor` (kgfUid unique, auth fields),
`InvestorTxn` (journal), `Trade` (optional `investorUid` attribution),
`LedgerEntry` (BANK/BROKER, OPENING/IN/OUT), `FundSettings`
(`portfolioValue`, manual `benchmarkReturn`, dynamic `sectors`,
`nextUidNumber`). Boot state: `src/lib/seeds.ts → createEmptyState()` — ZERO
data; the legacy `seedState` fixture below it is test-only.

## 8. ACCESS (CLEAN-START BUILD)

The store boots with **ZERO data** (`seeds.ts → createEmptyState`; persist key
`kgf-fund-store-v3` orphans all previously persisted demo state). There are no
demo investors — the admin creates the first one (UID `KGF-001`) from Investor
Data → Add Investor.

| Portal | ID | Password | Notes |
|---|---|---|---|
| `/` investor | admin-created (e.g. `KGF-001`) | set at creation | investor portal |
| `/finance` admin | — | `Original` | tab-scoped session |

`seedState` in `src/lib/seeds.ts` is kept ONLY as the regression-test fixture
(the test scripts re-arm it via `useFundStore.setState(structuredClone(seedState))`).

## 9. VERIFICATION CHECKLIST

```bash
npx tsc --noEmit        # types clean (src/)
bun run lint            # eslint clean
bun run scripts/flow-test.ts   # 27 numeric checks — must be ALL PASS
bun run scripts/task1-verify.ts # Task 1 (strict share rule + watermark) — ALL PASS
```

Browser: `/` shows investor login (no admin trace) → KGF-002 forces password
change → dashboard shows holdings/history; `/finance` directly → admin gate
("Original") → 4 modules. Manual spot-checks: Name Collision modal on duplicate
name; Withdraw Shares flow-neutrality (NAV/share unchanged after redeem);
R:R helper text exact format; sector delete blocked when used; trade Excel
import; alpha auto-update on benchmark edit.

## 10. DEPLOYING TO GITHUB PAGES (STATIC HOSTING)

GitHub Pages serves **static files only** — it cannot run the Node server that
`output: "standalone"` produces, and it cannot run `/api/*` route handlers.

**What is wired up:**

| Piece | Purpose |
|---|---|
| `bun run build:static` | `NEXT_STATIC_EXPORT=1 next build` → static site in `./out` |
| `next.config.ts` | Dual-target: `export` (Pages) vs `standalone` (server); `trailingSlash`, `images.unoptimized`, optional `NEXT_PUBLIC_BASE_PATH` |
| `.github/workflows/deploy.yml` | Builds the static export on push to `main`/`master` and publishes it via GitHub Actions |
| `.nojekyll` (+ workflow `touch`) | Stops Jekyll from eating the `_next/` folder (classic blank-page cause) |
| `404.html` (copy of `index.html`) | SPA fallback so deep links / refreshes load the app shell |
| `src/lib/nepse-proxy.ts` | NEPSE proxy logic preserved for future server hosting; the `/api/nepse` route is intentionally absent on static hosting — the UI falls back to manual price/index entry |

**Go-live steps:**

1. Push the repo to GitHub; in **Settings → Pages → Build and deployment →
   Source** select **GitHub Actions**.
2. Push (or re-run the workflow) — the site goes live at
   `https://<user>.github.io/<repo>/`.
3. If you keep the `*.github.io/<repo>` URL: add a repo **Variable**
   `NEXT_PUBLIC_BASE_PATH = /<repo>` (Settings → Secrets and variables →
   Actions → Variables) so asset URLs get the correct prefix.
4. Custom domain: point DNS at Pages (A records `185.199.108-111.153`, or
   CNAME for `www` → `<user>.github.io`), enable **Enforce HTTPS**, and set a
   repo **Variable** `CUSTOM_DOMAIN = www.yourdomain.com` — the workflow then
   writes the `CNAME` file into each publish.

**Data model reminder:** the app persists 100% in each visitor's browser
(`localStorage` via Zustand). GitHub Pages has no database — every browser is a
separate, isolated fund dataset, and clearing site data resets it.

## 11. FIREBASE REALTIME DATABASE (SHARED BACKEND)

The per-browser localStorage has been replaced by ONE shared Firebase RTDB
node, so the admin and every investor see the same fund state on any device.

**Data flow:** the Zustand persist layer reads/writes the entire persisted
state (`{ state, version }` JSON) at RTDB node `kgf-fund-store-v3` through the
async adapter in `src/lib/firebase-store.ts`. An `onValue` listener
re-hydrates the store whenever ANOTHER device writes (echoes of this device's
own writes are skipped via a last-written JSON guard), so all open devices
converge within ~1s. Writes are debounced (150ms trailing). Migration
versioning (v10) is unchanged — persist runs the same `migrate` on every
remote read.

**Security model:** browsers sign in ANONYMOUSLY (Firebase Auth, no UI) and
the database rules only allow access when `auth != null`. The Web SDK config
in `src/lib/firebase-config.ts` is public by design — it identifies, not
authorizes; the rules are the lock.

**Setup (one-time):**

1. `src/lib/firebase-config.ts` — paste `apiKey`, `messagingSenderId`, `appId`
   from Firebase Console → Project settings → General → Your apps → Web app
   (databaseURL/projectId are pre-filled). Empty keys = app transparently
   falls back to per-browser localStorage.
2. Firebase Console → Build → Authentication → Sign-in method → enable
   **Anonymous**.
3. Firebase Console → Realtime Database → Rules → paste and Publish:

```json
{
  "rules": {
    "kgf-fund-store-v3": {
      ".read": "auth != null",
      ".write": "auth != null"
    }
  }
}
```

(Root-level access stays denied; only the fund-state node is exposed.)

**Fallback ladder:** Firebase configured + working → shared RTDB; config
missing or init/auth failing → per-browser localStorage with a console
warning (`[kgf-firebase] unavailable`). Regression tests and SSR never touch
Firebase (no `window` / empty keys → synchronous localStorage path).

---

## 12. ★ SPEC UPDATE 2026-11 — COMPREHENSIVE FEATURE SET

Implemented end-to-end (store v11 migration + UI); regression-tested by
`bun scripts/spec-update-test.ts` (plus the 14 legacy suites, all green).

### 12.1 Dashboard & KPI hierarchy
* **Primary spotlight cards** (large, orange ring): NAV / Share · Fund ROI (%)
  · Alpha (%) · **Remaining Investable Funds** (= Bank + Broker). All other
  KPIs render **compact**; new cards: **Total No. of Shares** and Remaining
  Investable Funds. "PORTFOLIO VALUE" is renamed **"MARKET VALUE OF EQUITY
  INVESTMENTS"** (settings field name unchanged: `portfolioValue`).
* **Both benchmark inputs locked**: `nepseOpeningIndexLocked` (existing) +
  new `fyOpeningNavLocked` with `setFyOpeningNavLocked()`; `setFyOpeningNav`
  throws while locked; flips audited (`FY_OPENING_NAV_LOCK`).

### 12.2 Accounts & NAV formula
* Accounts has **four tabs**: Transactions · Bank Account · Broker Account ·
  Management Fee. The Transactions tab is ONE unified journal table (BANK +
  BROKER combined): newest first, sortable by date / amount / type, filterable
  by account, cash flow (Cash Inflow / Cash Outflow), transaction type and
  date range, with per-row Edit (manual rows only — auto rows created by
  deposits/withdrawals/fees/dividends keep their reconciliation) and Delete.
  The Bank Account and Broker Account tabs each ALSO carry their own per-
  account ledger below the summary cards — newest first, same structure as
  the Management Fee ledger. All money-direction labels read "Cash Inflow" /
  "Cash Outflow".
  The Fee tab hosts the accrual UI, the Deduct Accrued Fee modal, **manual
  fee recording in Cash Inflow / Cash Outflow terms** (`recordManualManagementFee`
  — FeeEvent `kind: 'manual'` + `direction`: 'IN' = Cash Inflow INCREASES the
  management fee (charge), 'OUT' = Cash Outflow DECREASES it (refund);
  v12 migrate converts legacy rows once) and the Fee Earnings cash-book
  (net = inflows − outflows; the accrual reconciliation covers AUTO events
  only). Manual entries NEVER touch the Bank account or `feeAccruedThrough`.
* **New Net Asset formula** (metrics.ts):
  `Fund NAV = portfolioValue + bankBalance + brokerBalance +
  cashDividendReceivables + otherAssets − payables`. The management-fee
  accrual is NO LONGER subtracted. New manual settings inputs:
  `payables` / `cashDividendReceivables` / `otherAssets` (inline-editable in
  the NAV Breakdown table).
* **Equity MV strictly manual**: `addMoney` / `withdrawShares` /
  `deleteInvestorTxn` / `addInvestor(live)` never touch `portfolioValue` —
  cash flows exclusively through auto-written Bank ledger rows.

### 12.3 Automated bank ledger + withdrawal accounting
* DEPOSIT → one BANK/IN row, category `Investor Deposit`, notes =
  `<Name> (<KGF-UID>) — …`.
* WITHDRAW → THREE bank rows that reconcile exactly (gross = payout + fee
  + load):
  1. `Investor Withdrawal` — Cash OUTFLOW −(G − L − fee): the NET payout the
     investor actually receives;
  2. `Transaction Fees` — Cash OUTFLOW −fee (transaction cost deducted from
     the Bank Account);
  3. `Exit Load` — Cash INFLOW +L: exit-load income CREDITED (+) to the Bank
     Account (retained by the fund).
  Total bank debit = G − L (payout + fee − load credit); the retained load
  stays in the bank as income and is never added to Equity MV. Net-paid
  figures ride on the txn (`bankLedgerIds`, `txFee`, `netPaid`); deleting the
  row removes its three rows.
* Guard: redemptions whose proceeds are below load + 10 are refused.

### 12.4 Investors — permanent identity & email login
* `deleteInvestor` **no longer re-sequences** UIDs (the ISSUE 3 shift was the
  reported bug). `id` is a permanent UUID, `kgfUid` a permanent serial; the
  counter moves forward-only (`max + 1`).
* **Email = login UID**: unique per registry (add + edit enforced); portal
  login accepts email (case-insensitive) or KGF UID. Email column added.
* **Editable watermark**: `Investor.watermarkOverride` — blank = derived
  Σ-deposits (`investorWatermark(txns, id, override)`); OVR badge in table.

### 12.5 Sign-up flow
* `signUpRequests: SignUpRequest[]` + `submitSignUpRequest` (public) /
  `resolveSignUpRequest` (APPROVED → `addInvestor` with the email as login
  UID + temp password; REJECTED → no change) / `deleteSignUpRequest`.
* Admin UI: Requests tab → "Sign-Up Requests" section; portal login screen →
  "Sign Up / Register" dialog.

### 12.6 Tickets & attachments
* `deleteFundRequest` / `deleteSupportTicket` / `deleteSignUpRequest` —
  resolved/rejected items only (PENDING refused).
* `FundRequest.attachment` (compressed data-URL ≤ 300 KB,
  `src/lib/attachment.ts`): deposit dialog shows the **KGF bank QR**
  (`settings.bankQrPayload` + account fields, edited in Accounts → Bank
  Account, rendered via the `qrcode` package) and accepts a payment
  screenshot; withdrawal dialog accepts the investor's **wallet/bank QR**
  image. Admin Requests tab renders a "View proof" viewer.

### 12.7 Trades & Portfolio Analysis
* `TradeSide` extended: **BONUS** (units up at zero cost → avg cost falls) and
  **DIVIDEND** (qty × dividend-per-share = cash, auto BANK/IN `Cash Dividend`
  row linked via `Trade.ledgerEntryId`; delete reverses it).
* **Oversell validation** (`src/lib/holdings.ts`): average-cost simulation of
  the journal (BUY + BONUS − SELL, cost reduces by the average on sells).
  Enforced in `addTrade` (probe included), `updateTrade` (hypothetical
  journal), `importTrades` (merged journal) and live in the trade form.
* **Portfolio Analysis module** (`/finance` nav): holdings table (Symbol,
  Sector, Units, Avg Cost, **Current Market Price** (manual per symbol via
  `settings.stockPrices`, fallback = latest trade price), Total Cost, Current
  Value, P/L Rs & %, Weight %) + two recharts pies: **Stock-wise** and
  **Sector-wise** allocation.

### 12.8 Security
* **Master password gate** (`src/components/kgf/security/master-password-dialog.tsx`):
  Mass Delete All Investor Data (after the DELETE ALL DATA phrase) and Clear
  All Logs each require `ADMIN_PASSWORD` ("Original") in a modal before the
  store action runs.

### 12.9 Static export & build
* `bun run build:static` now wraps `scripts/build-static.sh`, which stashes
  `src/app/api/**` (server-only route handlers) out of the app tree for the
  export and restores them afterwards — GitHub Pages stays static-only while
  the standalone build keeps `/api/nepse` for future Node hosting.
