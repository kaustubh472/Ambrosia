import * as XLSX from 'xlsx'
import type { PlotStatus } from '../types'

export type ImportRow = { sector: number; plotNumber: number; area: number | null; status: PlotStatus | null; errors: string[] }
const supportedStatuses = new Set<PlotStatus>(['available', 'pending_approval', 'token_taken', 'sold', 'unverified', 'unavailable'])

export async function previewInventory(file: File): Promise<ImportRow[]> {
  const workbook = XLSX.read(await file.arrayBuffer(), { cellFormula: true })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  const rows: ImportRow[] = []
  let sector = 0
  const seen = new Set<string>()
  for (let r = 1; r <= Number(sheet['!ref']?.match(/\d+$/)?.[0] ?? 1); r++) {
    const first = sheet[`A${r}`]
    if (typeof first?.v === 'string') {
      const match = first.v.match(/SECTOR\s*(\d+)/i)
      if (match) sector = Number(match[1])
    }
    const num = Number(first?.v)
    const sourceStatus = String(sheet[`B${r}`]?.v ?? '').trim().toLowerCase().replace(/\s+/g, '_')
    if (!Number.isFinite(num) || first?.v === '' || sourceStatus === 'status') continue
    const status = supportedStatuses.has(sourceStatus as PlotStatus) ? sourceStatus as PlotStatus : null
    const areaCell = sheet[`C${r}`]
    const area = typeof areaCell?.v === 'number' ? areaCell.v : null
    const errors: string[] = []
    if (sector < 1 || sector > 5) errors.push('Sector must be between 1 and 5')
    if (!Number.isSafeInteger(num) || num <= 0) errors.push('Plot number must be a positive integer')
    if (!status) errors.push('Missing or unsupported status')
    if (areaCell?.f) errors.push(`Area contains formula: ${areaCell.f}`)
    if (!area || !Number.isFinite(area) || area <= 0) errors.push('Area must be verified and positive')
    const key = `${sector}:${num}`
    if (seen.has(key)) errors.push('Duplicate sector and plot number')
    seen.add(key)
    if (sector === 5 && num === 906 && areaCell?.f) errors.push('Sector 5 Plot 906 needs an individual verified area')
    rows.push({ sector, plotNumber: num, area, status, errors })
  }
  return rows
}
