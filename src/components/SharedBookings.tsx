import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import imageCompression from 'browser-image-compression'
import { labels } from '../lib/localStore'
import { canBook, indiaDate, inr, sharedConfigured } from '../lib/sharedBooking'
import type { SharedBooking, SharedPlot, SharedRequest } from '../lib/sharedBooking'
import { supabase } from '../lib/supabase'
import { Sheet } from './Sheet'

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The office database could not complete the request.'
}

function downloadCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (value: string | number | null | undefined) => {
    const text = value == null ? '' : String(value)
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const csv = [header, ...rows].map(row => row.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const istDateTime = (value?: string | null) => value
  ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
  : ''

export function OfficeAccount({ office }: { office: SharedBooking }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await supabase.auth.signInWithPassword({ email: String(form.get('email')).trim(), password: String(form.get('password')) })
      if (result.error) setError('Could not sign in. Check your office email, password, and connection.')
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  if (!sharedConfigured) return <div className="information"><strong>Office bookings are disconnected</strong><p>Ask your administrator to connect this workspace to the office database.</p></div>
  return <section className="request-card office-account">
    {office.session ? <>
      <h3>{office.snapshot?.role === 'admin' ? 'Administrator' : office.snapshot?.role === 'sales' ? 'Salesperson' : 'Office account'}</h3>
      <p>{office.session.user.email}</p>
      <div className="actions">
        {office.error && <button className="secondary" onClick={office.refresh}>Retry connection</button>}
        <button className="secondary" onClick={async () => {
          const result = await supabase?.auth.signOut({ scope: 'local' })
          setError(result?.error ? 'Could not sign out. Try again.' : '')
        }}>Sign out</button>
      </div>
    </> : <form className="office-form" onSubmit={signIn}>
      <h3>Sign in to office bookings</h3>
      <label className="field">Office email<input type="email" name="email" autoComplete="username" required/></label>
      <label className="field">Password<input type="password" name="password" autoComplete="current-password" required/></label>
      <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>}
    {(error || office.error) && <p className="error" role="alert">{error || office.error}</p>}
  </section>
}

export function OfficePlotForm({ plot, mode, office, onClose, onSaved }: {
  plot: SharedPlot; mode: 'verify' | 'book'; office: SharedBooking; onClose: () => void; onSaved: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [request] = useState(() => mode === 'book' ? crypto.randomUUID() : '')
  const [quote] = useState(plot.total)
  const [requested, setRequested] = useState(false)
  const [area, setArea] = useState(plot.area?.toString() ?? '')
  const lastVerified = office.snapshot?.notes?.find(row => row.action === 'verify' && row.plot_id.split('-')[0] === plot.id.split('-')[0] && typeof row.after_value === 'object' && row.after_value !== null && (row.after_value as { rate?: unknown }).rate != null)
  const [rate, setRate] = useState(plot.rate?.toString() ?? (lastVerified ? String((lastVerified.after_value as { rate: number }).rate) : ''))
  const [availability, setAvailability] = useState(plot.status === 'unavailable' ? 'unavailable' : 'available')
  const [receipt, setReceipt] = useState<File | null>(null)
  const ready = mode === 'book' ? requested || canBook(plot) && plot.total === quote : office.snapshot?.role === 'admin'
  async function saveReceipt(requestId: string): Promise<string | null> {
    if (!receipt) return null
    if (!supabase || !office.session) throw new Error('Sign in to the office workspace first.')
    if (!/^image\/(jpeg|png|webp)$/.test(receipt.type)) throw new Error('Attach the receipt as a JPG, PNG or WebP image.')
    const compressed = await imageCompression(receipt, { maxSizeMB: 2, maxWidthOrHeight: 2560, useWebWorker: true })
    const extension = receipt.type === 'image/png' ? 'png' : receipt.type === 'image/webp' ? 'webp' : 'jpg'
    const path = `receipts/${office.session.user.id}/${requestId}.${extension}`
    const upload = await supabase.storage.from('receipts').upload(path, compressed, { contentType: receipt.type })
    if (upload.error && upload.error.statusCode !== '409' && !/already exists/i.test(upload.error.message)) {
      throw new Error('Could not save the receipt image. Check the connection and try again.')
    }
    return path
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || busy) return
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim()
    setBusy(true)
    setError('')
    try {
      if (mode === 'verify') {
        await office.command('verify', availability === 'available'
          ? { plot: plot.id, area, rate, availability, facing: field('facing'), roadWidthFt: field('roadWidthFt') || null, corner: field('corner'), parkFacing: field('parkFacing') }
          : { plot: plot.id, availability })
      } else {
        const digits = field('phone').replace(/\D/g, '').length
        if (digits < 7 || digits > 15) throw new Error('Enter a phone number with 7 to 15 digits.')
        if (field('due') < field('paidOn')) throw new Error('The follow-up date must be on or after the payment date.')
        const receiptPath = await saveReceipt(request)
        setRequested(true)
        await office.command('book', { plot: plot.id, request, expectedTotal: quote!, customer: field('customer'), phone: field('phone'), token: field('token'), paidOn: field('paidOn'), paymentRef: field('paymentRef'), due: field('due'), receipt: receiptPath })
      }
      onSaved()
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  return <Sheet title={`${mode === 'book' ? 'Book token' : 'Verify availability'} · Plot ${plot.id.split('-')[1]}`} onClose={() => { if (!busy) onClose() }}
    footer={<button className="primary full" form="office-plot-form" disabled={!ready || busy}>{busy ? 'Saving…' : mode === 'book' ? 'Submit request' : 'Save availability'}</button>}>
    <form id="office-plot-form" className="office-form" onSubmit={submit}>
      {mode === 'verify' ? <>
        <label className="field">Availability<select value={availability} onChange={e => setAvailability(e.target.value)}><option value="available">Verified available</option><option value="unavailable">Unavailable</option></select></label>
        {availability === 'available' && <>
          <label className="field">Verified area in sq ft<input required type="number" min="0.01" max="99999999.99" step="0.01" value={area} onChange={e => setArea(e.target.value)}/></label>
          <label className="field">Rate per sq ft in INR<input required type="number" min="0.01" max="99999999.99" step="0.01" value={rate} onChange={e => setRate(e.target.value)}/></label>
          <label className="field">Facing<select name="facing" defaultValue={plot.facing ?? ''}><option value="">Not verified</option><option value="north">North</option><option value="south">South</option><option value="east">East</option><option value="west">West</option></select></label>
          <label className="field">Adjoining road width in ft<input name="roadWidthFt" type="number" min="0.01" max="9999.99" step="0.01" placeholder="Not verified" defaultValue={plot.road_width_ft ?? ''}/></label>
          <div className="field-row">
            <label className="field">Corner plot<select name="corner" defaultValue={plot.corner == null ? '' : plot.corner ? 'true' : 'false'}><option value="">Not verified</option><option value="true">Yes</option><option value="false">No</option></select></label>
            <label className="field">Park facing<select name="parkFacing" defaultValue={plot.park_facing == null ? '' : plot.park_facing ? 'true' : 'false'}><option value="">Not verified</option><option value="true">Yes</option><option value="false">No</option></select></label>
          </div>
          <p className="form-intro">Confirm the plot’s availability and area against the office records before saving. Facing, road width and flags stay “Not verified” until confirmed.</p>
        </>}
      </> : <>
        {quote != null && <p className="form-intro">Quoted total <strong>{inr(quote)}</strong></p>}
        {!ready && <p className="error" role="alert">Availability or price changed. Reopen the plot to see the latest details.</p>}
        <label className="field">Customer name<input name="customer" required maxLength={160} autoComplete="off"/></label>
        <label className="field">Phone number<input name="phone" type="tel" required maxLength={40} autoComplete="off"/></label>
        <label className="field">Token amount in INR<input name="token" type="number" min="0.01" max={quote ?? undefined} step="0.01" required/></label>
        <label className="field">Payment date<input name="paidOn" type="date" max={indiaDate()} defaultValue={indiaDate()} required/></label>
        <label className="field">Payment reference<input name="paymentRef" required maxLength={160}/></label>
        <label className="field">Follow-up date<input name="due" type="date" required/></label>
        <label className="field">Receipt image (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setReceipt(e.target.files?.[0] ?? null)}/></label>
        {receipt && <p className="form-intro">{receipt.name} is compressed and saved with this request.</p>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </Sheet>
}

type Action = 'approve' | 'reject' | 'release' | 'sell' | 'reverse' | 'withdraw'
const actions: Record<Action, string> = { approve: 'Approve token', reject: 'Reject request', release: 'Release plot', sell: 'Confirm sale', reverse: 'Reverse sale', withdraw: 'Withdraw request' }

function OfficeEditBooking({ record, office, onClose, onSaved }: { record: SharedRequest; office: SharedBooking; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await office.command('edit', { booking: record.id, customer: String(fields.get('customer')), phone: String(fields.get('phone')), token: Number(fields.get('token')), paidOn: String(fields.get('paidOn')), paymentRef: String(fields.get('paymentRef')), due: String(fields.get('due')) })
      onSaved()
    } catch (reason) { setError(message(reason)) } finally { setBusy(false) }
  }
  return <Sheet title={`Edit booking · Plot ${record.plot_id.split('-')[1]}`} onClose={() => { if (!busy) onClose() }} footer={<button className="primary full" form="office-edit-form" disabled={busy}>{busy ? 'Saving…' : 'Save corrections'}</button>}>
    <form id="office-edit-form" onSubmit={submit} className="office-form">
      <p className="form-intro">Corrections are recorded in the audit history together with the previous values.</p>
      <label className="field">Customer name<input name="customer" required maxLength={160} defaultValue={record.customer}/></label>
      <label className="field">Phone number<input name="phone" type="tel" required maxLength={40} defaultValue={record.phone}/></label>
      <label className="field">Token amount in INR<input name="token" type="number" min="0.01" max={record.quoted_total} step="0.01" required defaultValue={record.token}/></label>
      <label className="field">Payment date<input name="paidOn" type="date" required max={indiaDate()} defaultValue={record.paid_on}/></label>
      <label className="field">Payment reference<input name="paymentRef" required maxLength={160} defaultValue={record.payment_ref}/></label>
      <label className="field">Follow-up date<input name="due" type="date" required defaultValue={record.due}/></label>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </Sheet>
}

export function OfficeRequests({ office, sector, highlight }: { office: SharedBooking; sector: number; highlight?: string | null }) {
  const [query, setQuery] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [decision, setDecision] = useState<{ id: string; action: Action } | null>(null)
  const [editRecord, setEditRecord] = useState<SharedRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (highlight) document.getElementById('booking-' + highlight)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, [highlight])
  if (!office.snapshot?.role) return <OfficeAccount office={office}/>
  const { user, requests, role, notes } = office.snapshot
  const sectorRequests = requests.filter(r => r.plot_id.split('-')[0] === String(sector))
  const overdue = (record: SharedRequest) => (record.status === 'pending_approval' || record.status === 'token_taken') && record.due < indiaDate()
  const filtered = sectorRequests.filter(r => `${r.customer} ${r.phone} ${r.plot_id}`.toLowerCase().includes(query.trim().toLowerCase()) && (!overdueOnly || overdue(r)))
  const statusText = (status: SharedRequest['status']) => status === 'rejected' ? 'Rejected' : status === 'released' ? 'Released' : labels[status]
  const { staff, plots } = office.snapshot
  const staffEmail = (id?: string | null) => staff.find(s => s.user_id === id)?.email ?? id ?? ''
  const agreementNote = (id: string) => notes.find(n => n.booking_id === id && n.action === 'sell')?.note ?? ''
  const openHolds = sectorRequests.filter(r => r.status === 'pending_approval' || r.status === 'token_taken')

  async function openReceipt(path: string) {
    if (!supabase) return
    const { data, error: failure } = await supabase.storage.from('receipts').createSignedUrl(path, 300)
    if (failure || !data) setError('Could not open the receipt. Check the connection and try again.')
    else window.open(data.signedUrl, '_blank', 'noopener')
  }
  function downloadTokenReceipts() {
    downloadCsv('amh-token-receipts.csv', ['Plot', 'Customer', 'Phone', 'Token INR', 'Paid on', 'Payment reference', 'Follow-up', 'Overdue', 'Status', 'Quoted total INR', 'Requested at', 'Salesperson'],
      openHolds.map(r => [r.plot_id, r.customer, r.phone, r.token, r.paid_on, r.payment_ref, r.due, overdue(r) ? 'Yes' : 'No', statusText(r.status), r.quoted_total, istDateTime(r.created_at), staffEmail(r.salesperson)]))
  }
  function downloadAgreedSales() {
    downloadCsv('amh-agreed-sale-values.csv', ['Plot', 'Customer', 'Phone', 'Agreed sale value INR', 'Agreement reference', 'Requested at', 'Salesperson'],
      requests.filter(r => r.status === 'sold' && r.plot_id.split('-')[0] === String(sector)).map(r => [r.plot_id, r.customer, r.phone, r.quoted_total, agreementNote(r.id), istDateTime(r.created_at), staffEmail(r.salesperson)]))
  }
  function downloadOverdue() {
    downloadCsv('amh-overdue-follow-ups.csv', ['Plot', 'Customer', 'Phone', 'Follow-up due', 'Status', 'Token INR', 'Salesperson'],
      sectorRequests.filter(overdue).map(r => [r.plot_id, r.customer, r.phone, r.due, statusText(r.status), r.token, staffEmail(r.salesperson)]))
  }
  function downloadInventory() {
    downloadCsv('amh-inventory.csv', ['Plot', 'Area sq ft', 'Rate INR', 'Total INR', 'Status', 'Facing', 'Road width ft', 'Corner', 'Park facing'],
      plots.map(p => [p.id, p.area, p.rate, p.total, labels[p.status],
        p.facing == null ? 'Not verified' : p.facing[0].toUpperCase() + p.facing.slice(1),
        p.road_width_ft ?? 'Not verified',
        p.corner == null ? 'Not verified' : p.corner ? 'Yes' : 'No',
        p.park_facing == null ? 'Not verified' : p.park_facing ? 'Yes' : 'No']))
  }
  function downloadActivity() {
    const counts = new Map<string, { requests: number; token: number; sold: number }>()
    for (const r of sectorRequests) {
      const key = staffEmail(r.salesperson)
      const row = counts.get(key) ?? { requests: 0, token: 0, sold: 0 }
      row.requests += 1
      if (r.status !== 'rejected' && r.status !== 'released') row.token += r.token
      if (r.status === 'sold') row.sold += r.quoted_total
      counts.set(key, row)
    }
    downloadCsv('amh-salesperson-activity.csv', ['Salesperson', 'Requests', 'Token value INR (open)', 'Agreed sale value INR'],
      [...counts.entries()].map(([name, row]) => [name, row.requests, row.token, row.sold]))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!decision || busy) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await office.command('transition', { booking: decision.id, action: decision.action, reason: String(fields.get('reason') ?? ''), refund: String(fields.get('refund') ?? '') || null })
      setDecision(null)
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }

  return <section className="requests">
    {role === 'admin' && <section className="reports">
      <h3>Reports</h3>
      <div className="actions">
        <button className="secondary" onClick={downloadTokenReceipts}>Token receipts</button>
        <button className="secondary" onClick={downloadAgreedSales}>Agreed sale values</button>
        <button className="secondary" onClick={downloadOverdue}>Overdue follow-ups</button>
        <button className="secondary" onClick={downloadInventory}>Inventory</button>
        <button className="secondary" onClick={downloadActivity}>Salesperson activity</button>
      </div>
      <p className="muted">CSV downloads cover the selected sector. Token receipts and agreed sale values are kept as separate files.</p>
    </section>}
    <div className="office-form"><label className="field">Search customer, phone or plot<input value={query} onChange={e => setQuery(e.target.value)}/></label>
      <label><input type="checkbox" checked={overdueOnly} onChange={e => setOverdueOnly(e.target.checked)}/> Overdue follow-ups</label></div>
    {!filtered.length && <div className="empty">No matching requests.</div>}
    {filtered.map(record => {
      const own = record.salesperson === user
      const options: Action[] = record.status === 'pending_approval' ? role === 'admin' ? ['approve', 'reject'] : [] : record.status === 'token_taken' ? role === 'admin' ? ['sell', 'release'] : [] : record.status === 'sold' && role === 'admin' ? ['reverse'] : []
      if (record.status === 'pending_approval' && own) options.push('withdraw')
      const badge = record.status === 'rejected' ? 'Rejected' : record.status === 'released' ? 'Released' : labels[record.status]
      const note = notes.find(item => item.booking_id === record.id)?.note
      return <article id={'booking-' + record.id} className={`request-card${highlight === record.id ? ' is-highlighted' : ''}`} key={record.id}>
        <div className="request-title"><div><h3>{record.customer}</h3><p>Sector {record.plot_id.split('-')[0]} · Plot {record.plot_id.split('-')[1]} · {record.phone}</p></div><span className={`badge ${record.status}`}>{badge}</span></div>
        <dl><div><dt>Token</dt><dd>{inr(record.token)}</dd></div><div><dt>Quoted total</dt><dd>{inr(record.quoted_total)}</dd></div><div><dt>Follow-up</dt><dd className={overdue(record) ? 'overdue' : ''}>{record.due}</dd></div><div><dt>Payment</dt><dd>{record.paid_on} · {record.payment_ref}</dd></div></dl>
        <div className="actions">{role === 'admin' && <button className="secondary" onClick={() => { setError(''); setEditRecord(record) }}>Edit</button>}{record.receipt_path && <button className="secondary" onClick={() => { void openReceipt(record.receipt_path!) }}>View receipt</button>}</div>
        {note && <p className="muted">{note}</p>}
        {options.length > 0 && <div className="actions">{options.map(action => <button key={action} className="secondary" onClick={() => { setError(''); setDecision({ id: record.id, action }) }}>{actions[action]}</button>)}</div>}
      </article>
    })}
    {editRecord && <OfficeEditBooking record={editRecord} office={office} onClose={() => setEditRecord(null)} onSaved={() => setEditRecord(null)}/>}
    {decision && <Sheet title={actions[decision.action]} onClose={() => { if (!busy) setDecision(null) }} footer={<button className="primary full" form="office-decision" disabled={busy}>{busy ? 'Saving…' : actions[decision.action]}</button>}>
      <form id="office-decision" onSubmit={submit} className="office-form">
        {decision.action === 'approve' || decision.action === 'withdraw' ? <p>{decision.action === 'approve' ? 'Confirm the token payment was received.' : 'Withdraw this request? The plot becomes available for booking again.'}</p> : <><label className="field">{decision.action === 'sell' ? 'Sale agreement reference' : decision.action === 'reverse' ? 'Cancellation reason' : decision.action === 'release' ? 'Release reason' : 'Reason'}<textarea name="reason" required maxLength={500}/></label>{decision.action === 'release' && <label className="field">Refund outcome<select name="refund" required defaultValue="Refunded"><option value="Refunded">Token refunded</option><option value="Pending">Refund pending</option><option value="Not refunded">Not refunded</option></select></label>}</>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </Sheet>}
  </section>
}

export function StaffAdmin({ office }: { office: SharedBooking }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [resettingFor, setResettingFor] = useState<string | null>(null)
  const [resetValue, setResetValue] = useState('')
  if (!office.snapshot || office.snapshot.role !== 'admin') return null
  const staff = office.snapshot.staff
  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await action() } catch (reason) { setError(message(reason)) } finally { setBusy(false) }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const formElement = event.currentTarget
    const fields = new FormData(formElement)
    const email = String(fields.get('email') ?? '').trim()
    const password = String(fields.get('password') ?? '')
    const role = String(fields.get('role') ?? 'sales')
    await run(async () => { await office.staffAdmin('create', { email, password, role }); formElement.reset() })
  }
  return <section className="request-card staff-admin">
    <h3>Staff accounts</h3>
    <p className="form-intro">Create office logins, change roles, or disable access. Disabling removes app access without deleting records. Accounts appear after the next refresh.</p>
    <form className="office-form" onSubmit={create}>
      <label className="field">Office email<input name="email" type="email" required autoComplete="off"/></label>
      <label className="field">Password · 8 to 72 characters<input name="password" required minLength={8} maxLength={72} autoComplete="new-password"/></label>
      <label className="field">Role<select name="role" defaultValue="sales"><option value="sales">Salesperson</option><option value="admin">Administrator</option></select></label>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Create account'}</button>
    </form>
    <div className="staff-list">
      {staff.map(person => <div className="staff-row" key={person.user_id}>
        <span><strong>{person.email}</strong><small>{person.active ? 'Active' : 'Disabled'} · {person.role === 'admin' ? 'Administrator' : 'Salesperson'}</small></span>
        <select aria-label={`Role for ${person.email}`} value={person.role} disabled={busy}
          onChange={e => { const value = e.target.value; void run(() => office.staffAdmin('set_role', { user: person.user_id, newRole: value })) }}>
          <option value="admin">Admin</option>
          <option value="sales">Sales</option>
        </select>
        {resettingFor === person.user_id
          ? <span className="staff-reset"><input aria-label={`New password for ${person.email}`} type="text" maxLength={72} placeholder="New password · 8 to 72" value={resetValue} onChange={e => setResetValue(e.target.value)}/><button className="secondary" disabled={busy || resetValue.length < 8} onClick={() => { void run(async () => { await office.staffAdmin('reset_password', { user: person.user_id, password: resetValue }); setResettingFor(null); setResetValue('') }) }}>Save</button><button className="secondary" onClick={() => { setResettingFor(null); setResetValue('') }}>Cancel</button></span>
          : <button className="secondary" disabled={busy} onClick={() => { setResettingFor(person.user_id); setResetValue('') }}>Reset password</button>}
        <button className="secondary" disabled={busy}
          onClick={() => { void run(() => office.staffAdmin('set_active', { user: person.user_id, active: !person.active })) }}>{person.active ? 'Disable' : 'Enable'}</button>
      </div>)}
      {!staff.length && <p className="muted">No staff records loaded yet.</p>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}

type AuditRow = { id: number; actor: string; plot_id: string; booking_id: string | null; action: string; before_value: unknown; after_value: unknown; note: string | null; created_at: string }

export function AuditHistory({ office }: { office: SharedBooking }) {
  const [query, setQuery] = useState('')
  if (!office.snapshot || office.snapshot.role !== 'admin') return null
  const { notes, staff } = office.snapshot
  const staffEmail = (id: string) => staff.find(s => s.user_id === id)?.email ?? id
  const asObject = (value: unknown) => typeof value === 'object' && value !== null ? value as Record<string, unknown> : null
  function summarize(row: AuditRow) {
    const before = asObject(row.before_value), after = asObject(row.after_value)
    if (row.action === 'verify' && before && after) return `Area ${before.area ?? '—'} → ${after.area ?? '—'} sq ft · Rate ₹${before.rate ?? '—'} → ₹${after.rate ?? '—'} · ${after.status}`
    if (row.action === 'edit' && before && after) return `${before.customer} ₹${before.token} (${before.payment_ref}) → ${after.customer} ₹${after.token} (${after.payment_ref})`
    const side = (value: unknown) => value == null || typeof value === 'object' ? '—' : String(value)
    return `${side(row.before_value)} → ${side(row.after_value)}${row.note ? ` · ${row.note}` : ''}`
  }
  const filtered = query.trim() ? notes.filter(row => [row.plot_id, row.action, row.note ?? '', row.booking_id ?? '', staffEmail(row.actor)].join(' ').toLowerCase().includes(query.trim().toLowerCase())) : notes
  return <section className="request-card">
    <h3>Audit history</h3>
    <p className="form-intro">Every staff action with the values before and after. The latest 200 entries are shown.</p>
    <div className="office-form"><label className="field">Search plot, action, staff or note<input value={query} onChange={e => setQuery(e.target.value)}/></label></div>
    <div className="audit-table" tabIndex={0}><table><thead><tr><th>When</th><th>Staff</th><th>Action</th><th>Plot</th><th>Details</th></tr></thead>
      <tbody>{filtered.map(row => <tr key={row.id}><td>{istDateTime(row.created_at)}</td><td>{staffEmail(row.actor)}</td><td>{row.action}</td><td>{row.plot_id}</td><td>{summarize(row)}</td></tr>)}</tbody></table></div>
    {!filtered.length && <p className="muted">No matching audit entries.</p>}
  </section>
}

export function RecentActivity({ office }: { office: SharedBooking }) {
  if (!office.snapshot || office.snapshot.role !== 'admin' || !office.snapshot.notes.length) return null
  const { notes, staff } = office.snapshot
  const staffEmail = (id: string) => staff.find(s => s.user_id === id)?.email ?? id
  const actionLabel: Record<string, string> = { book: 'Booked', verify: 'Verified', approve: 'Approved token', reject: 'Rejected', release: 'Released', sell: 'Confirmed sale', reverse: 'Reversed sale', withdraw: 'Withdrew', edit: 'Edited booking' }
  return <section className="request-card recent-activity">
    <h3>Recent activity</h3>
    <div className="staff-list">{notes.slice(0, 6).map(row => <div className="staff-row" key={row.id}>
      <span><strong>{actionLabel[row.action] ?? row.action} · Plot {row.plot_id.split('-')[1] ?? row.plot_id}</strong><small>{staffEmail(row.actor)} · {istDateTime(row.created_at)}{row.note ? ` · ${row.note}` : ''}</small></span>
    </div>)}</div>
  </section>
}
