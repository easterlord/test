// ============================================================================
// KGF FY 83/84 — Firebase Realtime Database persistence + realtime sync
// ----------------------------------------------------------------------------
// Replaces the per-browser localStorage "database" with ONE shared Firebase
// Realtime Database node so every device — admin and investor portals alike —
// sees the same fund state.
//
//   • Persistence — the Zustand persist middleware reads/writes through the
//     async StateStorage adapter below (getItem / setItem / removeItem → RTDB
//     JSON string at node `kgf-fund-store-v3`).
//   • Realtime  — an onValue listener re-hydrates the store whenever ANOTHER
//     device writes (echoes of this device's own writes are skipped), so all
//     open devices converge within ~1 second.
//   • Security  — browsers sign in ANONYMOUSLY (Firebase Auth, no login UI);
//     the DB rules only allow access when auth != null. Setup steps:
//     IMPLEMENTATION_GUIDE.md §11.
//   • Fallback  — when firebase-config.ts is not filled in, or outside a
//     browser (SSR, regression tests), every call transparently falls back to
//     localStorage — identical behavior to the previous build.
// ============================================================================

import type { StateStorage } from 'zustand/middleware'
import { firebaseConfig, isFirebaseConfigured } from './firebase-config'

/** Persist key of the fund store — also the RTDB node path. */
export const FUND_STATE_KEY = 'kgf-fund-store-v3'

/* ── Lazily-loaded Firebase modules (kept out of test/SSR bundles) ───────── */

type DatabaseModule = typeof import('firebase/database')

interface FirebaseBundle {
  db: import('firebase/database').Database
  fns: DatabaseModule
}

let readyPromise: Promise<boolean> | null = null
let bundle: FirebaseBundle | null = null

/** JSON string of the last payload THIS device wrote (echo guard). */
let lastWrittenJson: string | null = null
let setTimer: ReturnType<typeof setTimeout> | null = null
let pendingSet: string | null = null

/**
 * Initialize the app once: get/create the Firebase app, sign in anonymously
 * and connect to the Realtime Database. Resolves false when Firebase is not
 * configured or initialization failed (caller then falls back to localStorage).
 */
function ensureReady(): Promise<boolean> {
  if (typeof window === 'undefined' || !isFirebaseConfigured()) return Promise.resolve(false)
  if (!readyPromise) {
    readyPromise = (async () => {
      try {
        const { initializeApp, getApps } = await import('firebase/app')
        const { getAuth, signInAnonymously } = await import('firebase/auth')
        const database = await import('firebase/database')
        const app = getApps().length > 0 ? getApps()[0]! : initializeApp(firebaseConfig)
        await signInAnonymously(getAuth(app)) // DB rules require auth != null
        bundle = { db: database.getDatabase(app), fns: database }
        return true
      } catch (err) {
        console.error('[kgf-firebase] unavailable — using localStorage fallback:', err)
        bundle = null
        return false
      }
    })()
  }
  return readyPromise
}

/* ── Persist storage adapter (StateStorage, async) ────────────────────────── */

/**
 * Browser-storage availability guard. Checks `localStorage` directly (not
 * `window`) so the regression-test shim — which defines a bare `localStorage`
 * without a `window` — also takes the fallback path. In real browsers both
 * exist; on the Next.js server neither does and persistence is skipped.
 */
function hasBrowserStorage(): boolean {
  return typeof localStorage !== 'undefined'
}

/**
 * True only when the Firebase async path is usable: the config is filled in
 * AND we are in a real browser runtime (`window` exists). The bun regression
 * tests shim a bare `localStorage` WITHOUT a `window`, and Next.js SSR has
 * neither — both must take the synchronous localStorage path so rehydration
 * stays sync and writes land immediately. With the credentials now pasted in,
 * this gate is what keeps the test environment on the fast path.
 */
function firebaseRuntimeAvailable(): boolean {
  return typeof window !== 'undefined' && isFirebaseConfigured()
}

/**
 * Persist storage adapter.
 *
 * SYNC when the Firebase runtime path is unavailable (tests, SSR, pre-config
 * builds): returns plain values so `persist.rehydrate()` stays synchronous —
 * identical to the previous localStorage-only build.
 *
 * ASYNC in a real browser with Firebase configured: returns promises resolved
 * after the RTDB round-trip; hydration then completes in the microtask queue.
 */
export function createFundStorage(): StateStorage {
  return {
    getItem(name) {
      if (!hasBrowserStorage()) return null
      if (!firebaseRuntimeAvailable()) return localStorage.getItem(name) // sync fast path
      return ensureReady().then((ok) => {
        if (!ok || !bundle) return localStorage.getItem(name)
        return bundle.fns
          .get(bundle.fns.ref(bundle.db, name))
          .then((snap) => (snap.exists() ? (snap.val() as string) : null))
      })
    },

    setItem(name, value) {
      if (!hasBrowserStorage()) return
      if (!firebaseRuntimeAvailable()) {
        localStorage.setItem(name, value) // sync fast path
        return
      }
      void ensureReady().then((ok) => {
        if (!ok || !bundle) {
          localStorage.setItem(name, value)
          return
        }
        // Trailing debounce: rapid actions coalesce into one RTDB write.
        lastWrittenJson = value
        pendingSet = value
        if (setTimer) clearTimeout(setTimer)
        setTimer = setTimeout(() => {
          setTimer = null
          const payload = pendingSet
          pendingSet = null
          if (!bundle || payload === null) return
          void bundle.fns.set(bundle.fns.ref(bundle.db, name), payload)
        }, 150)
      })
    },

    removeItem(name) {
      if (!hasBrowserStorage()) return
      if (setTimer) {
        clearTimeout(setTimer)
        setTimer = null
        pendingSet = null
      }
      if (!firebaseRuntimeAvailable()) {
        localStorage.removeItem(name) // sync fast path
        return
      }
      void ensureReady().then((ok) => {
        if (!ok || !bundle) {
          localStorage.removeItem(name)
          return
        }
        lastWrittenJson = null
        void bundle.fns.remove(bundle.fns.ref(bundle.db, name))
      })
    },
  }
}

/* ── Realtime sync — re-hydrate the store when ANOTHER device writes ─────── */

/**
 * Subscribe to the shared fund node. `onRemote` fires whenever the remote
 * value differs from this device's last write; the store then re-hydrates
 * (read → migrate → merge), keeping every open device in sync.
 */
export function subscribeRemoteFundState(onRemote: () => void): void {
  if (typeof window === 'undefined' || !isFirebaseConfigured()) return
  void (async () => {
    if (!(await ensureReady()) || !bundle) return
    const { onValue, ref } = bundle.fns
    const nodeRef = ref(bundle.db, FUND_STATE_KEY)
    onValue(nodeRef, (snap) => {
      const remote = snap.exists() ? (snap.val() as string) : null
      // Skip null (node removed) and echoes of our own writes.
      if (remote === null || remote === lastWrittenJson) return
      // A truly remote change → remember it (prevents write-back loops during
      // rehydration) and let the store re-read through the persist layer
      // (fresh get + migrate + merge → every open device converges).
      lastWrittenJson = remote
      onRemote()
    })
  })()
}
