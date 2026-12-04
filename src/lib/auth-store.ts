// ============================================================================
// KGF FY 83/84 — Session stores (mock auth)
//
// 1) Admin session  → sessionStorage (per-tab). Navigating to /finance in a
//    new tab always requires the admin password again — strict & hidden.
//    Password is hardcoded to "Original" (per spec) via ADMIN_PASSWORD below.
//
// 2) Investor session → localStorage (survives refresh on the same device).
//
// BACKEND INSERTION POINT: replace both with Supabase Auth / Firebase Auth
// sessions (httpOnly cookie / onAuthStateChanged). See IMPLEMENTATION_GUIDE.md §2.
// ============================================================================

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'

/** Spec: the master admin password is exactly "Original". */
export const ADMIN_PASSWORD = 'Original'

interface AdminAuthState {
  adminAuthed: boolean
  adminAuthedAt: string | null
  loginAdmin: (password: string) => boolean
  logoutAdmin: () => void
}

export const useAdminAuth = create<AdminAuthState>()(
  persist(
    (set) => ({
      adminAuthed: false,
      adminAuthedAt: null,
      loginAdmin: (password) => {
        const ok = password === ADMIN_PASSWORD
        if (ok) set({ adminAuthed: true, adminAuthedAt: new Date().toISOString() })
        return ok
      },
      logoutAdmin: () => set({ adminAuthed: false, adminAuthedAt: null }),
    }),
    {
      name: 'kgf-admin-session',
      storage: createJSONStorage(() => sessionStorage),
    }
  )
)

interface InvestorSessionState {
  investorId: string | null
  kgfUid: string | null
  loginAt: string | null
  startInvestorSession: (investorId: string, kgfUid: string) => void
  endInvestorSession: () => void
}

export const useInvestorSession = create<InvestorSessionState>()(
  persist(
    (set) => ({
      investorId: null,
      kgfUid: null,
      loginAt: null,
      startInvestorSession: (investorId, kgfUid) =>
        set({ investorId, kgfUid, loginAt: new Date().toISOString() }),
      endInvestorSession: () => set({ investorId: null, kgfUid: null, loginAt: null }),
    }),
    {
      // CLEAN-START: key bumped so stale sessions that reference the removed
      // demo investors cannot survive the zero-data rollout.
      name: 'kgf-investor-session-v2',
      storage: createJSONStorage(() => localStorage),
    }
  )
)
