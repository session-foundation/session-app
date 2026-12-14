import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { _electron, expect, test, type Page } from '@playwright/test'
import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'

import { FAKE_LAUNCH_ENV } from '../harness/fakeEnv'

const repoRoot = join(import.meta.dirname, '../../..')

/** A throwaway password: the fake's database, and nobody's account. */
const PASSWORD = 'correct horse 42'

/**
 * Alice on the fake, keeping a database key in `dataDir` as the real bridge does, and standing in
 * for the database's key so a password set in one launch locks the next. The keychain is
 * Chromium's stand-in, so nothing here reaches the real one.
 */
function launch(dataDir: string) {
  return _electron.launch({
    args: [
      join(repoRoot, 'apps/desktop/out/main/index.js'),
      `--user-data-dir=${dataDir}`,
      '--password-store=basic',
      '--use-mock-keychain',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
    ],
    env: {
      ...process.env,
      ...FAKE_LAUNCH_ENV,
      EXPO_PUBLIC_SESSION_FAKE_KEY_CUSTODY: '1',
      EXPO_PUBLIC_SESSION_NETID: '',
      SESSION_IDENTITY: 'alice',
      SESSION_DATA_DIR: dataDir,
    },
  })
}

async function unlockWith(page: Page, password: string): Promise<void> {
  const field = page.getByTestId(ELEMENT.unlock.input).first()
  await field.fill(password)
  await page.getByTestId(ELEMENT.unlock.submit).first().click()
}

/**
 * The desktop app password: set from Settings with the app staying open, asked for on the next
 * launch before anything else, and -- forgotten -- given up with Clear Device after three tries.
 */
test('a password set in Settings locks the next launch, and three wrong tries offer Clear @desktop', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'session-app-password-'))
  const networkDir = join(dataDir, 'mainnet')

  const first = await launch(dataDir)
  try {
    const page = await first.firstWindow()
    await page.getByTestId(ELEMENT.conversationList.screen).first().waitFor({ timeout: 25_000 })
    await page.getByTestId(ELEMENT.rail.settings).first().click()
    await page.getByTestId(ELEMENT.settings.row('privacy')).first().click()
    await page.getByTestId(ELEMENT.appPassword.set).first().click()

    // Refused before anything closes: the confirmation differs.
    await page.getByTestId(ELEMENT.appPassword.field(0)).first().fill(PASSWORD)
    await page.getByTestId(ELEMENT.appPassword.field(1)).first().fill(`${PASSWORD}!`)
    await page.getByTestId(ELEMENT.appPassword.submit).first().click()
    await expect(page.getByTestId(ELEMENT.appPassword.error(1)).first()).toHaveText(
      tr('passwordErrorMatch'),
    )

    await page.getByTestId(ELEMENT.appPassword.field(1)).first().fill(PASSWORD)
    await page.getByTestId(ELEMENT.appPassword.submit).first().click()
    await expect(page.getByTestId(ELEMENT.toast.item).first()).toHaveText(
      tr('passwordSetDescriptionToast'),
    )
    // Back on Privacy, which now offers to change or remove it; and the sealed key is gone.
    await expect(page.getByTestId(ELEMENT.appPassword.change).first()).toBeVisible()
    await expect(page.getByTestId(ELEMENT.appPassword.remove).first()).toBeVisible()
    expect(existsSync(join(networkDir, 'db-key.bin'))).toBe(false)
    // The app carried on: the database was reopened behind the same window.
    await page.getByTestId(ELEMENT.settings.modalClose).first().click()
    await expect(page.getByTestId(ELEMENT.conversationList.screen).first()).toBeVisible()
  } finally {
    await first.close()
  }

  const second = await launch(dataDir)
  try {
    const page = await second.firstWindow()
    await expect(page.getByTestId(ELEMENT.unlock.screen).first()).toBeVisible({ timeout: 25_000 })
    await unlockWith(page, 'not it')
    await expect(page.getByTestId(ELEMENT.unlock.error).first()).toHaveText(tr('passwordIncorrect'))
    await expect(page.getByTestId(ELEMENT.unlock.clear)).toHaveCount(0)
    await unlockWith(page, PASSWORD)
    await expect(page.getByTestId(ELEMENT.conversationList.screen).first()).toBeVisible({
      timeout: 25_000,
    })

    // The recovery password asks for the password first, as legacy desktop's does.
    await page.getByTestId(ELEMENT.rail.settings).first().click()
    await page.getByTestId(ELEMENT.settings.row('recovery-password')).first().click()
    const asked = page.getByTestId(ELEMENT.ownerCheck.password).first()
    await asked.fill('not it')
    await asked.press('Enter')
    await expect(page.getByTestId(ELEMENT.ownerCheck.error).first()).toHaveText(
      tr('passwordIncorrect'),
    )
    await expect(page.getByTestId(ELEMENT.recoveryPassword.words)).toHaveCount(0)
    await asked.fill(PASSWORD)
    await page.getByTestId(ELEMENT.ownerCheck.done).first().click()
    await expect(page.getByTestId(ELEMENT.recoveryPassword.words).first()).toBeVisible()
  } finally {
    await second.close()
  }

  const third = await launch(dataDir)
  try {
    const page = await third.firstWindow()
    await expect(page.getByTestId(ELEMENT.unlock.screen).first()).toBeVisible({ timeout: 25_000 })
    for (const wrong of ['one', 'two', 'three']) {
      await unlockWith(page, wrong)
      await expect(page.getByTestId(ELEMENT.unlock.error).first()).toBeVisible()
    }
    await page.getByTestId(ELEMENT.unlock.clear).first().click()
    await page.getByTestId(ELEMENT.unlock.confirmClearButton).first().click()
    // The database went with its password: a new key, and onboarding, with no restart.
    await expect(page.getByTestId(ELEMENT.onboarding.createAccount).first()).toBeVisible({
      timeout: 25_000,
    })
    expect(existsSync(join(networkDir, 'db-password'))).toBe(false)
    expect(existsSync(join(networkDir, 'db-key.bin'))).toBe(true)
  } finally {
    await third.close()
  }
})
