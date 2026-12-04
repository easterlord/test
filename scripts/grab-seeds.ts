import * as XLSX from 'xlsx'
const wb = XLSX.readFile('/home/z/my-project/upload/KGF FY 83_84 SPREADSHEET OPERATIONS (2).xlsx', { cellDates: true })
const inv = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['INVESTOR DATA'], { defval: '' })
const K = Object.keys(inv[0])
// investors rows 6..13
for (const r of inv.slice(6, 14)) console.log(JSON.stringify({ date: r[K[0]], sn: r[K[1]], name: r[K[2]], phone: r[K[3]], email: r[K[4]], aff: r[K[5]], amt: r[K[6]], nav: r[K[7]], sh: r[K[8]], wm: r[K[9]], cpv: r[K[10]], pl: r[K[11]] }))
console.log('---TRADES---')
const tr = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['TRADE LOG'], { defval: '' })
const T = Object.keys(tr[1])
for (const r of tr.slice(4, 12)) console.log(JSON.stringify({ sn: r[T[0]], mgr: r[T[1]], tic: r[T[3]], sec: r[T[4]], act: r[T[5]], dt: r[T[6]], qty: r[T[7]], px: r[T[8]], tp: r[T[9]], sl: r[T[10]], rr: r[T[11]] }))
