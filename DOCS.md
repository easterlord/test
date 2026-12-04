# KGF FY 83/84 — Application Documentation (v3)

User-facing guide to the two-portal investment fund management app.
**All NEPSE live-data integrations have been removed — shares are managed
entirely internally by KGF.** Developer/implementation map:
[`IMPLEMENTATION_GUIDE.md`](./IMPLEMENTATION_GUIDE.md).

---

## 1. Portals & Sign-in

### Investor Portal — `/`
* Opens on the **Investor Login** screen. Sign in with your **email**
  (your permanent login UID, like NAASA Securities) **or** your KGF UID
  (e.g. `KGF-001`). Both identifiers are permanent — deleting another
  investor never changes them.
* **Sign-Up landing sections.** Beneath the login card the page shows the
  public fund content, all managed from the admin Dashboard:
  * **About KGF** — the fund introduction (Nepal's first Student-Managed
    Investment Fund).
  * **Contact KGF** — the official contact number (tap to call/message).
  * **Learn More** — opens the official **KGF Prospectus PDF** in a new tab
    (a coming-soon note shows until the admins upload it).
  * **KGF Management Team** — photo, name, position, description and the
    social/contact handle of every team member.
* **Sign Up / Register:** the button opens the multi-step **KGF Investor
  Onboarding Form** (≈ 2 minutes):
  1. **Personal Details** — the registration fields (email = permanent login
     UID), validated, then **Next**.
  2. **Investor Agreement** — the full agreement in a scrollable reader;
     **Back** / **Agree** (the acceptance is recorded with a timestamp).
  3. **Payment & Proof** — the KGF bank account **QR code** (from Accounts →
     Bank Account) plus the designated account details
     (Everest Bank Limited — Sarthak Bikram Thapa — `01200501209520`);
     attach the **payment proof** (image or PDF receipt) — **Submit** stays
     disabled until a proof is attached.
  4. **Confirmation** — the application (details + agreement timestamp +
     proof) lands in the admin **Requests** queue, and you see the
     thank-you message: the team reviews it and follows up.
* **First login:** accounts created by the admin start with a random temporary
  password. You are **forced to change it** before any data is shown.
* After login you can see (read-only): your shares, current value, P/L %, the
  fund NAV/share, your full **Money History**, and any trades attributed to
  your UID — plus a fund snapshot (NAV, ROI, Alpha).
* Change your password anytime via the **Password** button; **Sign Out** ends
  the session.

### Admin Portal — `/finance` (hidden)
* No link exists anywhere in the investor portal. Type `/finance` in the URL.
* Strict separate login screen — password `Original`.
* The admin session is **tab-scoped** (closing the tab locks it again).
* Hosts the four modules below via the module bar.

---

## 2. Dashboard (Admin)

KPI cards — solid white header (black text) + solid bright orange body
(centered value) — over the "KGF FY 83/84 DASHBOARD" banner on deep navy
`#0A2540`. **Hierarchy:** only NAV / Share, Fund ROI (%), Alpha (%) and
Remaining Investable Funds get the large spotlight cards; every other KPI
renders compact.

| Card | Meaning |
|---|---|
| NAV / Share ★ | Fund NAV ÷ total shares (single pooled NAV) |
| Fund ROI (%) ★ | (NAV/share − FY Opening NAV) ÷ FY Opening NAV × 100 |
| Alpha (%) ★ | Fund ROI − NEPSE Return |
| Remaining Investable Funds ★ | Bank Balance + Broker Balance |
| Total No. of Shares | Σ shares held by all investors |
| Total Invested | Σ investor cost bases (+ watermark subtitle) |
| Fund NAV (Net Asset) | see the exact formula below | |
| NAV / Share | single pooled NAV ÷ total shares |
| ROI (%) | (Fund NAV − Total Invested) ÷ Total Invested |
| **ALPHA (%)** | **automatic**: ROI − Benchmark Return |
| Portfolio Value | the manual mark-to-market input |

* **Locked benchmark inputs:** BOTH the NEPSE Opening Index and the KGF
  (Fiscal-Year) Opening NAV sit behind lock/unlock toggles — they are yearly
  inputs, so editing requires unlocking first; every lock flip is audited.
* **Market Value of Equity Investments:** dedicated manual input (*Update*).
  It is STRICTLY manual — investor deposits, withdrawals and exit loads never
  touch it (that cash flows through the Bank ledger instead). Edit it any
  time to reflect market moves.
* **Fund NAV Breakdown** shows the exact Net Asset formula:
  **Market Value of Equity Investments + Broker Balance + Bank Balance +
  Cash Dividend Receivables + Other Assets − Payables**. Receivables, other
  assets and Payables are manual inline inputs; the management fee is NOT
  part of this formula (it is tracked separately in Accounts → Management
  Fee).
