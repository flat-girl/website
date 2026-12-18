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
    // Reveal lazy images vertically without advancing the horizontal carousel.
    await photo.evaluate(node => {
      const top = node.getBoundingClientRect().top
      if (top >= innerHeight) window.scrollBy(0, top)
    })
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
    const previous = section.getByRole('button', { name: 'Previous Flatspace post' })
    await expect(previous).toBeDisabled()
    await section.scrollIntoViewIfNeeded()
    const banner = await section.getByRole('heading', { name: logo }).boundingBox()
    expect(banner?.width).toBe(Math.min(width, 640))
    const actions = await section.locator('.actions').boundingBox()
    expect(actions).toMatchObject({ x: banner!.x, width: banner!.width })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await checkPosts(section, 2)
    await expect(previous).toBeDisabled()
    await expect(section.getByRole('figure').nth(1)).not.toBeInViewport()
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
    await expect(page.locator('#friends li')).toHaveCount(8)
    await expect(page.getByText('horizontal', { exact: false })).toBeVisible()
    await checkPosts(page.getByRole('region', { name: 'The wall' }), 3)
    await page.screenshot({ path: testInfo.outputPath('flatspace.png'), fullPage: true })
    await page.getByRole('link', { name: 'Back to blanket' }).click()
    await expect(page.getByRole('region', { name: 'Product photos' })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('the carousel shows one post at a time on phones and desktops', async ({ page }) => {
  await page.goto('/')
  const next = page.getByRole('button', { name: 'Next Flatspace post' })
  const previous = page.getByRole('button', { name: 'Previous Flatspace post' })
  const posts = page.getByRole('group', { name: 'Flatspace posts' }).getByRole('figure')
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const visit = page.getByRole('link', { name: 'Visit Flatspace' })
    const post = page.getByRole('button', { name: 'Post a photo' })
    await expect.poll(async () => (await visit.boundingBox())!.y - (await post.boundingBox())!.y).toBeCloseTo(0, 0)
    await posts.first().scrollIntoViewIfNeeded()
    await expect(previous).toBeDisabled()
    await expect(posts.nth(1)).not.toBeInViewport()
    await next.press('Enter')
    await expect(next).toBeDisabled()
    await expect(posts.nth(1)).toBeInViewport({ ratio: .95 })
    await expect(posts.first()).not.toBeInViewport()
    await previous.press('Space')
    await expect(previous).toBeDisabled()
    await expect(posts.first()).toBeInViewport({ ratio: .95 })
  }
})

test('the wall keeps captions and ratings when a photo cannot load', async ({ page }) => {
  await page.route('**/_nuxt/couch_time.*.webp', route => route.abort())
  await page.goto('/flatspace/')
  const first = page.getByRole('region', { name: 'The wall' }).getByRole('figure').first()
  await expect(first.getByText('Photo unavailable')).toBeVisible()
  await expect(first.locator('figcaption')).toContainText(samples[0]!.caption)
  await expect(first.getByRole('img', { name: samples[0]!.rating })).toBeVisible()
})

test('profile shortcuts and simulated submission work at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/flatspace/')
  const shortcut = page.getByRole('region', { name: 'Flat Girl', exact: true }).getByRole('button', { name: 'Post a photo' })
  await expect(shortcut).toBeInViewport()
  await shortcut.click()
  const dialog = page.getByRole('dialog', { name: 'Post a photo' })
  await dialog.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/couch_time.webp')
  await expect(dialog.getByAltText('Your photo preview')).toHaveJSProperty('naturalWidth', 720)
  await page.keyboard.press('Escape')
  await expect(shortcut).toBeFocused()
  await page.getByRole('link', { name: 'Top 8' }).click()
  await expect(page.locator('#friends')).toBeInViewport()
  await page.getByRole('link', { name: 'The wall' }).click()
  const wall = page.getByRole('region', { name: 'The wall' })
  await expect(wall.getByRole('heading')).toBeInViewport()
  await wall.getByRole('button', { name: 'Post a photo' }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByAltText('Your photo preview')).toHaveCount(0)
  await dialog.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/couch_time.webp')
  await dialog.getByRole('textbox').fill('Room for one more?')
  await dialog.getByRole('radio', { name: 'couches' }).check()
  await dialog.getByRole('radio', { name: '1 out of 5' }).check()
  await expect(dialog.getByAltText('Your photo preview')).toHaveJSProperty('naturalWidth', 720)
  await dialog.getByRole('button', { name: 'Simulate submission' }).click()
  await expect(dialog.getByText(/Nothing was uploaded/)).toBeFocused()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(wall.getByRole('button', { name: 'Post a photo' })).toBeFocused()
  await expect(wall.getByRole('figure')).toHaveCount(3)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
