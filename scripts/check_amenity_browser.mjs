import assert from 'node:assert/strict'
import { createServer } from 'vite'

const { chromium } = await import(process.env.AMH_PLAYWRIGHT ?? 'playwright-core')
const server = await createServer({ server: { host: '127.0.0.1', port: 5210, strictPort: true } })
await server.listen()
let browser

async function search(page, query, name) {
  await page.getByLabel('Search sector and plot number').fill(query)
  await page.getByRole('region', { name: 'Matching plots' }).getByRole('button', { name }).first().click()
}

try {
  browser = await chromium.launch({ executablePath: process.env.AMH_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--disable-gpu'] })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('http://127.0.0.1:5210')
    const mapArtwork = page.locator('.leaflet-amenity-artwork-pane img[src="/project/amenity-artwork.webp"]')
    await mapArtwork.waitFor()
    await mapArtwork.evaluate(image => image.decode())
    assert.equal(await page.locator('[href*="/amenity-photos/"], [src*="/amenity-photos/"]').count(), 0)
    assert.equal(await page.locator('[data-source-id="source-path-6224"]').getAttribute('fill'), '#d1dfbf')

    for (const [name, src] of [['Club House', '/project/gallery/club-house.webp'], ['Statue of Liberty', '/project/landmarks/statue-of-liberty.webp'], ['Adventure Park & Water Park', '/project/landmarks/adventure-water-park.webp'], ['Taj Mahal', '/project/landmarks/taj-mahal.webp']]) {
      await search(page, name, new RegExp(`^${name} Landmark`))
      const panel = page.getByRole('complementary', { name: `${name} details` })
      if (width < 768) await panel.getByRole('button', { name: 'View full details' }).click()
      await panel.getByRole('link', { name: 'Project brochure artwork' }).waitFor()
      assert.equal(await panel.locator('img').getAttribute('src'), src)
      await panel.locator('img').evaluate(image => image.decode())
      if (width === 1440 && name === 'Club House') {
        const areaLabel = page.locator('[data-map-label-kind="annotation"]').filter({ hasText: '86,112 SQ. FT.' })
        assert.equal(await areaLabel.count(), 0)
        await page.getByRole('button', { name: 'Map layers' }).click()
        await page.getByLabel('Amenity artwork', { exact: true }).uncheck()
        await areaLabel.waitFor()
        await page.getByLabel('Amenity artwork', { exact: true }).check()
        await areaLabel.waitFor({ state: 'detached' })
        await page.getByRole('button', { name: 'Map layers' }).click()
      }
      if (process.env.AMH_ARTWORK_SCREENSHOTS) await page.screenshot({ path: `.cache/amenity-${width}-${src.split('/').at(-1)}.png` })
      await panel.getByRole('button', { name: 'Close plot details' }).click()
    }

    await search(page, 'Landscaped area', /^Landscaped area/)
    await page.getByRole('complementary', { name: 'Landscaped area details' }).waitFor()
    await page.getByRole('button', { name: 'Close plot details' }).click()
    await page.getByRole('button', { name: 'Map layers' }).click()
    await page.getByLabel('Amenity artwork', { exact: true }).uncheck()
    await mapArtwork.waitFor({ state: 'detached' })
    await page.getByLabel('Amenity artwork', { exact: true }).check()
    await mapArtwork.waitFor()
    await page.getByRole('button', { name: 'Amenities gallery' }).click()
    const gallery = page.getByRole('dialog', { name: 'Amenities gallery' })
    await gallery.getByRole('img', { name: 'Dinosaur Park' }).waitFor()
    assert.equal(await gallery.locator('.amenities-gallery').first().locator('figure').count(), 5)
    assert.equal(await gallery.locator('.amenities-gallery').nth(1).locator('figure').count(), 10)
    await gallery.getByRole('heading', { name: 'Illustrative amenity photos' }).waitFor()
    await gallery.getByRole('button', { name: 'Close dialog' }).click()
    await search(page, '5-4', /^Plot 4 Sector 5/)
    await page.getByRole('complementary', { name: 'Plot 4 details' }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('PASS: PDF artwork layer and toggle, original detail images, gallery, landscaped-area and plot selection on desktop and phone')
} finally {
  await browser?.close()
  await server.close()
}
