import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

// The shared room keeps every booking in one JSON file on the host machine.
// Write-through persistence: restarts keep bookings; a corrupt file starts a fresh room.
const DATA_FILE = process.env.AMH_SHARED_FILE
  ? path.resolve(process.env.AMH_SHARED_FILE)
  : path.resolve(process.cwd(), 'shared', 'amh-shared.json')

let state = null
function indiaDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.bookings) || typeof parsed.statuses !== 'object') throw new Error('bad room file')
    state = { bookings: parsed.bookings, statuses: parsed.statuses, details: parsed.details ?? {}, pin: typeof parsed.pin === 'string' ? parsed.pin : null, createdAt: parsed.createdAt ?? new Date().toISOString() }
  } catch {
    state = { bookings: [], statuses: {}, details: {}, pin: null, createdAt: new Date().toISOString() }
  }
}
function persist() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
  const temp = DATA_FILE + '.tmp'
  fs.writeFileSync(temp, JSON.stringify(state, null, 2))
  fs.renameSync(temp, DATA_FILE)
}
export function getStore() {
  if (!state) load()
  return state
}
export function publicState() {
  const s = getStore()
  return { bookings: s.bookings, statuses: s.statuses, details: s.details, hasPin: !!s.pin }
}
const text = (value, max) => String(value ?? '').trim().slice(0, max)
const HOLD = ['pending_approval', 'token_taken', 'sold']
export function book(input = {}) {
  const s = getStore()
  const plotId = text(input.plotId, 40)
  if (!/^[1-5]-\d+$/.test(plotId)) return { error: 'Choose a valid plot.' }
  const status = s.statuses[plotId]
  if (HOLD.includes(status)) return { error: 'This plot is no longer available.' }
  if (status === 'unavailable') return { error: 'This plot is marked unavailable for booking.' }
  const customer = text(input.customer, 160)
  const phone = text(input.phone, 40)
  const digits = phone.replace(/\D/g, '').length
  if (!customer) return { error: 'Enter the customer name.' }
  if (digits < 7 || digits > 15) return { error: 'Enter a phone number with 7 to 15 digits.' }
  const token = Number(input.token)
  if (!(token > 0)) return { error: 'Enter a token amount above zero.' }
  const paidOn = text(input.paidOn, 10), due = text(input.due, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !/^\d{4}-\d{2}-\d{2}$/.test(due) || due < paidOn) return { error: 'Check the payment and follow-up dates.' }
  const detail = s.details[plotId]
  let quotedTotal = Number(input.quotedTotal)
  if (!(quotedTotal > 0) && detail?.area != null && detail?.rate != null) quotedTotal = detail.area * detail.rate
  if (quotedTotal > 0 && token > quotedTotal) return { error: `Enter a token amount up to ${quotedTotal.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}.` }
  const booking = { id: crypto.randomUUID(), plotId, customer, phone, token, paidOn, paymentRef: text(input.paymentRef, 160), due, created: indiaDate(), status: 'pending_approval', quotedTotal: quotedTotal > 0 ? quotedTotal : undefined, salesperson: text(input.salesperson, 40) || 'Web booking' }
  s.bookings.unshift(booking)
  s.statuses[plotId] = 'pending_approval'
  if (Number(input.rate) > 0) s.details[plotId] = { ...detail, rate: Number(input.rate) }
  persist()
  return { booking }
}
export function transition(input = {}) {
  const s = getStore()
  const booking = s.bookings.find(b => b.id === input.bookingId)
  if (!booking) return { error: 'This request does not exist.' }
  const action = input.action
  const pinError = action === 'withdraw' ? null : checkManagerPin(s, input.pin)
  if (pinError) return { error: pinError, needsPin: true }
  const note = text(input.reason, 500)
  const refund = text(input.refund, 60)
  const merged = addition => addition ? (booking.note ? `${booking.note} · ${addition}` : addition) : booking.note
  const moves = {
    approve: booking.status === 'pending_approval' ? ['token_taken', 'token_taken', undefined] : null,
    reject: booking.status === 'pending_approval' ? ['rejected', 'available', merged(note)] : null,
    release: booking.status === 'token_taken' ? ['released', 'available', merged(refund ? `${note} · Refund: ${refund}` : note)] : null,
    sell: booking.status === 'token_taken' ? ['sold', 'sold', merged(note)] : null,
    reverse: booking.status === 'sold' ? ['sold', 'available', merged(`Sale reversed · ${note}`)] : null,
    withdraw: booking.status === 'pending_approval' ? ['released', 'available', merged('Withdrawn by salesperson')] : null,
  }
  const move = moves[action]
  if (!move) return { error: 'That action does not match this request.' }
  booking.status = move[0]
  booking.note = move[2]
  s.statuses[booking.plotId] = move[1]
  persist()
  return { booking }
}
export function verify(input = {}) {
  const s = getStore()
  const plotId = text(input.plotId, 40)
  if (!/^[1-5]-\d+$/.test(plotId)) return { error: 'Choose a valid plot.' }
  const pinError = checkManagerPin(s, input.pin)
  if (pinError) return { error: pinError, needsPin: true }
  const availability = input.availability === 'unavailable' ? 'unavailable' : 'available'
  if (availability === 'available') {
    const area = Number(input.area), rate = Number(input.rate)
    if (!(area > 0) || !(rate > 0)) return { error: 'Enter the verified area and rate as positive numbers.' }
    s.details[plotId] = { area, rate, facing: text(input.facing, 20) || null }
  } else {
    s.details[plotId] = s.details[plotId] ?? {}
  }
  s.statuses[plotId] = availability
  persist()
  return { ok: true }
}
export function edit(input = {}) {
  const s = getStore()
  const booking = s.bookings.find(b => b.id === input.bookingId)
  if (!booking) return { error: 'This request does not exist.' }
  const pinError = checkManagerPin(s, input.pin)
  if (pinError) return { error: pinError, needsPin: true }
  const customer = text(input.customer, 160)
  const phone = text(input.phone, 40)
  const digits = phone.replace(/\D/g, '').length
  const token = Number(input.token)
  const paidOn = text(input.paidOn, 10), due = text(input.due, 10)
  if (!customer || digits < 7 || digits > 15 || !(token > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !/^\d{4}-\d{2}-\d{2}$/.test(due) || due < paidOn) return { error: 'Check the corrected details: name, 7 to 15 digit phone, positive token, and dates in order.' }
  const previous = `Edited from ${booking.customer} · ${booking.phone} · token ${booking.token} · ${booking.paymentRef ?? '—'}`
  booking.customer = customer
  booking.phone = phone
  booking.token = token
  booking.paidOn = paidOn
  booking.paymentRef = text(input.paymentRef, 160)
  booking.due = due
  booking.note = booking.note ? `${booking.note} · ${previous}` : previous
  persist()
  return { booking }
}
function checkManagerPin(s, pin) {
  if (typeof pin === 'string' && pin.length >= 4 && (!s.pin || pin === s.pin)) { s.pin = s.pin ?? pin; return null }
  return s.pin ? 'Wrong manager PIN.' : 'Set a manager PIN (4+ characters) to continue.'
}
getStore()