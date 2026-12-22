import { expect, test } from '@playwright/test'
import { EMULATORS, ensureOwnerAccount, NEEDS_EMULATORS } from './emulatorApi'

/**
 * Signing in through the real button and popup. The other specs start from a stored session
 * (`signInAsOwner`). The popup loads Google's script, so this test needs the internet too.
 */
test('the Google button signs the owner in and opens home', async ({ page, request }) => {
  test.skip(!EMULATORS, NEEDS_EMULATORS)
  await ensureOwnerAccount(request, 'test-owner')
  await page.goto('/')
  const popupPromise = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'الدخول بحساب جوجل' }).click()
  const popup = await popupPromise
  // The widget wires its click handlers when the page has parsed; clicking earlier does nothing.
  await popup.waitForLoadState('domcontentloaded')
  await popup.getByText('test-owner').first().click()
  await expect(page.getByRole('link', { name: 'استلام طلبية جديدة' })).toBeVisible({
    timeout: 20_000,
  })
})
