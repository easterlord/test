// ============================================================================
// KGF FY 83/84 — Onboarding flow constants (★ SPEC UPDATE)
// Single source of truth for the exact copy of the multi-step "KGF Investor
// Onboarding Form" (subtitle, Investor Agreement, designated bank details,
// post-submission confirmation) plus the PDF-viewing helper used by the
// sign-up "Learn More" button, the admin prospectus preview and the proof
// viewer. The wording below is FUND POLICY — do not paraphrase it.
// ============================================================================

/** Designated fund bank account (Investor Agreement §2 — verbatim). */
export const ONBOARDING_BANK_DETAILS = {
  accountHolder: 'Sarthak Bikram Thapa',
  bank: 'Everest Bank Limited',
  accountNumber: '01200501209520',
} as const

/** Exact subtitle of the onboarding form. */
export const ONBOARDING_SUBTITLE =
  'This form is used to submit new investments in the fund. Please complete the relevant sections accurately. Most submissions take approximately 2 minutes to complete. Once the submission is approved you will officially be onboarded as a KGF investor.'

/** Exact post-submission confirmation message (Step 4). */
export const ONBOARDING_CONFIRMATION =
  'Thank you for being part of King’s Growth Fund. Your information has been successfully recorded. Our team will review your submission and follow up with a confirmation shortly. If you have any questions or require further assistance in the meantime, please don’t hesitate to get in touch.'

/** The "About KGF" copy shown prominently on the sign-up screen. */
export const ABOUT_KGF_TEXT =
  "The King's Growth Fund (KGF) is Nepal's first Student-Managed Investment Fund (SMIF). In addition to managing investors' capital, KGF provides market insights, investment research, and educational resources while offering students practical experience in professional fund management."

/** One paragraph or bullet list inside an agreement section. */
export type AgreementBlock = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] }

export interface AgreementSection {
  heading: string
  blocks: AgreementBlock[]
}

/** The FULL Investor Agreement, section by section (verbatim, §1–§10). */
export const AGREEMENT_INTRO: string[] = [
  'Please read this Investor Agreement carefully. By submitting this registration form, you confirm that you have read, understood, and agreed to the following terms and conditions.',
  'This Agreement is entered into between King\'s Finance and Investment Hub (FIH), operating King\'s Growth Fund (KGF) (the "Fund"), and the individual completing this form (the "Investor").',
]

