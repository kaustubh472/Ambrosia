import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'

process.env.VITE_SUPABASE_URL = ''
process.env.VITE_SUPABASE_ANON_KEY = ''

const { createServer } = await import('vite')
const { chromium } = await import(process.env.AMH_PLAYWRIGHT ?? 'playwright-core')

const PORT = 5231
const UI_PORT = 5232
const DATA = '/tmp/amh-check-room.json'
const base = `http://127.0.0.1:${PORT}`
process.env.AMH_SHARED_FILE = DATA
fs.rmSync(DATA, { force: true })
let server = null
let uiServer = null
let browser = null
function startServer() {
  return spawn(process.execPath, ['scripts/shared-server.mjs'], { env: { ...process.env, PORT: String(PORT), AMH_SHARED_FILE: DATA }, stdio: 'ignore' })
}
function apiAt(base) {
  return async (path, body) => {
    const res = await fetch(`${base}/api/amh/${path}`, body == null ? { method: 'GET' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, ...(await res.json()) }
  }
}
const api = apiAt(`http://127.0.0.1:${PORT}`)
async function waitUp(fetchApi, base) {
  for (let i = 0; i < 40; i++) {
    try { await fetchApi('state'); return } catch { await new Promise(r => setTimeout(r, 250)) }
  }
  throw new Error(`shared server did not start on ${base}`)
}
try {
  // Phase 1 — the standalone room server: API contract, exclusive holds, manager PIN, persistence.
  server = startServer()
  await waitUp(api, base)
  assert.equal((await api('state')).bookings.length, 0)
  const first = await api('book', { plotId: '2-20', customer: 'QA Device A', phone: '9999999999', token: '25000', paidOn: '2026-12-30', paymentRef: 'ROOM-1', due: '2030-12-30', rate: 1200, salesperson: 'Phone A' })
  assert.equal(first.status, 200)
  assert.equal(first.booking.status, 'pending_approval')
  assert.equal((await api('state')).statuses['2-20'], 'pending_approval')
  const secondBooking = await api('book', { plotId: '2-20', customer: 'QA Device B', phone: '9888888888', token: '25000', paidOn: '2026-12-30', paymentRef: 'ROOM-2', due: '2030-12-30' })
  assert.equal(secondBooking.status, 409)
  assert.match(secondBooking.error, /no longer available/)
  const pinless = await api('transition', { bookingId: first.booking.id, action: 'approve' })
  assert.equal(pinless.status, 401)
  assert.match(pinless.error, /manager PIN/)
  const approve = await api('transition', { bookingId: first.booking.id, action: 'approve', pin: '2468' })
  assert.equal(approve.status, 200)
  assert.equal(approve.booking.status, 'token_taken')
  const stateNow = await api('state')
  assert.equal(stateNow.statuses['2-20'], 'token_taken')
  assert.equal(stateNow.hasPin, true)
  assert.equal((await api('transition', { bookingId: first.booking.id, action: 'sell', pin: '0000' })).status, 401)
  assert.equal((await api('transition', { bookingId: first.booking.id, action: 'sell', reason: 'AGR-9', pin: '2468' })).booking.status, 'sold')
  assert.equal((await api('verify', { plotId: '3-130', availability: 'available', area: '2000', rate: '1500', facing: 'north', pin: '2468' })).status, 200)
  assert.equal((await api('book', { plotId: '3-130', customer: 'QA Cap', phone: '9777777777', token: '99999999', paidOn: '2026-12-30', paymentRef: 'R', due: '2030-12-30' })).status, 409)
  assert.equal((await api('edit', { bookingId: first.booking.id, customer: 'QA Device A2', phone: '9999999999', token: 26000, paidOn: '2026-12-30', paymentRef: 'ROOM-1B', due: '2030-12-30', pin: '2468' })).booking.customer, 'QA Device A2')
  server.kill()
  await new Promise(r => setTimeout(r, 600))
  server = startServer()
  await waitUp(api, base)
  const after = await api('state')
  assert.equal(after.bookings[0].customer, 'QA Device A2')
  assert.equal(after.statuses['3-130'], 'available')
  assert.equal(after.hasPin, true)
  server.kill()
  await new Promise(r => setTimeout(r, 600))

  // Phase 2 — the UI against the same data file: one room process, like the real deployment.
  uiServer = await createServer({ server: { host: '127.0.0.1', port: UI_PORT, strictPort: true } })
  await uiServer.listen()
  const uiApi = apiAt(`http://127.0.0.1:${UI_PORT}`)
  await waitUp(uiApi, `http://127.0.0.1:${UI_PORT}`)
  assert.equal((await uiApi('state')).bookings.some(b => b.customer === 'QA Device A2'), true)
  browser = await chromium.launch({ executablePath: process.env.AMH_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--disable-gpu'] })
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  page.on('pageerror', error => { throw error })
  await page.goto(`http://127.0.0.1:${UI_PORT}`)
  await page.getByRole('button', { name: 'Map', exact: true }).filter({ visible: true }).first().click()
  await page.getByLabel('Search sector and plot number').fill('5-906')
  await page.getByRole('region', { name: 'Matching plots' }).getByRole('button', { name: /Plot 906/ }).first().click()
  const panel = page.getByRole('complementary', { name: 'Plot 906 details' })
  await panel.getByText('Not set up').waitFor()
  await panel.getByRole('button', { name: 'Book this plot' }).click()
  await page.getByLabel('Customer name').fill('QA Room Phone')
  await page.getByLabel('Phone number').fill('9666666666')
  await page.getByLabel('Token amount').fill('20000')
  await page.getByLabel('Payment reference').fill('ROOM-9')
  await page.getByLabel('Follow-up date').fill('2030-12-30')
  await page.getByRole('button', { name: 'Submit request' }).click()
  const uiCard = page.locator('.request-card', { hasText: 'QA Room Phone' })
  await uiCard.getByText('Pending approval').waitFor()
  let roomState = await uiApi('state')
  assert.equal(roomState.statuses['5-906'], 'pending_approval')
  const outlineBooking = roomState.bookings.find(b => b.customer === 'QA Room Phone')
  assert.equal((await uiApi('transition', { bookingId: outlineBooking.id, action: 'approve', pin: '2468' })).booking.status, 'token_taken')
  await uiCard.getByText('Token taken').waitFor({ timeout: 15000 })

  assert.equal((await fetch(`http://127.0.0.1:${UI_PORT}/`)).status, 200)
  console.log('PASS: shared room — cross-device booking, exclusive hold, manager PIN, verify/edit, restart persistence, live UI refresh')
} finally {
  browser?.close()
  await uiServer?.close()
  server?.kill()
  fs.rmSync(DATA, { force: true })
}
