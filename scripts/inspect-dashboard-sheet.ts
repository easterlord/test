import * as XLSX from 'xlsx'
const wb = XLSX.readFile('/home/z/my-project/upload/KGF FY 83_84 SPREADSHEET OPERATIONS (2).xlsx', { cellDates: true })
const ws = wb.Sheets['KGF DASHBOARD']
const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' })
grid.forEach((row, i) => {
  const cells = (row as unknown[])
    .map((c, j) => (c === '' ? null : `${XLSX.utils.encode_col(j)}:${String(c).slice(0, 42)}`))
    .filter(Boolean)
  if (cells.length) console.log(String(i).padStart(2, '0'), cells.join(' | '))
})
