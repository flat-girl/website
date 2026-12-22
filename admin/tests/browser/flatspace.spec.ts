import { expect, test, type Page } from '@playwright/test'
import { base } from '../../shared/flatspace'
import { demoQueue } from '../../server/dev/demo'
import { demoMetrics } from '../../shared/demo'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const environment = (page: Page) => page.getByRole('combobox', { name: 'Environment' })
const field = (page: Page) => page.getByLabel('Caption', { exact: true })

async function fixtures(page: Page) {
  const respond = demoQueue()
  const metrics: string[] = []
  const state = { metrics, requests: 0, failPreview: false, dropSave: false, interrupted: false, failList: false, patches: 0, deletes: 0, lists: 0 }
  await page.route('**/api/metrics?*', route => {
    const env = new URL(route.request().url()).searchParams.get('environment')!
    metrics.push(env)
    return route.fulfill({ json: demoMetrics(env) })
  })
  await page.route('**/api/flatspace-admin/**', async route => {
    state.requests++
    const req = route.request()
    const url = new URL(req.url())
    const [, id, preview] = url.pathname.slice(base.length).split('/')
    const method = req.method()
    const status = url.searchParams.get('status') as 'pending' | 'accepted' | 'declined'
    if (status) {
      state.lists++
      if (state.failList) return route.fulfill({ status: 503 })
    }
    if (preview && state.failPreview) return route.fulfill({ status: 503 })
    if (method === 'DELETE') {
      state.deletes++
      if (state.interrupted) return route.fulfill({ status: 503 })
    }
    if (method === 'PATCH') state.patches++
    const res = await respond(status ? { method: 'GET', status }
      : method === 'GET' ? { method: 'GET', id: id!, preview: !!preview }
      : { method: method as 'PATCH' | 'DELETE', id: id!, changes: req.postDataJSON() })
    if (method === 'PATCH' && state.dropSave) return route.fulfill({ status: 503 })
    if (method === 'GET' && !preview && id && state.interrupted && state.deletes > 0) {
      return route.fulfill({ json: { ...await res.json(), deleting: true } })
    }
    return route.fulfill({ status: res.status, contentType: res.headers.get('content-type') ?? undefined,
      body: Buffer.from(await res.arrayBuffer()) })
  })
  return state
}

async function openBeta(page: Page) {
  await page.goto('/flatspace/')
  await environment(page).selectOption('beta')
}

test('one environment across pages, guarded changes and no beta access from Production', async ({ page }) => {
  const state = await fixtures(page)
  const unavailable = page.getByText('Production moderation is unavailable.', { exact: false })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('Viewing')
  await page.getByRole('link', { name: 'Flatspace' }).click()
  await expect(unavailable).toBeVisible()
  await expect(environment(page)).toHaveValue('production')
  expect(state.requests).toBe(0)

  await environment(page).selectOption('beta')
  await expect(button(page, 'Accept')).toBeEnabled()
  await field(page).fill('Beta draft')
  await environment(page).selectOption('production')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(environment(page)).toHaveValue('beta')
  await dialog.getByText('Cancel').click()
  await expect(field(page)).toHaveValue('Beta draft')

  await environment(page).selectOption('production')
  await dialog.getByText('Save', { exact: true }).click()
  await expect(unavailable).toBeVisible()
  await expect(environment(page)).toHaveValue('production')
  await expect(field(page)).toHaveCount(0)
  expect(state.patches).toBe(1)
  expect(state.metrics).toEqual(['production'])

  await environment(page).selectOption('beta')
  await expect(field(page)).toHaveValue('Beta draft')
  await field(page).fill('Discard this')
  await environment(page).selectOption('production')
  await dialog.getByText('Discard').click()
  await expect(unavailable).toBeVisible()
  const requests = state.requests
  await page.reload()
  await expect(unavailable).toBeVisible()
  expect(state.requests).toBe(requests)
  await environment(page).selectOption('beta')
  await expect(field(page)).toHaveValue('Beta draft')
  expect(state.patches).toBe(1)
  await page.getByRole('link', { name: 'Analytics' }).click()
  await expect(environment(page)).toHaveValue('beta')
  await expect(page.getByRole('status')).toContainText('Viewing')
  expect(state.metrics).toEqual(['production', 'beta'])
  await page.reload()
  await expect(page.getByRole('status')).toContainText('Viewing')
  expect(state.metrics).toEqual(['production', 'beta', 'beta'])
})

