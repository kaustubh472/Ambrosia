import { useState } from 'react'
import type { FormEvent } from 'react'
import { getMeasurement } from '../lib/measurements'
import type { Plot } from '../types'
import type { DimensionOverride } from '../lib/dimensions'
import { Sheet } from './Sheet'

export function DimensionEditSheet({ plot, initial, onClose, onSave }: {
  plot: { id: string; number: number; area: number | null }
  initial?: DimensionOverride
  onClose: () => void
  onSave: (aFt: number, bFt: number) => Promise<void> | void
}) {
  const prefill = initial ?? (plot.area != null && plot.area > 0
    ? { a: Number(Math.sqrt(plot.area).toFixed(2)), b: Number(Math.sqrt(plot.area).toFixed(2)), kind: 'estimated' as const }
    : { a: 30, b: 40, kind: 'placeholder' as const })
  const [aFt, setAFt] = useState(prefill.a.toString())
  const [bFt, setBFt] = useState(prefill.b.toString())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const a = Number(aFt), b = Number(bFt)
    if (!(a > 0) || !(b > 0)) { setError('Enter both dimensions as positive numbers.'); return }
    setError(''); setBusy(true)
    try { await onSave(a, b) } catch (error) { setError(error instanceof Error ? error.message : 'Could not save. Try again.'); setBusy(false) }
  }
  return <Sheet title={`Set dimensions · Plot ${plot.number}`} onClose={onClose}
    footer={<button className="primary full" form="dim-edit" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save dimensions'}</button>}>
    <form id="dim-edit" className="office-form" onSubmit={submit}>
      <p className="form-intro">Frontage × depth in feet (shown in metres too). Saved instantly and visible on every device in this workspace.</p>
      <label className="field">Frontage · ft<input required type="number" min="0.01" step="0.01" value={aFt} onChange={e => setAFt(e.target.value)} /></label>
      <label className="field">Depth · ft<input required type="number" min="0.01" step="0.01" value={bFt} onChange={e => setBFt(e.target.value)} /></label>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </Sheet>
}
export function DimensionBulkSheet({ plots, overrides, onClose, onApply }: {
  plots: Plot[]
  overrides: Record<string, DimensionOverride>
  onClose: () => void
  onApply: (entries: Record<string, DimensionOverride>) => Promise<void> | void
}) {
  const [mode, setMode] = useState<'missing' | 'paste'>('missing')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const known = new Map(plots.map(p => [p.id, p]))
  function missingEntries(): Record<string, DimensionOverride> {
    const out: Record<string, DimensionOverride> = {}
    for (const p of plots) {
      if (overrides[p.id] || getMeasurement(p.sector, p.number)) continue
      const hasArea = p.area != null && p.area > 0
      const side = hasArea ? Number(Math.sqrt(p.area!).toFixed(2)) : 30
      out[p.id] = { a: side, b: hasArea ? side : 40, kind: hasArea ? 'estimated' : 'placeholder', updated: new Date().toISOString().slice(0, 10) }
    }
    return out
  }
  function parseRows(): Record<string, DimensionOverride> | string {
    const out: Record<string, DimensionOverride> = {}
    for (const line of text.split('\n')) {
      const cells = line.split(/[,;\t]/).map(cell => cell.trim()).filter(Boolean)
      if (!cells.length) continue
      if (cells.length < 4) return `Row "${line}" needs 4 values: sector, plot, frontage ft, depth ft.`
      const id = `${Number(cells[0])}-${Number(cells[1])}`
      const a = Number(cells[2]), b = Number(cells[3])
      if (!known.has(id) || !(a > 0) || !(b > 0)) return `Row "${line}" does not match a plot in the inventory.`
      out[id] = { a, b, kind: 'manual', updated: new Date().toISOString().slice(0, 10) }
    }
    return Object.keys(out).length ? out : 'No rows found. Paste rows like: 4, 203, 30, 40'
  }
  const missing = mode === 'missing' ? missingEntries() : null
  const pasteParsed = mode === 'paste' && text.trim() ? parseRows() : null
  const entries = mode === 'missing' ? missing : pasteParsed && typeof pasteParsed !== 'string' ? pasteParsed : null
  const pasteMessage = typeof pasteParsed === 'string' ? pasteParsed : pasteParsed ? `${Object.keys(pasteParsed).length} plots ready to update.` : ''
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!entries || busy) return
    setBusy(true); setError('')
    try { await onApply(entries); onClose() }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not save. Try again.') }
    finally { setBusy(false) }
  }
  return <Sheet title="Bulk set dimensions" onClose={onClose}
    footer={<button className="primary full" form="dim-bulk" type="submit" disabled={busy || !entries || (entries ? Object.keys(entries).length === 0 : true)}>{busy ? 'Applying…' : `Apply ${entries ? Object.keys(entries).length : 0} plots`}</button>}>
    <form id="dim-bulk" className="office-form" onSubmit={apply}>
      <p className="form-intro">Give every plot frontage × depth. Real source scans are never overwritten, and entries are visible on every device in this workspace.</p>
      <div className="field-row">
        <button type="button" className={mode === 'missing' ? 'primary' : 'secondary'} onClick={() => { setMode('missing'); setText('') }}>Fill all missing</button>
        <button type="button" className={mode === 'paste' ? 'primary' : 'secondary'} onClick={() => setMode('paste')}>Paste a list</button>
      </div>
      {mode === 'missing' && <>
        <p className="form-intro">Estimates a square dimension from each plot's area — placeholder 30 × 40 ft where the area is unknown. Plots with real source scans are skipped.</p>
        <p className="form-intro"><strong>{Object.keys(missing ?? {}).length}</strong> plots will get dimensions.</p>
      </>}
      {mode === 'paste' && <>
        <label className="field">Rows · sector, plot, frontage ft, depth ft<textarea rows={6} value={text} onChange={e => setText(e.target.value)} placeholder={'4, 203, 30, 40'} /></label>
        {pasteMessage && <p className={typeof pasteParsed === 'string' ? 'error' : 'form-intro'} role="alert">{pasteMessage}</p>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </Sheet>
}