* **Admin Control Panels (bottom of the Dashboard):**
  * **Social Media Management** — add/edit/remove the platforms shown in the
    portal's "Official KGF Socials" card.
  * **Sign-Up Page & Onboarding** — everything the public sign-up screen
    shows:
    * **Contact KGF** — enter/update the contact number shown on the landing.
    * **Learn More (Prospectus)** — upload/replace/remove the official
      Prospectus **PDF** (≤ 2 MB) behind the sign-up page's "Learn More"
      button; *View* opens the current PDF.
    * **KGF Management Team** — add/edit/remove showcase members with photo
      upload, name, position, description and social media ID / contact link.
    Every change goes live immediately and is recorded in the System Log.

## 3. Investor Data (Admin)

* **Permanent identity:** the internal record id is a permanent
  non-sequential UUID; the KGF UID serial and the **email** never change.
  Deleting an investor does **NOT** renumber anyone (the old shift-on-delete
  bug is fixed) and freed serials are never re-issued. The **email is the
  investor's login UID** and must be unique across the registry.
* **KGF UID** (`KGF-001` style) is auto-assigned and permanent.
* **Strict share rule:** `shares = Investment Amount ÷ Entry NAV`, always —
  shares are never an independent input. Entry NAV shown is the live average
  cost NAV, auto-synced by every money event; the original first-entry NAV
  stays on the initial Money History row. The Edit dialog shows shares
  auto-calculated live and refuses NAV/amount combinations that would break
  the journal.
* **Watermark** = total capital invested (Σ of every Add Money row in Money
  History) — auto-derived by default, but **manually editable per investor**
  (blank = auto-calculate; a typed value overrides — useful for legacy
  investors whose initial investment differs from their NAV-based entry
  value). Withdrawals never reduce it; overridden rows are marked OVR.
* Table: UID, name, **email (login UID)**, phone, affiliation, entry date,
  investment, entry NAV, shares, watermark (derived / OVR), **Current Value**
  (shares × NAV/share), **P/L (%)** — recalculated live. Search across all
  fields.
* **Add Investor:** generates the next UID + a random temporary password
  (revealed once, copyable). Leave Entry NAV/Shares blank to issue shares at
  the current fund NAV/share (flow-neutral).
* **Name Collision modal:** adding a name that already exists prompts
  *"An investor with this name already exists. Do you want to edit the
  existing investor, or add this as a completely new investor?"* — with
  **Edit Existing Investor** / **Add As New Investor** / **Cancel**. Same-name
  investors are therefore allowed, but only after explicit confirmation.
* **Row actions:** Money History · Add Money · **Withdraw Shares** · Edit ·
  Reset password (new temp password + forced change) · Delete.
* **Money History dialog:** counters (money in/out, cost, value) + full
  journal (DEPOSIT/WITHDRAW, shares Δ, NAV at txn). Deleting an adjustment
  row reverses its exact share/cost/cash deltas. Opening rows are locked.
* **Add Money:** cash in → shares issued at the current fund NAV/share; an
  automatic **Bank Cash-In row** is written with the investor's name in Notes
  (never added to Equity Market Value).
* **Withdraw Shares** (replaces "Take Out Money"): redeem a chosen number of
  shares (25% / 50% / All shortcuts) at the current fund NAV/share; the bank
  is debited automatically with TWO Cash-Out rows — the **net payout to the
  investor** (gross − exit load − flat **NPR 10 transaction fee**, investor's
  name in Notes) and the **NPR 10 fee** itself. The exit load is retained in
  the Bank as fund income (never added to Equity Market Value).
* **Import:** Excel/CSV with the exact 12-column mapping (Entry Date, KGF UID,
  Name, Phone, Email, Affiliation, Investment Amount, Entry NAV, No. of
  Shares, Watermark, Current Portfolio Value, P/L (%)). Shares are always
  recomputed as Investment Amount ÷ Entry NAV; the sheet Watermark column is
  accepted but ignored (auto-derived). Existing UIDs are
  skipped; duplicate names allowed; a downloadable template is included.
  Imported investors get temporary passwords too.
* **Export CSV:** the same 12 columns, ready for re-import.

## 4. Trade Log (Admin)

* Full fund-level journal: manager, symbol, sector, **action side
  (BUY / SELL / BONUS SHARES / CASH DIVIDEND)**, qty, price, TP/SL, **R:R**,
  thesis.
* **BONUS SHARES:** record free bonus shares — quantity adjusts upward at
  zero cost so the average cost per share falls. No cash moves.
