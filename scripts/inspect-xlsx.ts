import * as XLSX from 'xlsx'
const wb = XLSX.readFile('/home/z/my-project/upload/KGF FY 83_84 SPREADSHEET OPERATIONS (2).xlsx', { cellDates: true })
console.log('SHEETS:', wb.SheetNames)
for (const name of wb.SheetNames) {
  const ws = wb.Sheets[name]
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' })
  console.log(`\n=== ${name} (${rows.length} rows) ===`)
  console.log('HEADERS:', Object.keys(rows[0] || {}).join(' | '))
  for (const r of rows.slice(0, 6)) console.log(JSON.stringify(r))
}
