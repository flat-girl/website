import { existsSync, readFileSync } from 'node:fs'
import { expect, test, type Request } from '@playwright/test'
import { createWidgetScript } from '../signup-fixture'

const testToken = 'XXXX.DUMMY.TOKEN.XXXX'

test.beforeEach(async ({ context }) => {
  await context.route('https://challenges.cloudflare.com/**', route => route.fulfill({
    contentType: 'application/javascript', body: createWidgetScript(testToken),
  }))
})

test('the landing carousel requests the first five posts and the wall requests all six', async ({ page }) => {
  const posts = Array.from({ length: 6 }, (_, index) => ({
    picture: '/_nuxt/assets/flatspace/couch_time.webp?post=' + index,
    caption: 'Photo ' + (index + 1), iconId: 'crown', score: 5,
  }))
  await page.route('**/api/flatspace/posts*', route => {
    const limit = new URL(route.request().url()).searchParams.get('limit')
    return route.fulfill({ json: { posts: posts.slice(0, limit === null ? undefined : Number(limit)) } })
  })
  await page.goto('/')
  const row = page.getByRole('group', { name: 'Flatspace posts' })
  await expect(row.getByRole('figure')).toHaveCount(5)
  await expect(row.getByRole('figure').last()).toContainText('Photo 5')
  await page.getByRole('link', { name: 'Visit Flatspace' }).click()
  await expect(page.locator('#wall figure')).toHaveCount(6)
  await expect(page.locator('#wall figure').last()).toContainText('Photo 6')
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
  await expect(page.locator('#wall figure')).toHaveCount(3)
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

test('validate a photo, caption and whole score, then submit to the local API', async ({ page }, info) => {
  const writes: Request[] = []
  page.on('request', request => {
    if (request.method() === 'POST' || request.method() === 'PUT') writes.push(request)
  })
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.goto('/flatspace/')
  const opener = page.getByRole('button', { name: 'Post a photo' })
  await opener.click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: 'Submit for review' })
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
  await dialog.getByRole('radio', { name: '🛋' }).check()
  await dialog.getByRole('radio', { name: '5 out of 5' }).check()
  await expect(dialog.getByRole('img', { name: '5 out of 5 🛋' })).toBeVisible()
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
    const rating = (await dialog.getByRole('img', { name: '5 out of 5 🛋' }).boundingBox())!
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
  await expect(dialog.getByText(/Your photo is pending review/)).toBeFocused()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('html')).not.toHaveCSS('overflow-y', 'hidden')
  await expect(page.locator('#wall figure')).toHaveCount(3)
  expect(writes.map(request => [request.method(), new URL(request.url()).pathname])).toEqual([
    ['POST', '/api/flatspace/uploads'],
    ['PUT', expect.stringMatching(/^\/api\/flatspace\/uploads\/[a-f0-9-]+$/)],
    ['POST', '/api/flatspace/submissions'],
  ])
  const bytes = writes[1]!.postDataBuffer()!
  expect(bytes.length).toBeLessThanOrEqual(2 * 1024 * 1024)
  expect(bytes.equals(readFileSync('app/assets/flatspace/couch_time.webp'))).toBe(false)
  expect(writes[0]!.postDataJSON()).toEqual({ bytes: bytes.length, contentType: 'image/webp', turnstileToken: testToken })
  expect(writes[2]!.postDataJSON()).toEqual({
    uploadId: writes[1]!.url().split('/').pop(), caption: 'a'.repeat(128), iconId: 'couch', score: 5,
  })
  await page.reload()
  await expect(page.locator('#wall figure')).toHaveCount(3)
})

