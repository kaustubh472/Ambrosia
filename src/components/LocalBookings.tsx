import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { labels } from '../lib/localStore'
import type { Booking, LocalDecision } from '../lib/localStore'
import { quotedTotal } from '../lib/localStore'
import { indiaDate, inr } from '../lib/sharedBooking'
import type { PlotStatus } from '../types'
import { Sheet } from './Sheet'

export type LocalPlotShape = { id: string; sector?: number; number: number; status: PlotStatus; area: number | null; rate?: number | null; facing?: string | null }

// Browser bookings reuse the office form fields and rules without the office database:
// verification gates booking, and the request lifecycle matches Requests in the office.
export function LocalPlotForm({ plot, mode, isAdmin, creating, onClose, onVerify, onBook }: {
  plot: LocalPlotShape; mode: 'verify' | 'book'; isAdmin: boolean; creating?: boolean; onClose: () => void
  onVerify: (status: 'available' | 'unavailable', patch: { area?: number; rate?: number; facing?: string | null }) => Promise<unknown> | void
  onBook: (booking: Booking, extras?: { rate: number }) => Promise<unknown> | void
}) {
  const [error, setError] = useState('')
  const [quote] = useState(() => quotedTotal(plot))
  const [area, setArea] = useState(plot.area?.toString() ?? '')
  const [rate, setRate] = useState(plot.rate?.toString() ?? '')
  const [availability, setAvailability] = useState(plot.status === 'unavailable' ? 'unavailable' : 'available')
  const [optionalRate, setOptionalRate] = useState('')
  const [busy, setBusy] = useState(false)
  const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const form = new FormData(event.currentTarget)
    try {
      if (mode === 'verify') {
        if (availability === 'unavailable') { await onVerify('unavailable', {}); return }
        const areaValue = Number(area), rateValue = Number(rate)
        if (!(areaValue > 0) || !(rateValue > 0)) { setError('Enter the verified area and rate as positive numbers.'); return }
        await onVerify('available', { area: areaValue, rate: rateValue, facing: field(form, 'facing') || null })
        return
      }
      const current = quotedTotal(plot)
      if (quote != null && (current == null || current !== quote)) { setError('Availability or price changed on this device. Reopen the plot to see the latest details.'); return }
      const rateValue = Number(optionalRate)
      const effective = quote ?? (rateValue > 0 && plot.area != null ? plot.area * rateValue : null)
      const customer = field(form, 'customer'), phone = field(form, 'phone'), paymentRef = field(form, 'paymentRef')
      const token = Number(field(form, 'token')), paidOn = field(form, 'paidOn'), due = field(form, 'due')
      const digits = phone.replace(/\D/g, '').length
      if (digits < 7 || digits > 15) { setError('Enter a phone number with 7 to 15 digits.'); return }
      if (!(token > 0) || (effective != null && token > effective)) { setError(effective != null ? `Enter a token amount up to ${inr(effective)}.` : 'Enter a token amount above zero.'); return }
      if (due < paidOn) { setError('The follow-up date must be on or after the payment date.'); return }
      await onBook({ id: crypto.randomUUID(), plotId: plot.id, customer, phone, token, due, created: indiaDate(), status: 'pending_approval', paidOn, paymentRef, quotedTotal: effective ?? undefined, salesperson: isAdmin ? 'Map editor' : 'Viewer' }, quote == null && rateValue > 0 ? { rate: rateValue } : undefined)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save. Check the details and try again.')
    } finally {
      setBusy(false)
    }
  }
  return <Sheet title={`${mode === 'book' ? 'Book this plot' : 'Verify availability'} · Plot ${plot.number}`} onClose={onClose}
    footer={<button className="primary full" form="local-plot-form" type="submit" disabled={busy}>{busy ? 'Saving…' : mode === 'book' ? 'Submit request' : 'Save availability'}</button>}>
    <form id="local-plot-form" className="office-form" onSubmit={submit}>
      {mode === 'verify' ? <>
        <p className="form-intro">{creating ? 'No inventory record exists for this outline yet. Verifying creates one on this device — set its availability, area and rate to make it bookable.' : 'Confirm availability, area and rate against the office records, exactly as an administrator does there. Saved on this device only.'}</p>
        <label className="field">Availability<select value={availability} onChange={e => setAvailability(e.target.value)}><option value="available">Verified available</option><option value="unavailable">Unavailable</option></select></label>
        {availability === 'available' && <>
          <label className="field">Verified area in sq ft<input required type="number" min="0.01" max="99999999.99" step="0.01" value={area} onChange={e => setArea(e.target.value)} /></label>
          <label className="field">Rate per sq ft in INR<input required type="number" min="0.01" max="99999999.99" step="0.01" value={rate} onChange={e => setRate(e.target.value)} /></label>
          <label className="field">Facing<select name="facing" defaultValue={plot.facing ?? ''}><option value="">Not verified</option><option value="north">North</option><option value="south">South</option><option value="east">East</option><option value="west">West</option></select></label>
        </>}
      </> : <>
        {quote != null && <p className="form-intro">Quoted total <strong>{inr(quote)}</strong></p>}
        <p className="form-intro">{creating ? 'Booking creates an inventory record for this outline on this device and holds it for approval.' : 'The request holds the plot on this device until a Map editor approves, rejects or releases it.'}</p>
        <label className="field">Customer name<input name="customer" required maxLength={160} autoComplete="off" /></label>
        <label className="field">Phone number<input name="phone" type="tel" required maxLength={40} autoComplete="off" /></label>
        {quote == null && <label className="field">Rate per sq ft in INR · optional<input name="rate" type="number" min="0.01" step="0.01" value={optionalRate} onChange={e => setOptionalRate(e.target.value)} placeholder="Not set" /></label>}
        {quote == null && Number(optionalRate) > 0 && plot.area != null && <p className="form-intro">Quoted total <strong>{inr(plot.area * Number(optionalRate))}</strong></p>}
        <label className="field">Token amount in INR<input name="token" type="number" min="0.01" max={quote ?? undefined} step="0.01" required /></label>
        <label className="field">Payment date<input name="paidOn" type="date" max={indiaDate()} defaultValue={indiaDate()} required /></label>
        <label className="field">Payment reference<input name="paymentRef" required maxLength={160} /></label>
        <label className="field">Follow-up date<input name="due" type="date" required /></label>
        <p className="form-intro">Receipt images need the office workspace and are not stored in map preview. A rate can be added later with Verify availability.</p>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </Sheet>
}

