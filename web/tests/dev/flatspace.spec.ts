import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { installSignupFixture } from '../signup-fixture'

test.beforeEach(async ({ context }) => {
  await installSignupFixture(context)
})

for (const scenario of ['empty', 'error', 'slow']) {
  test(`${scenario} feed preserves the shop and profile`, async ({ page }) => {
    await page.goto(`/?commerce=available&flatspace=${scenario}`)
    await expect(page.getByRole('button', { name: 'Buy now', exact: true })).toBeEnabled()
    await expect(page.getByRole('group', { name: 'Flatspace posts' })).toHaveCount(0)
    await page.goto(`/flatspace/?flatspace=${scenario}`)
    const wall = page.getByRole('region', { name: 'The wall' })
    await expect(page.locator('#friends li')).toHaveCount(8)
    await expect(page.getByRole('heading', { name: 'About me' })).toBeVisible()
    await expect(wall.getByRole('button', { name: 'Post a photo' })).toBeEnabled()
    if (scenario === 'empty') {
      await expect(wall.getByText(/First one here/)).toBeVisible()
      await expect(wall.getByRole('figure')).toHaveCount(0)
      return
    }
    if (scenario === 'error') await wall.getByRole('button', { name: 'Try again' }).click()
    else await expect(wall.getByText('Loading photos…')).toBeVisible()
    await expect(wall.getByRole('figure')).toHaveCount(3)
  })
}