export const AGREEMENT_SECTIONS: AgreementSection[] = [
  {
    heading: '1. Purpose',
    blocks: [
      {
        kind: 'p',
        text: "This Agreement outlines the terms governing the Investor's participation in King's Growth Fund and the management of their investment by the KGF Management Team.",
      },
    ],
  },
  {
    heading: '2. Fund Management',
    blocks: [
      { kind: 'p', text: 'Investor funds shall be deposited into the designated account below:' },
      {
        kind: 'ul',
        items: [
          `Account Holder: ${ONBOARDING_BANK_DETAILS.accountHolder}`,
          `Bank: ${ONBOARDING_BANK_DETAILS.bank}`,
          `Account Number: ${ONBOARDING_BANK_DETAILS.accountNumber}`,
        ],
      },
      {
        kind: 'p',
        text: 'All funds will be used solely for the operation and investment activities of KGF. Investment transactions will be executed through the authorized Broker and Demat Account of the Faculty Supervisor on behalf of the Fund.',
      },
    ],
  },
  {
    heading: '3. Investment Decisions',
    blocks: [
      {
        kind: 'p',
        text: "The Investor authorizes the KGF Management Team to make all investment decisions based on research, market conditions, and the Fund's investment strategy.",
      },
      { kind: 'p', text: 'The Fund will provide periodic updates on portfolio performance and Net Asset Value (NAV).' },
    ],
  },
  {
    heading: '4. NAV and Fees',
    blocks: [
      { kind: 'p', text: 'KGF operates on a Net Asset Value (NAV) system.' },
      {
        kind: 'ul',
        items: [
          'Investments, additional investments, and withdrawal requests are processed during the first week of each Nepali calendar month.',
          'The Fund charges a 2% annual management fee, which is accrued monthly and reflected in the NAV and a 15% per annum performance fee on profits, calculated using the NAV equalization method and high-water mark.',
        ],
      },
    ],
  },
  {
    heading: '5. Investor Requests and Cut-off Time',
    blocks: [
      {
        kind: 'p',
        text: 'All investments, additional investments, and withdrawals shall be processed at the applicable Net Asset Value (NAV) determined based on the prescribed cut-off time.',
      },
      { kind: 'p', text: 'The cut-off time for all investment and withdrawal requests shall be 3:00 PM.' },
      {
        kind: 'ul',
        items: [
          'Requests received on or before 3:00 PM on a market day shall be processed at the NAV determined after the close of that market day.',
          'Requests received after 3:00 PM on a market day shall be treated as requests for the next market day and shall be processed at the NAV determined after the close of the next market day.',
        ],
      },
      {
        kind: 'p',
        text: 'The applicable NAV shall therefore be determined based on the market-day closing valuation corresponding to the cut-off time at which the request is received.',
      },
    ],
  },
  {
    heading: '6. Lock-in Period',
    blocks: [
      {
        kind: 'p',
        text: 'Each investment is subject to a six-month lock-in period commencing from the date of investment. Following the completion of the lock-in period, investors may submit a redemption request at the beginning of each Nepali calendar month.',
      },
      {
        kind: 'p',
        text: 'Redemption requests submitted before the completion of the six-month lock-in period will incur a 2% early redemption fee.',
      },
    ],
  },
  {
    heading: '7. Risk Disclosure',
    blocks: [
      {
        kind: 'p',
        text: 'The Investor understands that investments in the capital market involve risk. Returns are not guaranteed, and the value of investments may increase or decrease based on market conditions.',
      },
      {
        kind: 'p',
        text: "The KGF Management Team, King's Finance and Investment Hub, and King's College shall not be liable for investment losses resulting from market fluctuations or investment decisions made in good faith.",
      },
    ],
  },
  {
    heading: '8. Confidentiality',
    blocks: [
      {
        kind: 'p',
        text: "The Fund will keep the Investor's personal information confidential and use it only for purposes related to the administration and operation of KGF, unless disclosure is required by law.",
      },
    ],
  },
  {
    heading: '9. Dispute Resolution',
    blocks: [
      {
        kind: 'p',
        text: 'Any dispute arising from this Agreement shall first be resolved through mutual discussion. If unresolved, both parties agree to settle the matter through arbitration in accordance with the laws of Nepal.',
      },
    ],
  },
  {
    heading: '10. Investor Declaration',
    blocks: [
      { kind: 'p', text: 'By submitting this form, I confirm that:' },
      {
        kind: 'ul',
        items: [
          'I have read and understood this Investor Agreement.',
          'I voluntarily invest the amount stated in this registration form.',
          'I understand the risks associated with investing.',
          "I agree to the Fund's NAV policy, fee structure, and lock-in period.",
          'I authorize the KGF Management Team to manage my investment in accordance with this Agreement.',
        ],
      },
    ],
  },
]

/**
 * Decode a base64 data-URL into a short-lived `blob:` object-URL (inline PDF
 * previews, image viewers). Caller owns revoking the URL. Returns null on
 * corrupt payloads.
 */
export function dataUrlToBlobUrl(dataUrl: string): string | null {
  try {
    const comma = dataUrl.indexOf(',')
    const meta = dataUrl.slice(0, comma)
    const b64 = dataUrl.slice(comma + 1)
    const mime = /^data:([^;]+)/.exec(meta)?.[1] ?? 'application/octet-stream'
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return URL.createObjectURL(new Blob([bytes], { type: mime }))
  } catch {
    return null
  }
}

/**
 * Open a base64 data-URL (PDF) in a new tab. Browsers block TOP-LEVEL
 * navigation to `data:` URLs, so the payload is decoded into a Blob and the
 * short-lived `blob:` object-URL is opened instead — that renders in the
 * browser's PDF viewer. When pop-ups are blocked the PDF is offered as a
 * download instead. Nothing is invented here: the bytes are exactly the
 * uploaded file's bytes.
 */
export function openDataUrlPdf(dataUrl: string, downloadName = 'KGF-Prospectus.pdf'): void {
  try {
    const url = dataUrlToBlobUrl(dataUrl)
    if (!url) return
    const win = window.open(url, '_blank', 'noopener,noreferrer')
    if (!win) {
      const a = document.createElement('a')
      a.href = url
      a.download = downloadName
      document.body.appendChild(a)
      a.click()
      a.remove()
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch {
    // Corrupt payload — nothing sensible to open; the caller shows its own state.
  }
}

/** True when an attachment data-URL renders inline as an image. */
export function isImageProof(dataUrl: string): boolean {
  return dataUrl.startsWith('data:image/')
}
