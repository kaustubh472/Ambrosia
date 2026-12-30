import assert from 'node:assert/strict'
import { createServer } from 'vite'

const { chromium } = await import(process.env.AMH_PLAYWRIGHT ?? 'playwright-core')
process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:54321'
process.env.VITE_SUPABASE_ANON_KEY = 'browser-test-key'
const server = await createServer({ server: { host: '127.0.0.1', port: 5209, strictPort: true } })
await server.listen()
let browser
const plot = { id: '5-4', area: 2000, rate: null, total: null, status: 'unverified' }
const bookings = []
const fakeUsers = { admin: 'administrator', sales: 'salesperson', other: 'other-salesperson' }
const token = user => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.test`

async function makePage(user, viewport) {
  const context = await browser.newContext({ viewport })
  await context.route('http://127.0.0.1:54321/**', async route => {
    const { pathname } = new URL(route.request().url())
    const reply = (json, status = 200) => route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } })
    if (pathname === '/auth/v1/token') return reply({ access_token: token(user), refresh_token: `test-${user}`, token_type: 'bearer', expires_in: 3600, user: { id: user, email: `${user}@example.test` } })
    if (pathname.endsWith('/amh_staff')) return reply([{ role: user === fakeUsers.admin ? 'admin' : 'sales' }])
      if (pathname.endsWith('/amh_dimensions')) return reply([])
    if (pathname.endsWith('/amh_plots')) return reply([plot])
    if (pathname.endsWith('/amh_bookings')) return reply(bookings.filter(booking => user === fakeUsers.admin || booking.owner === user))
    if (pathname.endsWith('/amh_audit')) return reply([])
    if (pathname.endsWith('/rpc/amh_booking')) {
      const { command, input } = route.request().postDataJSON()
      if (command === 'verify') {
        Object.assign(plot, { rate: Number(input.rate), total: Number(input.area) * Number(input.rate), status: 'available' })
        return reply(plot)
      }
      if (command === 'edit') {
        const editable = bookings.find(item => item.id === input.booking)
        if (!editable) return reply({ code: 'P0001', message: 'This request does not exist.' }, 400)
        Object.assign(editable, { customer: input.customer, phone: input.phone, token: Number(input.token), paid_on: input.paidOn, payment_ref: input.paymentRef, due: input.due })
        return reply(editable)
      }
      if (command === 'book') {
        if (plot.status !== 'available') return reply({ code: 'P0001', message: 'This plot is no longer available.' }, 400)
        assert.equal(input.expectedTotal, plot.total)
        plot.status = 'pending_approval'
        bookings.push({ id: input.request, plot_id: plot.id, status: plot.status, owner: user, customer: input.customer, phone: input.phone, token: Number(input.token), quoted_total: plot.total, due: input.due, payment_ref: input.paymentRef, paid_on: input.paidOn })
        return reply(input.request)
      }
      const booking = bookings.find(item => item.id === input.booking)
      booking.status = input.action === 'approve' ? 'token_taken' : input.action === 'sell' ? 'sold' : 'released'
      plot.status = input.action === 'approve' ? 'token_taken' : input.action === 'sell' ? 'sold' : 'available'
      return reply(booking.status)
    }
    return reply({ message: 'Unknown test route' }, 404)
  })
  const page = await context.newPage()
  page.on('pageerror', error => { throw error })
  await page.goto('http://127.0.0.1:5209')
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).click()
  await page.getByLabel('Office email').fill(`${user}@example.test`)
  await page.getByLabel('Password').fill('test-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Search customer, phone or plot').waitFor()
  return page
}

async function findPlot(page) {
  await page.getByRole('button', { name: 'Map', exact: true }).filter({ visible: true }).click()
  await page.getByLabel('Search sector and plot number').fill('5-4')
  await page.getByRole('region', { name: 'Matching plots' }).getByRole('button', { name: /^Plot 4 Sector 5/ }).click()
}

async function fillRequest(page, customer) {
  await page.getByRole('button', { name: 'Book token' }).click()
  await page.getByLabel('Customer name').fill(customer)
  await page.getByLabel('Phone number').fill('9999999999')
  await page.getByLabel('Token amount').fill('5000')
  await page.getByLabel('Payment reference').fill('SALE-42')
  await page.getByLabel('Follow-up date').fill('2030-12-30')
}

try {
  browser = await chromium.launch({ executablePath: process.env.AMH_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--disable-gpu'] })
  const admin = await makePage(fakeUsers.admin, { width: 1280, height: 900 })
  await findPlot(admin)
  assert.equal(await admin.getByRole('button', { name: 'Book token' }).count(), 0)
  await admin.getByRole('button', { name: /Verify availability/ }).click()
  await admin.getByLabel('Rate per sq ft').fill('1000')
  await admin.getByRole('button', { name: 'Save availability' }).click()
  await admin.getByText('Plot availability saved.').waitFor()

  const salesperson = await makePage(fakeUsers.sales, { width: 390, height: 844 })
  const secondSalesperson = await makePage(fakeUsers.other, { width: 1280, height: 900 })
  await Promise.all([findPlot(salesperson), findPlot(secondSalesperson)])
  await Promise.all([fillRequest(salesperson, 'QA Customer'), fillRequest(secondSalesperson, 'Second QA Customer')])
  await salesperson.getByRole('button', { name: 'Submit request' }).click()
  await secondSalesperson.getByRole('button', { name: 'Submit request' }).click()
  await secondSalesperson.getByText('This plot is no longer available.').waitFor()
  assert.equal(bookings.length, 1)
  await secondSalesperson.getByRole('button', { name: 'Close dialog' }).click()
  await salesperson.getByText('QA Customer', { exact: true }).waitFor()
  assert.equal(await salesperson.getByRole('button', { name: 'Approve token' }).count(), 0)

  assert.equal(await secondSalesperson.getByText('QA Customer', { exact: true }).count(), 0)
  await secondSalesperson.getByRole('complementary', { name: 'Plot 4 details' }).getByText('Pending approval').waitFor()
  assert.equal(await secondSalesperson.getByRole('button', { name: 'Book token' }).count(), 0)

  await admin.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).click()
  await admin.getByRole('button', { name: 'Approve token' }).click()
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve token' }).click()
  await admin.getByRole('button', { name: 'Release plot' }).click()
  await admin.getByLabel('Reason').fill('Customer withdrew')
  await admin.getByRole('dialog').getByRole('button', { name: 'Release plot' }).click()
  await secondSalesperson.getByRole('button', { name: 'Book token' }).waitFor()
  console.log('PASS: desktop and phone UI against mock office API, verify, book, role separation, approval, release, and refreshed availability')
} finally {
  await browser?.close()
  await server.close()
}
