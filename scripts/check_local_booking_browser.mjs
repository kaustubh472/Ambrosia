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
async function book(page, customer, rate, token = '25000') {
  await page.getByRole('button', { name: 'Book this plot' }).click()
  if (rate != null) await page.getByLabel(/Rate per sq ft/).fill(rate)
  await page.getByLabel('Customer name').fill(customer)
  await page.getByLabel('Phone number').fill('9999999999')
  await page.getByLabel('Token amount').fill(token)
  await page.getByLabel('Payment reference').fill('LOCAL-1')
  await page.getByLabel('Follow-up date').fill('2030-12-30')
  await page.getByRole('button', { name: 'Submit request' }).click()
  return page.locator('.request-card', { hasText: customer })
}
try {
  browser = await chromium.launch({ executablePath: process.env.AMH_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--disable-gpu'] })
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  page.on('pageerror', error => { throw error })
  await page.goto('http://127.0.0.1:5214')

  // BookMyShow style: anyone books an unpriced plot directly — plain status, no verification trip, no role switch.
  let panel = await openPlot(page, '5-906')
  await panel.getByText('Not set up').waitFor()
  let card = await book(page, 'QA Viewer', null)
  await card.getByText('Pending approval').waitFor()

  // The map switches to availability colors so bookings are visible at a glance.
  await page.getByRole('button', { name: 'Map', exact: true }).filter({ visible: true }).first().click()
  await page.locator('.workspace-legend').getByText('Sold').waitFor()

  // Lifecycle: only an administrator approves.
  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).first().click()
  await page.getByLabel('Demo role').selectOption('admin')
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).first().click()
  await card.getByRole('button', { name: 'Approve token' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve token' }).click()
  await card.getByText('Token taken').waitFor()

  // Verified price path still works: verify, then book against the quoted total.
  panel = await openPlot(page, '5-4')
  await panel.getByRole('button', { name: /Verify availability/ }).click()
  await page.getByLabel('Rate per sq ft').fill('1000')
  await page.getByRole('button', { name: 'Save availability' }).click()
  await page.getByText('Plot availability saved on this device.').waitFor()
  panel = await openPlot(page, '5-4')
  await panel.locator('.status-line').filter({ hasText: 'Available' }).waitFor()
  await panel.getByRole('button', { name: 'Book this plot' }).click()
  await page.getByText('Quoted total').waitFor()
  await page.getByLabel('Customer name').fill('QA Local')
  await page.getByLabel('Phone number').fill('9999999999')
  await page.getByLabel('Token amount').fill('5000')
  await page.getByLabel('Payment reference').fill('LOCAL-1')
  await page.getByLabel('Follow-up date').fill('2030-12-30')
  await page.getByRole('button', { name: 'Submit request' }).click()
  card = page.locator('.request-card', { hasText: 'QA Local' })
  await card.getByText('Pending approval').waitFor()
  await card.getByRole('button', { name: 'Approve token' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve token' }).click()
  await card.getByText('Token taken').waitFor()
  await card.getByRole('button', { name: 'Confirm sale' }).click()
  await page.getByLabel('Sale agreement reference').fill('AGR-7')
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm sale' }).click()
  await card.getByText('Sold', { exact: true }).waitFor()
  await card.getByRole('button', { name: 'Reverse sale' }).click()
  await page.getByLabel('Cancellation reason').fill('Wrong customer')
  await page.getByRole('dialog').getByRole('button', { name: 'Reverse sale' }).click()
  await card.getByText('Sale reversed · Wrong customer').waitFor()

  // A viewer books an unlinked source outline: the inventory record is created with the booking, rate optional.
  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).first().click()
  await page.getByLabel('Demo role').selectOption('sales')
  panel = await openPlot(page, '4-203')
  await panel.getByText('Not set up').waitFor()
  const outlineCard = await book(page, 'QA Outline', '1200', '50000')
  await outlineCard.getByText('Pending approval').waitFor()
  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).first().click()
  await page.getByLabel('Demo role').selectOption('admin')
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).first().click()
  await outlineCard.getByRole('button', { name: 'Approve token' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve token' }).click()
  await outlineCard.getByText('Token taken').waitFor()

  // A viewer withdraws their own pending request.
  panel = await openPlot(page, '5-4')
  const second = await book(page, 'QA Second', null)
  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).first().click()
  await page.getByLabel('Demo role').selectOption('sales')
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).first().click()
  assert.equal(await second.getByRole('button', { name: 'Edit' }).count(), 0)
  await second.getByRole('button', { name: 'Withdraw request' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Withdraw request' }).click()
  await second.getByText('Released', { exact: true }).waitFor()

  // Records persist across reloads.
  await page.reload()
  await page.getByRole('button', { name: 'Requests', exact: true }).filter({ visible: true }).first().click()
  await page.getByText('QA Local').waitFor()

  console.log('PASS: BookMyShow-style browser bookings — plain status lines, direct booking without verification or role switch, optional rate, outline auto-create, availability colors, lifecycle, persistence')
} finally {
  await browser?.close()
  await server.close()
}
