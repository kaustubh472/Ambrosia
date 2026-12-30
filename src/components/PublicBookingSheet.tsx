import { useState } from 'react'
import type { FormEvent } from 'react'
import { Sheet } from './Sheet'

export function PublicBookingSheet({ plotNumber, initialRate, onClose, onBooked }: {
  plotNumber: number
  initialRate?: number | null
  onClose: () => void
  onBooked: (input: { customer: string; phone: string; token: number; rate: number }) => Promise<void> | void
}) {
  const [rate, setRate] = useState(initialRate?.toString() ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const customer = String(form.get('customer') ?? '').trim()
    const phone = String(form.get('phone') ?? '').trim()
    const token = Number(form.get('token'))
    const rateValue = Number(rate)
    const digits = phone.replace(/\D/g, '').length
    if (!customer) { setError('Enter the customer name.'); return }
    if (digits < 7 || digits > 15) { setError('Enter a phone number with 7 to 15 digits.'); return }
    if (!(token > 0)) { setError('Enter a token amount above zero.'); return }
    if (!(rateValue > 0)) { setError('Enter the offered rate per sq ft.'); return }
    setError(''); setBusy(true)
    try { await onBooked({ customer, phone, token, rate: rateValue }) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not save. Try again.'); setBusy(false) }
  }
  return <Sheet title={`Book this plot · Plot ${plotNumber}`} onClose={onClose}
    footer={<button className="primary full" form="public-book" type="submit" disabled={busy}>{busy ? 'Booking…' : 'Place booking request'}</button>}>
    <form id="public-book" className="office-form" onSubmit={submit}>
      <p className="form-intro">No account needed. The plot is held as <strong>Booked — pending approval</strong> the moment you submit, and the team confirms and contacts you.</p>
      <label className="field">Customer name<input name="customer" required maxLength={160} autoComplete="off" /></label>
      <label className="field">Phone number<input name="phone" type="tel" required maxLength={40} autoComplete="off" /></label>
      <label className="field">Rate per sq ft · INR<input name="rate" required type="number" min="0.01" step="0.01" value={rate} onChange={e => setRate(e.target.value)} /></label>
      <label className="field">Token amount · INR<input name="token" required type="number" min="1" step="1" /></label>
      <p className="form-intro">The team sets the final price with you and confirms the booking.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  </Sheet>
}