const actionLabels: Record<LocalDecision, string> = { approve: 'Approve token', reject: 'Reject request', release: 'Release plot', sell: 'Confirm sale', reverse: 'Reverse sale', withdraw: 'Withdraw request' }

export function LocalRequests({ bookings, sector, highlight, isAdmin, heading, sub, plotStatus, onDecide, onEdit }: {
  bookings: Booking[]; sector: number; highlight?: string | null; isAdmin: boolean; heading?: string; sub?: string
  plotStatus: (plotId: string) => PlotStatus | undefined
  onDecide: (bookingId: string, action: LocalDecision, reason?: string, refund?: string) => Promise<unknown> | void
  onEdit: (bookingId: string, patch: Pick<Booking, 'customer' | 'phone' | 'token' | 'paidOn' | 'paymentRef' | 'due'>) => Promise<unknown> | void
}) {
  const [query, setQuery] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [decision, setDecision] = useState<{ booking: Booking; action: LocalDecision } | null>(null)
  const [editRecord, setEditRecord] = useState<Booking | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (highlight) document.getElementById('booking-' + highlight)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, [highlight])
  const overdue = (record: Booking) => (record.status === 'pending_approval' || record.status === 'token_taken') && record.due < indiaDate()
  const statusText = (status: Booking['status']) => status === 'rejected' ? 'Rejected' : status === 'released' ? 'Released' : labels[status]
  const sectorRequests = bookings.filter(r => r.plotId.split('-')[0] === String(sector))
  const filtered = sectorRequests.filter(r => `${r.customer} ${r.phone} ${r.plotId}`.toLowerCase().includes(query.trim().toLowerCase()) && (!overdueOnly || overdue(r)))
  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!decision || busy) return
    const fields = new FormData(event.currentTarget)
    const note = String(fields.get('reason') ?? '').trim()
    const refund = String(fields.get('refund') ?? '')
    setBusy(true); setError('')
    try { await onDecide(decision.booking.id, decision.action, note, refund); setDecision(null) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not save. Try again.') }
    finally { setBusy(false) }
  }
  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editRecord || busy) return
    const fields = new FormData(event.currentTarget)
    const customer = String(fields.get('customer')).trim(), phone = String(fields.get('phone')).trim()
    const token = Number(fields.get('token')), paidOn = String(fields.get('paidOn'))
    const paymentRef = String(fields.get('paymentRef')).trim(), due = String(fields.get('due'))
    const digits = phone.replace(/\D/g, '').length
    if (!customer || digits < 7 || digits > 15 || !(token > 0) || (editRecord.quotedTotal != null && token > editRecord.quotedTotal) || due < paidOn) {
      setError('Check the details: a name, a 7 to 15 digit phone, a token within the quoted total, and a follow-up on or after the payment date.')
      return
    }
    setBusy(true); setError('')
    try { await onEdit(editRecord.id, { customer, phone, token, paidOn, paymentRef, due }); setEditRecord(null) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not save. Try again.') }
    finally { setBusy(false) }
  }
  return <section className="requests">
    <div className="information"><strong>{heading ?? 'Browser bookings — this device only'}</strong><p>{sub ?? 'Requests and decisions are saved in this browser and travel with the browser backup. They never reach the office database; sign in to the office workspace for shared records.'}</p></div>
    <div className="office-form"><label className="field">Search customer, phone or plot<input value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label><input type="checkbox" checked={overdueOnly} onChange={e => setOverdueOnly(e.target.checked)} /> Overdue follow-ups</label></div>
    {!filtered.length && <div className="empty"><h3>No matching requests</h3><p>{sectorRequests.length ? 'Adjust the search or the overdue filter.' : `No bookings on this device for sector ${sector} yet. Open a verified plot and choose Book token.`}</p></div>}
    {filtered.map(record => {
      const options: LocalDecision[] = record.status === 'pending_approval' ? isAdmin ? ['approve', 'reject'] : [] : record.status === 'token_taken' ? isAdmin ? ['sell', 'release'] : [] : record.status === 'sold' && isAdmin && plotStatus(record.plotId) === 'sold' ? ['reverse'] : []
      if (record.status === 'pending_approval') options.push('withdraw')
      return <article id={'booking-' + record.id} className={`request-card${highlight === record.id ? ' is-highlighted' : ''}`} key={record.id}>
        <div className="request-title"><div><h3>{record.customer}</h3><p>Sector {record.plotId.split('-')[0]} · Plot {record.plotId.split('-')[1]} · {record.phone}</p></div><span className={`badge ${record.status}`}>{statusText(record.status)}</span></div>
        <dl><div><dt>Token</dt><dd>{inr(record.token)}</dd></div><div><dt>Quoted total</dt><dd>{record.quotedTotal != null ? inr(record.quotedTotal) : 'Not verified'}</dd></div><div><dt>Follow-up</dt><dd className={overdue(record) ? 'overdue' : ''}>{record.due}</dd></div><div><dt>Payment</dt><dd>{record.paidOn ?? '—'} · {record.paymentRef ?? '—'}</dd></div></dl>
        {record.salesperson && <p className="muted">Requested by {record.salesperson} · {record.created}</p>}
        {record.note && <p className="muted">{record.note}</p>}
        {isAdmin && <div className="actions"><button className="secondary" onClick={() => { setError(''); setEditRecord(record) }}>Edit</button></div>}
        {options.length > 0 && <div className="actions">{options.map(action => <button key={action} className="secondary" onClick={() => { setError(''); setDecision({ booking: record, action }) }}>{actionLabels[action]}</button>)}</div>}
      </article>
    })}
    {decision && <Sheet title={actionLabels[decision.action]} onClose={() => setDecision(null)}
      footer={<button className="primary full" form="local-decision" type="submit">{actionLabels[decision.action]}</button>}>
      <form id="local-decision" onSubmit={decide} className="office-form">
        {decision.action === 'approve' || decision.action === 'withdraw' ? <p>{decision.action === 'approve' ? 'Confirm the token payment was received. The plot stays held as Token taken.' : 'Withdraw this request? The plot becomes available for booking again.'}</p> : <><label className="field">{decision.action === 'sell' ? 'Sale agreement reference' : decision.action === 'reverse' ? 'Cancellation reason' : decision.action === 'release' ? 'Release reason' : 'Reason'}<textarea name="reason" required maxLength={500} /></label>{decision.action === 'release' && <label className="field">Refund outcome<select name="refund" defaultValue="Refunded"><option value="Refunded">Token refunded</option><option value="Pending">Refund pending</option><option value="Not refunded">Not refunded</option></select></label>}</>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </Sheet>}
    {editRecord && <Sheet title={`Edit booking · Plot ${editRecord.plotId.split('-')[1]}`} onClose={() => setEditRecord(null)}
      footer={<button className="primary full" form="local-edit" type="submit">Save corrections</button>}>
      <form id="local-edit" onSubmit={saveEdit} className="office-form">
        <p className="form-intro">Corrections keep the previous values in the request note on this device.</p>
        <label className="field">Customer name<input name="customer" required maxLength={160} defaultValue={editRecord.customer} /></label>
        <label className="field">Phone number<input name="phone" type="tel" required maxLength={40} defaultValue={editRecord.phone} /></label>
        <label className="field">Token amount in INR<input name="token" type="number" min="0.01" max={editRecord.quotedTotal ?? undefined} step="0.01" required defaultValue={editRecord.token} /></label>
        <label className="field">Payment date<input name="paidOn" type="date" required max={indiaDate()} defaultValue={editRecord.paidOn} /></label>
        <label className="field">Payment reference<input name="paymentRef" required maxLength={160} defaultValue={editRecord.paymentRef} /></label>
        <label className="field">Follow-up date<input name="due" type="date" required defaultValue={editRecord.due} /></label>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </Sheet>}
  </section>
}