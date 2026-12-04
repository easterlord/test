// STEP 1 verification: dedupeInvestors must collapse twin "KGF-082" records.
import { dedupeInvestors } from '../src/lib/types'
import type { Investor } from '../src/lib/types'

function mk(id: string, kgfUid: string, name: string): Investor {
  return {
    id, kgfUid, name, entryDate: '2026-01-01',
    investmentAmount: 100000, entryNav: 10, shares: 10000,
    passwordHash: 'x', mustChangePassword: true, createdAt: new Date().toISOString(),
  }
}

// Simulates the user's corrupted data: two records sharing kgfUid KGF-082,
// one of which (worst case) also reuses the uid string as its id.
const dirty = [
  mk('inv_a', 'KGF-081', 'Aram'),
  mk('KGF-082', 'KGF-082', 'Twin A'),   // id collided with the uid string
  mk('inv_c', 'KGF-082', 'Twin B'),     // same kgfUid → the reported crash
  mk('inv_d', 'KGF-083', 'Bikash'),
]

const clean = dedupeInvestors(dirty)
console.log('input :', dirty.length, 'records')
console.log('output:', clean.length, 'records →', clean.map((i) => `${i.id}/${i.kgfUid}`).join(', '))

// Assertions
if (clean.length !== 3) throw new Error('FAIL: expected 3 unique records')
if (clean.some((i) => i.kgfUid === 'KGF-082' && i.name === 'Twin B')) throw new Error('FAIL: second KGF-082 twin not dropped')
if (clean[0].name !== 'Aram' || clean[1].name !== 'Twin A' || clean[2].name !== 'Bikash') throw new Error('FAIL: wrong records kept (first occurrence must win)')

// Idempotence + clean-list passthrough
if (dedupeInvestors(clean).length !== 3) throw new Error('FAIL: not idempotent')

// Key-uniqueness guarantee (what React actually checks)
const keys = clean.map((i) => `${i.id}::${i.kgfUid}`)
if (new Set(keys).size !== keys.length) throw new Error('FAIL: composite keys not unique')

console.log('PASS ✔ dedupe collapses twins, keeps first occurrence, keys unique')

// Make this file a module (unique top-level scope) — keeps `tsc --noEmit` clean across scripts.
export {}
