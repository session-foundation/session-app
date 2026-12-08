import { expect, test } from '@playwright/test'
import { tr } from '@session/localization'
import { ELEMENT } from '@session/test-ids'

import { DesktopApp } from '../harness/DesktopApp'

const LIST = ELEMENT.conversationList
const MENU = ELEMENT.contextMenu
/** Several conversations, so a pin has somewhere to move a row from. */
const TRANSCRIPTS = { env: { EXPO_PUBLIC_SESSION_FAKE_FIXTURE: 'transcripts' } }

/**
 * Launched directly rather than through `sessionTest`, because a right-click and the keys that
 * open a menu are reached through Playwright, which `ISessionApp` does not offer.
 */
test('opens a conversation’s menu on a right-click, and pins and unpins it @desktop @medium-risk', async () => {
  const app = await DesktopApp.launch('alice', TRANSCRIPTS)
  try {
    await app.waitForVisible(LIST.screen)
    const second = app.locator(LIST.row(1))
    const name = await second.getByTestId(LIST.rowName).innerText()

    await second.click({ button: 'right' })
    const menu = app.locator(MENU.menu)
    await expect(menu).toBeVisible()
    await expect(menu).toHaveAttribute('aria-label', name)
    await expect(app.locator(MENU.item('pin'))).toHaveText(tr('pin'))

    await app.locator(MENU.item('pin')).click()
    await expect(menu).toHaveCount(0)
    // A pin goes to the top.
    const first = app.locator(LIST.row(0))
    await expect(first.getByTestId(LIST.rowName)).toHaveText(name)
    await expect(first.getByTestId(LIST.rowPinned)).toBeVisible()

    await first.click({ button: 'right' })
    await expect(app.locator(MENU.item('pin'))).toHaveText(tr('pinUnpin'))
    await app.locator(MENU.item('pin')).click()
    await expect(app.locator(LIST.rowPinned)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('marks a conversation unread and read from its menu @desktop @medium-risk', async () => {
  const app = await DesktopApp.launch('alice', TRANSCRIPTS)
  try {
    await app.waitForVisible(LIST.screen)
    const row = app.locator(LIST.row(0))
    await row.click({ button: 'right' })
    // Whichever the row is not: read the row first, from the menu, if it is unread.
    if ((await app.locator(MENU.item('markRead')).count()) > 0) {
      await app.locator(MENU.item('markRead')).click()
      await row.click({ button: 'right' })
    }
    await app.locator(MENU.item('markUnread')).click()
    await expect(row.getByTestId(LIST.rowMarkedUnread)).toBeVisible()

    await row.click({ button: 'right' })
    await expect(app.locator(MENU.item('markUnread'))).toHaveCount(0)
    await app.locator(MENU.item('markRead')).click()
    await expect(row.getByTestId(LIST.rowMarkedUnread)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('deletes a conversation after asking, and keeps it when the ask is cancelled @desktop @medium-risk', async () => {
  const app = await DesktopApp.launch('alice', TRANSCRIPTS)
  try {
    await app.waitForVisible(LIST.screen)
    const row = app.locator(LIST.row(0))
    const name = await row.getByTestId(LIST.rowName).innerText()
    const names = app.locator(LIST.rowName)

    await row.click({ button: 'right' })
    await app.locator(MENU.item('delete')).click()
    const dialog = app.locator(LIST.deleteDialog)
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(name)
    await app.locator(LIST.deleteCancel).click()
    await expect(dialog).toHaveCount(0)
    await expect(names.filter({ hasText: name })).toHaveCount(1)

    await row.click({ button: 'right' })
    await app.locator(MENU.item('delete')).click()
    await app.locator(LIST.deleteConfirm).click()
    await expect(names.filter({ hasText: name })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('reaches the rows from the keyboard: Enter opens one, Shift+F10 its menu @desktop @medium-risk', async () => {
  const app = await DesktopApp.launch('alice', TRANSCRIPTS)
  try {
    await app.waitForVisible(LIST.screen)
    const first = app.locator(LIST.row(0))
    await first.focus()
    await expect(first).toBeFocused()
    await app.page.keyboard.press('ArrowDown')
    await expect(app.locator(LIST.row(1))).toBeFocused()
    await app.page.keyboard.press('ArrowUp')

    await app.page.keyboard.press('Shift+F10')
    await expect(app.locator(MENU.menu)).toBeVisible()
    await app.page.keyboard.press('Escape')
    await expect(app.locator(MENU.menu)).toHaveCount(0)
    await expect(first).toBeFocused()

    await app.page.keyboard.press('Enter')
    await expect(app.locator(ELEMENT.conversation.screen)).toBeVisible()
  } finally {
    await app.close()
  }
})
