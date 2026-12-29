import assert from 'node:assert/strict'
import { createServer } from 'vite'

const { chromium } = await import('playwright-core')
process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:54321'
process.env.VITE_SUPABASE_ANON_KEY = 'browser-test-key'
const server = await createServer({ server: { host: '127.0.0.1', port: 5211, strictPort: true } })
await server.listen()
let browser
const plot = { id: '5-4', area: 2000, rate: 1000, total: 2000000, status: 'available', facing: null, road_width_ft: null, corner: null, park_facing: null }
const held = { id: '5-8', area: 2100, rate: 1000, total: 2100000, status: 'token_taken', facing: 'east', road_width_ft: 12.5, corner: true, park_facing: false }
const plots = [plot, held, { id: '5-906', area: null, rate: null, total: null, status: 'unverified', facing: null, road_width_ft: null, corner: null, park_facing: null }]
const bookings = [
  { id: 'b1', plot_id: '5-8', customer: 'Overdue Customer', phone: '9999999998', token: 20000, quoted_total: 2100000, due: '2026-12-01', paid_on: '2026-11-28', payment_ref: 'NEFT-77', status: 'pending_approval', salesperson: 'salesperson', receipt_path: 'receipts/salesperson/b1.jpg', created_at: '2026-11-28T10:00:00Z', owner: 'salesperson' },
  { id: 'b2', plot_id: '5-27', customer: 'Holding Customer', phone: '9999999997', token: 30000, quoted_total: 1500000, due: '2027-01-15', paid_on: '2026-12-20', payment_ref: 'CASH-12', status: 'token_taken', salesperson: 'other-salesperson', receipt_path: null, created_at: '2026-12-20T09:00:00Z', owner: 'other-salesperson' },
]
const staff = [
  { user_id: 'administrator', email: 'admin@example.test', role: 'admin', active: true },
  { user_id: 'salesperson', email: 'sales@example.test', role: 'sales', active: true },
  { user_id: 'other-salesperson', email: 'other@example.test', role: 'sales', active: false },
]
const token = user => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.test`

async function makePage(user, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  await context.route('http://127.0.0.1:54321/**', async route => {
    const { pathname } = new URL(route.request().url())
    const reply = (json, status = 200) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } })
    if (pathname === '/auth/v1/token') return reply({ access_token: token(user), refresh_token: `test-${user}`, token_type: 'bearer', expires_in: 3600, user: { id: user, email: `${user}@example.test` } })
    if (pathname.endsWith('/amh_staff')) return reply([{ role: user === 'administrator' ? 'admin' : 'sales' }])
    if (pathname.endsWith('/amh_plots')) return reply(plots)
    if (pathname.endsWith('/amh_bookings')) return reply(user === 'administrator' ? bookings : bookings.filter(b => b.owner === user))
    if (pathname.endsWith('/amh_audit')) return reply([{ id: 1, booking_id: 'b2', action: 'approve', note: 'Token confirmed at the office counter' }])
    if (pathname.includes('/object/sign/')) return reply({ signedUrl: 'https://receipt.example.test/b1.jpg' })
    if (pathname.endsWith('/rpc/amh_staff_admin')) {
      const { command, input } = route.request().postDataJSON()
      if (command === 'list') return reply(staff)
      if (command === 'create') return reply({ user_id: `created-${Date.now()}`, email: input.email, role: input.role, active: true })
      return reply(input)
    }
    if (pathname.endsWith('/rpc/amh_booking')) {
      const { command, input } = route.request().postDataJSON()
      if (command === 'verify') { Object.assign(plot, { rate: Number(input.rate), total: Number(input.area) * Number(input.rate), status: 'available', facing: input.facing || null, road_width_ft: input.roadWidthFt ? Number(input.roadWidthFt) : null, corner: input.corner ? input.corner === 'true' : null, park_facing: input.parkFacing ? input.parkFacing === 'true' : null }); return reply(plot) }
      if (command === 'book') { if (plot.status !== 'available') return reply({ code: 'P0001', message: 'This plot is no longer available.' }, 400); plot.status = 'pending_approval'; bookings.unshift({ id: input.request, plot_id: plot.id, customer: input.customer, phone: input.phone, token: Number(input.token), quoted_total: plot.total, due: input.due, paid_on: input.paidOn, payment_ref: input.paymentRef, status: 'pending_approval', salesperson: user, receipt_path: input.receipt, created_at: new Date().toISOString(), owner: user }); return reply(input.request) }
      const booking = bookings.find(item => item.id === input.booking)
      booking.status = input.action === 'approve' ? 'token_taken' : input.action === 'sell' ? 'sold' : input.action === 'reject' ? 'rejected' : 'released'
      plot.status = ['rejected', 'released'].includes(booking.status) ? 'available' : booking.status
      return reply(booking.status)
    }
    return reply({ message: 'Unknown test route' }, 404)
  })
  const page = await context.newPage()
  page.on('pageerror', error => { throw error })
  await page.goto('http://127.0.0.1:5211')
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).click()
  await page.getByLabel('Office email').fill(`${user}@example.test`)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Search customer, phone or plot').waitFor()
  return page
}

const offenders = `(function(){const w=document.documentElement.clientWidth;const bad=[];for(const el of document.body.querySelectorAll('*')){const r=el.getBoundingClientRect();if(r.width>0&&r.right>w+1&&r.left>=0)bad.push(String(el.className).slice(0,60)+'|'+Math.round(r.right));if(bad.length>6)break}return bad})()`
const audit = async (page, name, width, fullPage = false) => {
  await page.waitForTimeout(450)
  const overflow = await page.evaluate(`document.documentElement.scrollWidth>document.documentElement.clientWidth`)
  const wide = await page.evaluate(offenders)
  console.log(`${width} ${name}: overflow=${overflow}${overflow ? ' wide=' + JSON.stringify(wide) : ''}`)
  await page.screenshot({ path: `.cache/mobile-${name}-${width}.png` })
  if (fullPage) {
    await page.screenshot({ path: `.cache/mobile-${name}-full-${width}.png`, fullPage: true })
    await page.evaluate(`window.scrollTo(0,0)`)
    await page.waitForTimeout(350)
  }
  assert.equal(overflow, false, `${name} overflows at ${width}px: ${JSON.stringify(wide)}`)
}

async function runPhone(width, height) {
  const page = await makePage('administrator', width, height)
  await audit(page, 'requests', width)

  await page.getByRole('button', { name: 'Map', exact: true }).filter({ visible: true }).click()
  await audit(page, 'map', width)

  await page.getByLabel('Search sector and plot number').fill('5-4')
  await page.getByRole('region', { name: 'Matching plots' }).getByRole('button', { name: /^Plot 4 Sector 5/ }).click()
  await audit(page, 'details-collapsed', width)

  await page.getByRole('button', { name: 'View full details' }).click()
  await audit(page, 'details-expanded', width)

  if (width === 390) {
    await page.getByRole('button', { name: 'Verify availability' }).click()
    await audit(page, 'verify-sheet', width)
    await page.getByRole('button', { name: 'Close dialog' }).click()

    await page.getByRole('button', { name: 'Book token' }).click()
    await page.getByLabel('Customer name').fill('QA Customer')
    await audit(page, 'booking-sheet', width)
    await page.getByRole('button', { name: 'Close dialog' }).click()
  }

  await page.getByRole('button', { name: 'Plots', exact: true }).filter({ visible: true }).click()
  await audit(page, 'plots', width)

  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).click()
  await audit(page, 'more', width)

  if (width === 390) {
    await page.getByRole('button', { name: 'Sales overview' }).click()
    await audit(page, 'overview', width)
    await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Source audit & digital map' }).click()
    await audit(page, 'sources', width)
  }

  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).click()
  await audit(page, 'requests-full', width, true)
  await page.getByRole('button', { name: 'Plots', exact: true }).filter({ visible: true }).click()
  await audit(page, 'plots-full', width, true)
  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).click()
  await audit(page, 'more-full', width, true)
  await page.context().close()
}

try {
  browser = await chromium.launch({ executablePath: process.env.AMH_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--disable-gpu'] })
  await runPhone(390, 844)
  await runPhone(320, 700)
  console.log('PASS: no horizontal overflow on phone screens at 390px and 320px; screenshots in .cache/mobile-*.png')
} finally {
  await browser?.close()
  await server.close()
}