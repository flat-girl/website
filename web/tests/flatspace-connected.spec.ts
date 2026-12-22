import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { test } from './image-fixture'

const html = readFileSync('.output/public/index.html', 'utf8')
test.skip(html.includes('flatspaceTarget:"mock"'), 'Connected builds only')

test('generated pages read live data after mount and submit a prepared photo once', async ({ page }) => {
  const readOnly = html.includes('flatspaceTarget:"production-preview"')
  const calls: string[] = []
  expect(html).not.toContain('Black cat approved')
  const picture = '/api/flatspace/images/2cb88635-5122-4a2d-9a1d-31064043c30d'
  await page.route('**/api/flatspace/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === picture) return route.fulfill({ path: 'app/assets/flatspace/couch_time.webp' })
    calls.push(new URL(request.url()).search || request.method())
    if (path.endsWith('/posts')) return route.fulfill({ json: { posts: [{ picture, caption: 'Actual wall entry', iconId: 'dog', score: 2 }] } })
    expect(request.method()).toBe('POST')
    expect(path).toBe('/api/flatspace/submissions')
    expect(request.headers()['content-type']).toContain('multipart/form-data')
    return route.fulfill({ status: 201, json: { status: 'pending' } })
  })
  await page.goto('/')
  await expect(page.getByText('Actual wall entry')).toBeVisible()
  await page.getByRole('link', { name: 'Visit Flatspace' }).click()
  await expect(page.locator('#wall')).toContainText('Actual wall entry')
  expect(calls).toEqual(['?limit=5', 'GET'])
  if (readOnly) {
    await expect(page.getByText('Production preview · read only')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Post a photo' })).toHaveCount(0)
    return
  }
  await page.getByRole('button', { name: 'Post a photo' }).first().click()
  await page.getByLabel('Choose a photo').setInputFiles('app/assets/flatspace/couch_time.webp')
  await page.getByRole('textbox', { name: 'Caption' }).fill('Still on the couch.')
  await page.getByRole('radio', { name: '4 out of 5' }).check()
  await page.getByRole('button', { name: 'Submit for review' }).click()
  await expect(page.getByText(/Your photo is pending review/)).toBeVisible()
  expect(calls).toEqual(['?limit=5', 'GET', 'POST'])
})