* **CASH DIVIDEND:** quantity = entitled shares, price = dividend per share;
  the total is auto-credited to the Bank ledger as a "Cash Dividend" row
  (deleting the trade reverses it).
* **Oversell validation:** the SELL quantity is checked against the units
  currently held (BUY + BONUS − SELL) live in the form AND in the store —
  attempting to sell more than held shows a clear warning/validation alert
  and is refused.
* **Risk:Reward (fixed):** the input box is editable and the suggestion
  engine can no longer show `0`/blank. With Entry, Take Profit and Stop Loss
  filled, the helper line renders exactly:
  `Suggested 1 : 2.5 — from Take Profit & Stop Loss (Rs 15 vs Rs 6) · editable`
  (values from your inputs, ratio = reward/risk). Editing the box keeps your
  override; changing TP/SL/Entry auto-refreshes the suggestion; *Reset to
  suggestion* restores it.
* **Sectors:** dropdown is dynamic — add inline in the form, or open
  **Sectors** manager to add / delete. Only **unused** sectors can be deleted
  (locked with a usage count otherwise).
* **Investor filter:** pick a KGF UID in the toolbar to see that investor's
  attributed trade history; "All investors" shows the fund.
* **Import:** Excel/CSV mapping the KGF workbook headers (Portfolio Manager,
  Stock Ticker, Sector, Action, Date, Share Quantity, Stock Price per Share,
  Thesis, Take profit, Stop Loss, Risk:Reward — `"1:3"` text supported) plus
  generic aliases, with preview/validation and template download.
* **Export CSV** mirrors the same headers.

## 5. Accounts (Admin) — three sub-sections

* **Bank Account / Broker Account / Management Fee** tabs.
* **Bank Account:** running balance, quick **In / Out**, the bank-style
  chronological statement, and the **Bank Account QR & Details** editor — the
  QR payload / account name / number shown to investors on the Add-Money
  dialog **and** on onboarding Step 3 (the public form falls back to the
  designated agreement account when nothing is configured). Every investor
  deposit / withdrawal recorded anywhere in the app (Investor Data tab or an
  approved request) automatically writes its rows here with the investor's
  name in Notes.
* **Broker Account:** settlement account journal (securities purchases /
  sales) — feeds the Fund NAV and Remaining Investable Funds.
* **Management Fee:** the daily accrual (Fund NAV × rate ÷ 100 ÷ 365),
  **Deduct Accrued Fee** (second-confirmation modal, debits the Bank), the
  **Record Manual Fee** option (an extra management fee earned by KGF, typed
  amount — never moves the accrual clock) and the Fee Earnings ledger with
  one-click reversal. The accrual itself is never subtracted from the NAV
  formula — a deducted fee already left through the Bank balance.

## 6. Access

The app boots with **ZERO data** (clean-start build): no investors, no trades,
no journal rows, every figure at 0. There are no demo logins — the admin
creates the first investor (it becomes `KGF-001`) from the Investor Data
module, and the investor logs in with the credentials set at creation.

| Portal | ID | Password |
|---|---|---|
| `/` | investor **email** (or KGF UID) | set at creation |
| `/finance` | — | `Original` (also the master password for destructive actions) |

**Master password gate:** the destructive actions — **Mass Delete All
Investor Data** and **Clear All Logs/History** — additionally require the
admin master password (`Original`) in a confirmation modal, so unauthorized
users cannot wipe records.

## 7. Formulas

```
Net Asset (Fund NAV) = Market Value of Equity Investments + Broker Balance
                       + Bank Balance + Cash Dividend Receivables
                       + Other Assets − Payables        (strict spec formula)
NAV / Share          = Fund NAV ÷ Total Shares          (flow-neutral)
Fund ROI (%)         = (NAV/Share − FY Opening NAV) ÷ FY Opening NAV × 100
NEPSE Return (%)     = (Latest Index − Opening Index) ÷ Opening Index × 100
ALPHA (%)            = Fund ROI − NEPSE Return
Investor Value       = Shares × current NAV / Share
P/L (%)              = (Value − Investment Amount) ÷ Investment Amount × 100
Withdrawal payout    = shares × NAV/share − exit load (2% on penalized FIFO
                       lots) − flat NPR 10 transaction fee
Management fee       = (Fund NAV × rate% ÷ 100) ÷ 365 per day (accrual)
```

Note: ROI/Alpha are money-weighted — deposits/withdrawals at fair NAV shift
the pooled percentages (like any spreadsheet), while NAV/share and each
investor's Rs profit stay mathematically fair. Details:
`IMPLEMENTATION_GUIDE.md §3, §6`.
