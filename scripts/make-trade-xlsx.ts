import * as XLSX from 'xlsx'
const rows = [
  { Date: '2026-09-01', 'KGF UID': 'KGF-003', 'Portfolio Manager': 'Swaraj', 'Stock Ticker': 'NABIL', Sector: 'COMMERCIAL BANKING', Action: 'Buy', 'Share Quantity': 40, 'Stock Price per Share': 480, 'Take profit': 540, 'Stop Loss': 455, 'Risk:Reward': '1:2.67', Status: 'OPEN', Thesis: 'Imported from test workbook' },
  { Date: '2026-09-05', 'KGF UID': '', 'Portfolio Manager': 'Milan', 'Stock Ticker': 'GBIME', Sector: 'COMMERCIAL BANKING', Action: 'Sell', 'Share Quantity': 25, 'Stock Price per Share': 415, 'Exit Price': 415, Status: 'CLOSED', Thesis: 'Profit booking' },
]
const ws = XLSX.utils.json_to_sheet(rows)
const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
XLSX.writeFile(wb, '/tmp/trade-import-test.xlsx')
console.log('written')
