import assert from 'node:assert/strict'
import { createServer } from 'vite'

process.env.AMH_ROOM_OFF = '1'
const { chromium } = await import(process.env.AMH_PLAYWRIGHT ?? 'playwright-core')

const server = await createServer({ server: { host: '127.0.0.1', port: 5214, strictPort: true } })
await server.listen()
let browser
async function openPlot(page, search) {
  await page.getByRole('button', { name: 'Map', exact: true }).filter({ visible: true }).first().click()
  await page.getByLabel('Search sector and plot number').fill(search)
  await page.getByRole('region', { name: 'Matching plots' }).getByRole('button', { name: new RegExp(`Plot ${search.split('-')[1]}`) }).first().click()
  return page.getByRole('complementary', { name: `Plot ${search.split('-')[1]} details` })
}
async function book(page, customer, token) {
  await page.getByRole('button', { name: 'Book token' }).click()
  await page.getByLabel('Customer name').fill(customer)
  await page.getByLabel('Phone number').fill('9999999999')
  await page.getByLabel('Token amount').fill(token)
  await page.getByLabel('Payment reference').fill('CLOUD-1')
  await page.getByLabel('Follow-up date').fill('2030-12-30')
  await page.getByRole('button', { name: 'Submit request' }).click()
  return page.locator('.request-card', { hasText: customer })
}
try {
  // Reset the test plots so the flow is repeatable (only when a management token is provided).
  if (process.env.SUPABASE_ACCESS_TOKEN) {
    await fetch('https://api.supabase.com/v1/projects/dngnceusdzamokplotie/database/query', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: `delete from public.amh_audit; delete from public.amh_bookings; delete from public.amh_dimensions; update public.amh_plots set status='unverified', rate=null where id in ('5-4','5-906');` })
    })
  }
  browser = await chromium.launch({ executablePath: process.env.AMH_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--disable-gpu'] })
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  page.on('pageerror', error => { throw error })
  await page.goto('http://127.0.0.1:5214')

  // Sign in to the office workspace (Supabase cloud auth).
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).first().click()
  await page.getByLabel('Office email').fill('admin@ambrosia.in')
  await page.getByLabel('Password').fill('AmhAdmin#2026')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Search customer, phone or plot').waitFor()

  // Admin verifies plot 4 then books a token against the quoted total.
  let panel = await openPlot(page, '5-4')
  await panel.getByRole('button', { name: /Verify availability/ }).click()
  await page.getByLabel('Rate per sq ft').fill('1000')
  await page.getByRole('button', { name: 'Save availability' }).click()
  await page.getByText('Plot availability saved.').waitFor()
  panel = await openPlot(page, '5-4')
  await panel.getByText('Available', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Book token' }).click()
  await page.getByLabel('Customer name').fill('QA Cloud')
  await page.getByLabel('Phone number').fill('9999999999')
  await page.getByLabel('Token amount').fill('5000')
  await page.getByLabel('Payment reference').fill('CLOUD-1')
  await page.getByLabel('Follow-up date').fill('2030-12-30')
  await page.getByRole('button', { name: 'Submit request' }).click()
  const card = page.locator('.request-card', { hasText: 'QA Cloud' })
  await card.getByText('Pending approval').waitFor()
  await card.getByRole('button', { name: 'Approve token' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve token' }).click()
  await card.getByText('Token taken').waitFor()

  // Dimensions: the placeholder panel now offers Set dimensions, and saving updates the panel.
  panel = await openPlot(page, '5-906')
  await panel.getByText('Placeholder').first().waitFor()
  await panel.getByRole('button', { name: 'Set dimensions' }).click()
  await page.getByLabel('Frontage · ft').fill('30')
  await page.getByLabel('Depth · ft').fill('40')
  await page.getByRole('button', { name: 'Save dimensions' }).click()
  await page.getByRole('complementary', { name: 'Plot 906 details' }).getByText('30.00 × 40.00').waitFor()

  // Everything persists across a reload.
  await page.reload()
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).first().click()
  await page.getByText('QA Cloud').waitFor()

  assert.equal((await fetch('http://127.0.0.1:5214/api/amh/state', { method: 'POST' })).status, 404)
  console.log('PASS: office-mode local run — admin login, verify, book, approve, dimension placeholder fill, persistence (Supabase cloud)')
} finally {
  browser?.close()
  await server.close()
}