test('landing photo preview leaves the signup form alone', async ({ page }) => {
  await page.goto('/?commerce=waitlist')
  const email = page.getByLabel('Email address')
  await email.fill('reader@example.com')
  const post = page.getByRole('button', { name: 'Post a photo' })
  await post.click()
  const dialog = page.getByRole('dialog', { name: 'Post a photo' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/flat_girl_holiday.webp')
  await expect(dialog.getByAltText('Your photo preview')).toHaveJSProperty('naturalWidth', 720)
  await dialog.getByRole('button', { name: 'Remove photo' }).click()
  await expect(dialog.getByAltText('Your photo preview')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(post).toBeFocused()
  await expect(email).toHaveValue('reader@example.com')
})

test('the HDR holiday PNG previews close to its color-managed wall copy', async ({ page }) => {
  const original = '../.local/flatspace/posts/flat_girl_holiday.png'
  test.skip(!existsSync(original), 'The original HDR photo is kept outside Git')
  await page.goto('/flatspace/')
  await page.getByRole('button', { name: 'Post a photo' }).click()
  await page.getByLabel('Choose a photo').setInputFiles(original)
  const preview = page.getByAltText('Your photo preview')
  const error = await preview.evaluate(async (image: HTMLImageElement) => {
    const reference = document.querySelector<HTMLImageElement>('#wall img[src*="flat_girl_holiday"]')!
    await Promise.all([image.decode(), reference.decode()])
    const canvas = document.createElement('canvas')
    canvas.width = 144
    canvas.height = 192
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    function pixels(source: HTMLImageElement) {
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data
    }
    const actual = pixels(image)
    const expected = pixels(reference)
    let difference = 0
    for (let i = 0; i < actual.length; i++) difference += Math.abs(actual[i]! - expected[i]!)
    return difference / (canvas.width * canvas.height * 3)
  })
  // Allow resampling and JPEG/WebP differences. Unconverted PQ averaged over 20.
  expect(error).toBeLessThan(7)
})

test('validate a photo, caption and whole score, then simulate locally', async ({ page }, info) => {
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' || request.method() === 'PUT') writes.push(request.url())
  })
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.goto('/flatspace/')
  const opener = page.getByRole('button', { name: 'Post a photo' })
  await opener.click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: 'Simulate submission' })
  const photo = dialog.getByLabel('Choose a photo')
  const caption = dialog.getByRole('textbox', { name: 'Caption' })
  const preview = dialog.getByAltText('Your photo preview')
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(photo).toBeFocused()
  await photo.setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('text') })
  await expect(dialog.getByText('Choose an image file.')).toBeVisible()
  await photo.setInputFiles({ name: 'test.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('bad') })
  await expect(dialog.getByText(/Couldn’t open/)).toBeVisible()
  await photo.setInputFiles({ name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(20 * 1024 * 1024 + 1) })
  await expect(dialog.getByText(/Choose a photo up to/)).toBeVisible()
  await photo.setInputFiles('app/assets/flatspace/top-eight.webp')
  await expect(preview).toHaveJSProperty('naturalWidth', 768)
  await caption.fill('   ')
  await submit.click()
  await expect(caption).toBeFocused()
  await expect(dialog.getByText('Add a caption.')).toBeVisible()
  const limit = 'a'.repeat(127) + '👩‍👩‍👧‍👧'
  await caption.fill(limit + '!')
  await expect(dialog.getByText('129 / 128')).toBeVisible()
  await submit.click()
  await expect(caption).toHaveValue(limit + '!')
  await expect(caption).toBeFocused()
  await caption.fill(limit)
  await expect(dialog.getByText('128 / 128')).toBeVisible()
  await submit.click()
  const first = dialog.getByRole('radio', { name: '1 out of 5' })
  await expect(first).toBeFocused()
  await first.press('Space')
  const icons = dialog.getByRole('group', { name: 'Pick your icon' }).getByRole('radio')
  await expect(icons).toHaveCount(9)
  for (const icon of await icons.all()) {
    await icon.check()
    await expect(first).toBeChecked()
    await expect(dialog.getByRole('img', { name: '1 out of 5 ' + await icon.getAttribute('aria-label') })).toBeVisible()
  }
  await caption.fill('<b>Still flat</b>')
  await expect(dialog.locator('figure figcaption')).toContainText('<b>Still flat</b>')
  await caption.fill('She’s been here for five minutes and already owns the couch.')
  await photo.setInputFiles('app/assets/flatspace/couch_time.webp')
  await expect(preview).toHaveJSProperty('naturalWidth', 720)
  await dialog.getByRole('radio', { name: 'couches' }).check()
  await dialog.getByRole('radio', { name: '5 out of 5' }).check()
  await expect(dialog.getByRole('img', { name: '5 out of 5 couches' })).toBeVisible()
  for (const width of [1280, 640, 705, 704, 375, 320]) {
    const height = width === 320 ? 480 : 850
    await page.setViewportSize({ width, height })
    const bounds = (await dialog.boundingBox())!
    if (width <= 704) expect(bounds).toEqual({ x: 0, y: 0, width, height })
    else expect(bounds.width).toBeLessThan(width)
    await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await dialog.evaluate(async el => {
      el.scrollTop = 0
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    const picture = (await preview.boundingBox())!
    const description = (await dialog.locator('figure figcaption').boundingBox())!
    const rating = (await dialog.getByRole('img', { name: '5 out of 5 couches' }).boundingBox())!
    expect(rating.height).toBeLessThan(40)
    expect(description.y).toBeGreaterThanOrEqual(picture.y + picture.height)
    expect(description.x).toBeCloseTo(picture.x)
    const field = (await caption.boundingBox())!
    if (width <= 704) expect(field.y).toBeGreaterThan(description.y + description.height)
    else {
      expect(field.x).toBeGreaterThan(picture.x + picture.width)
      expect(field.y).toBeLessThan(description.y)
    }
    await page.screenshot({ path: info.outputPath('submission-' + width + '.png') })
  }
  await caption.fill('a'.repeat(128))
  expect(await caption.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true)
  await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden')
  const pageTop = await page.evaluate(() => scrollY)
  await submit.scrollIntoViewIfNeeded()
  await expect(submit).toBeInViewport()
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport()
  expect(await page.evaluate(() => scrollY)).toBe(pageTop)
  await submit.click()
  await expect(dialog.getByRole('button', { name: 'Submitting…' })).toBeDisabled()
  await expect(dialog.getByText(/Nothing was uploaded/)).toBeFocused()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('html')).not.toHaveCSS('overflow-y', 'hidden')
  await expect(page.locator('#wall figure')).toHaveCount(3)
  expect(writes).toEqual([])
})

test('a failed submission retries once with a fresh widget and the same inputs', async ({ page }) => {
  await page.goto('/flatspace/?flatspace=submit-error')
  await page.getByRole('button', { name: 'Post a photo' }).click()
  const dialog = page.getByRole('dialog')
  const photo = dialog.getByLabel('Choose a photo')
  const caption = dialog.getByRole('textbox', { name: 'Caption' })
  const score = dialog.getByRole('radio', { name: '1 out of 5' })
  await photo.setInputFiles('app/assets/flatspace/couch_time.webp')
  await caption.fill('a'.repeat(127) + '🐈‍⬛')
  await dialog.getByRole('radio', { name: 'couches' }).check()
  await score.check()
  await expect(dialog.getByAltText('Your photo preview')).toHaveJSProperty('naturalWidth', 720)
  await dialog.locator('form').evaluate(form => {
    form.requestSubmit()
    form.requestSubmit()
  })
  const retry = dialog.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeEnabled()
  await expect(caption).toHaveValue('a'.repeat(127) + '🐈‍⬛')
  await expect(dialog.getByRole('img', { name: '1 out of 5 couches' })).toBeVisible()
  await expect(dialog.getByAltText('Your photo preview')).toBeVisible()
  expect(await page.evaluate(() => (window as any).__signupWidgets.length)).toBe(2)
  await retry.click()
  await expect(dialog.getByText(/Nothing was uploaded/)).toBeFocused()
  await expect(page.locator('#wall figure')).toHaveCount(3)
})

test('signup and Flatspace ignore each other’s tokens and retired callbacks', async ({ page }) => {
  await page.goto('/?commerce=waitlist')
  const signup = page.getByRole('button', { name: 'Keep me posted', exact: true })
  await expect(signup).toBeEnabled()
  const opener = page.getByRole('button', { name: 'Post a photo' })
  await opener.scrollIntoViewIfNeeded()
  const before = (await opener.boundingBox())!.y
  await opener.click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: 'Simulate submission' })
  const caption = dialog.getByRole('textbox', { name: 'Caption' })
  await expect(submit).toBeEnabled()
  await expect(page.locator('script[src*="challenges.cloudflare.com"]')).toHaveCount(1)
  expect(await page.evaluate(() => (window as any).__signupWidgets.map((widget: any) => widget.action)))
    .toEqual(['subscribe', 'flatspace_submit'])
  await caption.fill('still here')
  for (const event of ['expired-callback', 'timeout-callback', 'error-callback']) {
    await page.evaluate(name => {
      const widget = (window as any).__signupWidgets.at(-1)
      widget[name]()
      widget.callback('stale')
    }, event)
    await expect(submit).toBeDisabled()
    await expect(page.locator('.signup-submit')).toBeEnabled()
    await dialog.getByRole('button', { name: 'Retry verification' }).click()
    await expect(submit).toBeEnabled()
    await expect(caption).toHaveValue('still here')
  }
  await page.evaluate(() => (window as any).__signupWidgets[0]['expired-callback']())
  await expect(page.locator('.signup-submit')).toBeDisabled()
  await expect(submit).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  // The signup expiry notice adds height above the opener. Its viewport position should stay put.
  expect((await opener.boundingBox())!.y).toBeCloseTo(before, 0)
  await opener.click()
  await expect(submit).toBeEnabled()
  await page.evaluate(() => (window as any).__signupWidgets.at(-2)['error-callback']())
  await expect(submit).toBeEnabled()
  await expect(caption).toHaveValue('')
  await dialog.getByRole('button', { name: 'Close' }).press('Shift+Tab')
  await expect(submit).toBeFocused()
  await submit.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
})

test('closing during submission cancels the receipt and clears the form', async ({ page }) => {
  await page.clock.install()
  await page.goto('/flatspace/')
  const opener = page.getByRole('button', { name: 'Post a photo' })
  await opener.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/couch_time.webp')
  await dialog.getByRole('textbox').fill('Pause here')
  await dialog.getByRole('radio', { name: '5 out of 5' }).check()
  await dialog.getByRole('button', { name: 'Simulate submission' }).click()
  await expect(dialog.getByRole('button', { name: 'Submitting…' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  await opener.click()
  await page.clock.fastForward(1000)
  await expect(dialog.getByRole('textbox')).toHaveValue('')
  await expect(dialog.getByAltText('Your photo preview')).toHaveCount(0)
  await expect(dialog.getByRole('radio', { name: '5 out of 5' })).not.toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Simulate submission' })).toBeEnabled()
})
