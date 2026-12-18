import { expect, type Locator } from '@playwright/test'
import { test } from './image-fixture'

const samples = [
  { file: 'couch_time', caption: "She's part of the family now", rating: '4 out of 5 dogs', icons: '🐕'.repeat(4) },
  { file: 'flat_girl_holiday', caption: 'Queen ready for the holidays', rating: '5 out of 5 Christmas trees', icons: '🎄'.repeat(5) },
  { file: 'black_cat_approved', caption: 'Black cat approved', rating: '5 out of 5 black cats', icons: '🐈‍⬛'.repeat(5) },
]

async function checkPosts(region: Locator, count: number) {
  const posts = region.getByRole('figure')
  await expect(posts).toHaveCount(count)
  for (const [index, sample] of samples.slice(0, count).entries()) {
    const post = posts.nth(index)
    await expect(post.locator('figcaption')).toContainText(sample.caption)
    await expect(post.getByRole('img', { name: sample.rating })).toHaveText(sample.icons)
    const photo = post.locator('img').first()
    await expect(photo).toHaveAttribute('src', new RegExp(sample.file))
    await expect(photo).toHaveJSProperty('naturalWidth', 720)
    await expect(photo).toHaveJSProperty('naturalHeight', 960)
  }
}

for (const width of [375, 1280]) {
  test(`Flatspace links, generated route and direct refresh at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (/hydration/i.test(message.text())) errors.push(message.text())
    })
    await page.goto('/')
    const logo = 'Flatspace — a place for flat girl'
    const section = page.getByRole('region', { name: logo })
    const link = section.getByRole('link', { name: 'Visit Flatspace' })
    await expect(link).toHaveAttribute('href', '/flatspace/')
    await section.scrollIntoViewIfNeeded()
    await checkPosts(section, 2)
    await expect.poll(() => section.locator('h2 img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await section.screenshot({ path: testInfo.outputPath('flatspace-row.png') })
    await link.click()
    await expect(page).toHaveURL(/\/flatspace\/$/)
    const title = page.getByRole('heading', { name: logo, level: 1 })
    await expect(title).toBeVisible()
    expect((await page.reload())?.status()).toBe(200)
    await expect(title).toBeVisible()
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://flatgirl.net/flatspace/')
    await expect.poll(() => page.locator('h1 img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await checkPosts(page.getByRole('region', { name: 'The wall' }), 3)
    await page.screenshot({ path: testInfo.outputPath('flatspace.png'), fullPage: true })
    await page.getByRole('link', { name: 'Back to blanket' }).click()
    await expect(page.getByRole('region', { name: 'Product photos' })).toBeVisible()
    expect(errors).toEqual([])
  })
}