test('separate page, isolated analytics state, caption validation, privacy and unsaved changes', async ({ page }) => {
  const state = await fixtures(page)
  await page.goto('/')
  await button(page, 'Week').click()
  await page.getByLabel('Environment').selectOption('beta')
  expect(state.lists).toBe(0)
  await page.getByRole('link', { name: 'Flatspace' }).click()
  await expect(page).toHaveURL(/\/flatspace\/$/)
  await expect(button(page, 'Accept')).toBeEnabled()
  await page.screenshot({ path: 'test-results/flatspace-desktop.png', fullPage: true })
  await expect(page.getByText('192.0.2.1')).toBeHidden()
  await page.getByText('Private details').click()
  await expect(page.getByText('192.0.2.1')).toBeVisible()
  await field(page).fill('👩🏽‍🚀'.repeat(129))
  await expect(button(page, 'Save and accept')).toBeDisabled()
  await field(page).fill('👩🏽‍🚀'.repeat(128))
  await expect(button(page, 'Save and accept')).toBeEnabled()
  await field(page).fill('   ')
  await expect(button(page, 'Save changes')).toBeDisabled()
  await field(page).fill('<b>Still plain text</b>')
  await expect(page.locator('figcaption')).toContainText('<b>Still plain text</b>')
  await page.getByRole('link', { name: 'Analytics' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(field(page)).toHaveValue('<b>Still plain text</b>')
  await page.locator('[data-post]').nth(1).click()
  await page.getByRole('dialog').getByText('Save', { exact: true }).click()
  await expect(field(page)).toHaveValue('Queen ready for the holidays')
  await expect(page.getByText('192.0.2.1')).toHaveCount(0)
  expect(state.patches).toBe(1)
  await page.goBack()
  await expect(page.getByLabel('Environment')).toHaveValue('beta')
  await expect(page.getByRole('heading', { name: 'Daily activity' })).toBeVisible()
  await page.goForward()
  await expect(field(page)).toHaveValue('<b>Still plain text</b>')
  await page.reload()
  await expect(button(page, 'Accept')).toBeEnabled()
})

test('review, priority preview, automatic order and a lost response', async ({ page }) => {
  const state = await fixtures(page)
  state.failPreview = true
  await openBeta(page)
  await expect(button(page, 'Retry photo')).toBeVisible()
  await expect(button(page, 'Accept')).toBeDisabled()
  state.failPreview = false
  await button(page, 'Retry photo').click()
  await expect(button(page, 'Accept')).toBeEnabled()
  await button(page, 'Accepted').click()
  await page.locator('[data-post]').last().click()
  await page.getByLabel('Manual priority').fill('1')
  await expect(page.locator('[data-post]').first()).toContainText('Queen ready')
  await expect(page.getByText(/Preview · #1/)).toBeVisible()
  expect(state.patches).toBe(0)
  await button(page, 'Save changes').click()
  await expect(page.getByText('Changes saved.')).toBeVisible()
  await button(page, 'Return to upload order').click()
  await expect(page.locator('[data-post]').first()).toContainText("She's part")
  await button(page, 'Save changes').click()
  await expect(button(page, 'Save changes')).toHaveCount(0)
  state.dropSave = true
  await field(page).fill('Written once')
  await button(page, 'Save changes').click()
  await expect(page.getByRole('alert')).toContainText('latest saved details')
  await expect(field(page)).toHaveValue('Written once')
  await expect(button(page, 'Save changes')).toHaveCount(0)
  expect(state.patches).toBe(3)
  state.failList = true
  await button(page, 'Refresh').click()
  await expect(page.getByRole('alert')).toContainText('previous list')
  await expect(page.locator('[data-post]').first()).toBeDisabled()
  state.failList = false
  await button(page, 'Retry').click()
  await expect(field(page)).toBeVisible()
})

test('phone list and review, keyboard cancellation and interrupted permanent deletion', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  const state = await fixtures(page)
  await openBeta(page)
  await button(page, 'Declined').click()
  const row = page.locator('[data-post]').first()
  await row.click()
  await expect(button(page, 'Back to queue')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(button(page, 'Restore for review')).toBeVisible()
  await page.screenshot({ path: 'test-results/flatspace-phone.png', fullPage: true })
  await button(page, 'Back to queue').click()
  await expect(row).toBeFocused()
  await page.keyboard.press('Enter')
  await button(page, 'Delete permanently').click()
  await expect(button(page, 'Cancel')).toBeFocused()
  await page.keyboard.press('Escape')
  expect(state.deletes).toBe(0)
  await button(page, 'Delete permanently').click()
  state.interrupted = true
  await page.getByRole('dialog').getByText('Delete permanently').click()
  await expect(button(page, 'Retry permanent deletion')).toBeVisible()
  await expect(button(page, 'Restore for review')).toHaveCount(0)
  await button(page, 'Retry permanent deletion').click()
  // The row stays marked deleting until the retry succeeds.
  await page.route('**/api/flatspace-admin/**', async route => {
    if (route.request().method() === 'DELETE') state.interrupted = false
    await route.fallback()
  })
  await page.getByRole('dialog').getByText('Delete permanently').click()
  await expect(page.getByText('No declined posts.')).toBeVisible()
  expect(state.deletes).toBe(2)
})

test('a stale acceptance stops for review and keeps the unsaved caption', async ({ page }) => {
  const state = await fixtures(page)
  await openBeta(page)
  await expect(button(page, 'Accept')).toBeEnabled()
  const id = await page.locator('[data-post]').first().getAttribute('data-post')
  await field(page).fill('Local change')
  await page.route('**' + base + '/' + id, route => route.fulfill({ json: {
    workspace: 'beta', id, status: 'pending', iconId: 'dog', score: 4, caption: 'Edited elsewhere',
    createdAt: '2026-12-21T12:00:00.000Z', updatedAt: '2026-12-21T12:10:00.000Z', submittedIp: '192.0.2.1',
  } }))
  await button(page, 'Save and accept').click()
  await expect(page.getByRole('alert')).toContainText('Edited elsewhere')
  await expect(field(page)).toHaveValue('Local change')
  expect(state.patches).toBe(0)
  await button(page, 'Discard').click()
  await expect(field(page)).toHaveValue('Edited elsewhere')
})

test('changing queues cancels late details and never displays a mismatched workspace', async ({ page }) => {
  await fixtures(page)
  await openBeta(page)
  await expect(button(page, 'Accept')).toBeEnabled()
  const id = await page.locator('[data-post]').nth(1).getAttribute('data-post')
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  await page.route('**' + base + '/' + id, async route => { await wait; await route.fallback() })
  await page.locator('[data-post]').nth(1).click()
  await expect(page.getByText('Opening submission…')).toBeVisible()
  await button(page, 'Declined').click()
  await expect(button(page, 'Restore for review')).toBeVisible()
  release()
  await expect(page.locator('figcaption')).toContainText('Black cat approved')
  await page.route('**' + base + '?status=accepted', route => route.fulfill({ json: { workspace: 'production', submissions: [] } }))
  await button(page, 'Accepted').click()
  await expect(page.getByRole('alert')).toContainText('Could not reach')
  await expect(page.locator('[data-post]')).toHaveCount(0)
})
