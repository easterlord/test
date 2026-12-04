// ============================================================================
// KGF FY 83/84 — Firebase project credentials (Web SDK config)
// ----------------------------------------------------------------------------
// ✅ CONFIGURED — pasted from Firebase Console → Project settings → General →
//   Web app (</> icon) → "SDK setup and configuration" → Config.
//
// This file is PUBLIC by design: a Web SDK config identifies the project, it
// does not authorize anything. Access control lives in the Realtime Database
// RULES (anonymous-auth gate — see IMPLEMENTATION_GUIDE.md §11):
//   { "rules": { "kgf-fund-store-v3":
//     { ".read": "auth != null", ".write": "auth != null" } } }
// ============================================================================

export const firebaseConfig = {
  apiKey: 'AIzaSyBvc-skAK8QkeNExqA-zd0aAG8reG74rqA',
  authDomain: 'kingsgrowthdfund.firebaseapp.com',
  databaseURL: 'https://kingsgrowthdfund-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'kingsgrowthdfund',
  storageBucket: 'kingsgrowthdfund.firebasestorage.app',
  messagingSenderId: '501645071272',
  appId: '1:501645071272:web:639e9270fb9d9885bec39d',
}

/**
 * True only when the required keys are filled in. While false (or outside a
 * browser — SSR, regression tests) the app transparently falls back to
 * per-browser localStorage, exactly like the previous build.
 */
export function isFirebaseConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.appId && firebaseConfig.databaseURL)
}
