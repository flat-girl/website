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
  await expect(dialog.locator('img')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(post).toBeFocused()
  await expect(email).toHaveValue('reader@example.com')
})