test('a failed submission retries once with a fresh widget and the same inputs', async ({ page }) => {
  const statuses: number[] = []
  page.on('response', response => {
    if (response.url().includes('/api/flatspace/submissions')) statuses.push(response.status())
  })
  await page.goto('/flatspace/?flatspace=submit-error')
  await page.getByRole('button', { name: 'Post a photo' }).click()
  const dialog = page.getByRole('dialog')
  const photo = dialog.getByLabel('Choose a photo')
  const caption = dialog.getByRole('textbox', { name: 'Caption' })
  const score = dialog.getByRole('radio', { name: '1 out of 5' })
  await photo.setInputFiles('app/assets/flatspace/couch_time.webp')
  await caption.fill('a'.repeat(127) + '🐈‍⬛')
  await dialog.getByRole('radio', { name: '🛋' }).check()
  await score.check()
  await expect(dialog.getByAltText('Your photo preview')).toHaveJSProperty('naturalWidth', 720)
  await dialog.locator('form').evaluate(form => {
    form.requestSubmit()
    form.requestSubmit()
  })
  const retry = dialog.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeEnabled()
  await expect(caption).toHaveValue('a'.repeat(127) + '🐈‍⬛')
  await expect(dialog.getByRole('img', { name: '1 out of 5 🛋' })).toBeVisible()
  await expect(dialog.getByAltText('Your photo preview')).toBeVisible()
  expect(await page.evaluate(() => (window as any).__signupWidgets.length)).toBe(2)
  await retry.click()
  await expect(dialog.getByText(/Your photo is pending review/)).toBeFocused()
  expect(statuses).toEqual([503, 201])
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
  const submit = dialog.getByRole('button', { name: 'Submit for review' })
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
  await page.goto('/flatspace/')
  const opener = page.getByRole('button', { name: 'Post a photo' })
  await opener.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/couch_time.webp')
  await dialog.getByRole('textbox', { name: 'Caption' }).fill('Pause here')
  await dialog.getByRole('radio', { name: '5 out of 5' }).check()
  const pending = page.waitForRequest('**/api/flatspace/submissions')
  await dialog.getByRole('button', { name: 'Submit for review' }).click()
  const submission = await pending
  await expect(dialog.getByRole('button', { name: 'Submitting…' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
  await opener.click()
  expect(await submission.response()).toBeNull()
  await expect(dialog.getByRole('textbox', { name: 'Caption' })).toHaveValue('')
  await expect(dialog.getByAltText('Your photo preview')).toHaveCount(0)
  await expect(dialog.getByRole('radio', { name: '5 out of 5' })).not.toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Submit for review' })).toBeEnabled()
})

test('the mock keeps a validated submission pending and out of both feeds', async ({ request }) => {
  const feed = '/api/flatspace/posts'
  const original = (await (await request.get(feed)).json()).posts
  expect(original.map((post: any) => post.score)).toEqual([4, 5, 5])
  const image = readFileSync('app/assets/flatspace/couch_time.webp')
  const grant = { contentType: 'image/webp', bytes: image.length, turnstileToken: testToken }
  const authorize = (data: object) => request.post('/api/flatspace/uploads', { data })
  expect((await authorize({ ...grant, turnstileToken: 'invalid' })).status()).toBe(403)
  expect((await authorize({ ...grant, bytes: 2 * 1024 * 1024 + 1 })).status()).toBe(413)
  expect((await authorize({ ...grant, contentType: 'text/plain' })).status()).toBe(400)
  const { uploadId, uploadUrl } = await (await authorize(grant)).json()
  const put = (data: Buffer) => request.put(uploadUrl, { data, headers: { 'content-type': grant.contentType } })
  const entry = { uploadId, caption: '🐈‍⬛'.repeat(128), score: 1, iconId: 'couch' }
  const finish = (data: object) => request.post('/api/flatspace/submissions', { data })
  expect((await finish(entry)).status()).toBe(409)
  expect((await put(image.subarray(0, 16))).status()).toBe(400)
  expect((await put(Buffer.alloc(image.length))).status()).toBe(415)
  expect((await put(image)).status()).toBe(204)
  expect((await put(image)).status()).toBe(409)
  for (const invalid of [
    { caption: '  ' }, { caption: entry.caption + '!' }, { iconId: 'christmas-tree' },
    { iconId: 'abc' }, { iconId: '1' }, { iconId: '' }, { iconId: '🍟🍟' }, { iconId: '🐕hello' },
    { score: 0 }, { score: 1.5 }, { score: 6 }, { status: 'published' },
  ]) {
    expect((await finish({ ...entry, ...invalid })).status()).toBe(400)
  }
  const receipt = await finish(entry)
  expect(receipt.status()).toBe(201)
  expect(await receipt.json()).toEqual({ status: 'pending' })
  expect((await finish(entry)).status()).toBe(409)
  expect((await (await request.get(feed)).json()).posts).toEqual(original)
  expect((await (await request.get(feed + '?limit=5')).json()).posts).toEqual(original)
})

test('a failed PUT stops submission and preserves the landing form for retry', async ({ page }) => {
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' && request.url().includes('/api/flatspace/')) writes.push(request.method())
  })
  await page.route('**/api/flatspace/uploads/*', route => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto('/?commerce=sold-out')
  await page.getByLabel('Email address').fill('reader@example.com')
  await page.getByRole('button', { name: 'Post a photo' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/couch_time.webp')
  await dialog.getByRole('textbox', { name: 'Caption' }).fill('still here')
  await dialog.getByRole('radio', { name: '3 out of 5' }).check()
  await expect(dialog.getByAltText('Your photo preview')).toHaveJSProperty('naturalWidth', 720)
  await dialog.getByRole('button', { name: 'Submit for review' }).click()
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeEnabled()
  expect(writes).toEqual(['POST', 'PUT'])
  await expect(dialog.getByRole('textbox', { name: 'Caption' })).toHaveValue('still here')
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.getByText(/Your photo is pending review/)).toBeFocused()
  expect(writes).toEqual(['POST', 'PUT', 'POST', 'PUT', 'POST'])
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByLabel('Email address')).toHaveValue('reader@example.com')
})

test('custom emoji carry through the preview, score buttons and submission', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 850 })
  await page.goto('/flatspace/')
  await page.getByRole('button', { name: 'Post a photo' }).first().click()
  const dialog = page.getByRole('dialog')
  const custom = dialog.getByRole('textbox', { name: 'Custom emoji' })
  const score = dialog.getByRole('radio', { name: '4 out of 5' })
  const submit = dialog.getByRole('button', { name: 'Submit for review' })
  await dialog.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/couch_time.webp')
  await dialog.getByRole('textbox', { name: 'Caption' }).fill('Houston, we have a couch.')
  await score.check()
  await custom.fill('🌍🌍')
  await submit.click()
  await expect(custom).toBeFocused()
  await expect(dialog.getByText('Enter one emoji or pick an icon.')).toBeVisible()
  const astronaut = '👩🏽‍🚀'
  for (const emoji of ['1️⃣', '❤️', '🐈‍⬛', astronaut]) {
    await custom.fill(emoji)
    await expect(score).toBeChecked()
    await expect(dialog.getByRole('img', { name: '4 out of 5 ' + emoji })).toHaveText(emoji.repeat(4))
    await expect(dialog.locator('.scores .rating')).toHaveText(Array(5).fill(emoji))
  }
  await dialog.getByRole('radio', { name: '🐕' }).check()
  await expect(dialog.getByRole('img', { name: '4 out of 5 🐕' })).toBeVisible()
  await custom.click()
  await expect(dialog.getByRole('img', { name: '4 out of 5 ' + astronaut })).toBeVisible()
  await page.screenshot({ path: info.outputPath('custom-emoji.png') })
  const request = page.waitForRequest('**/api/flatspace/submissions')
  await submit.click()
  expect((await request).postDataJSON()).toMatchObject({ iconId: astronaut, score: 4 })
  await expect(dialog.getByText(/Your photo is pending review/)).toBeFocused()
})
