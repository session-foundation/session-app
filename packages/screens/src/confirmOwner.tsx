import { appLog, requirePorts, type AppPasswordPort } from '@session/app'
import { PENDING_COPY, tr } from '@session/localization'
import { useAppLock } from '@session/state'
import { ELEMENT } from '@session/test-ids'
import { Button, Text, useModals, useToast, YStack, type Modals, type Toasts } from '@session/ui'
import { useCallback, useEffect, useSyncExternalStore } from 'react'

import { failureCopy } from './appLock/failureCopy'
import { PasswordField } from './appPassword/PasswordField'

const ID = ELEMENT.ownerCheck

/** What is about to happen, which the phones' system prompt names. */
type OwnerCheckReason = 'recoveryPassword' | 'turnOffAppLock'

const PROMPT_REASONS: Record<OwnerCheckReason, string> = {
  recoveryPassword: PENDING_COPY.authenticateToViewRecoveryPassword,
  turnOffAppLock: PENDING_COPY.authenticateToTurnOffAppLock,
}

/** Resolves true to go ahead. */
export type ConfirmOwner = (reason: OwnerCheckReason) => Promise<boolean>

interface Draft {
  password: string
  error: string | null
  checking: boolean
}

/** The prompt's state, shared by its body and its actions, which the modal draws apart. */
function draftStore() {
  let value: Draft = { password: '', error: null, checking: false }
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next: Partial<Draft>) => {
      value = { ...value, ...next }
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

type DraftStore = ReturnType<typeof draftStore>

function useDraft(store: DraftStore): Draft {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

export interface OwnerPasswordBodyProps {
  password: string
  error: string | null
  checking: boolean
  onChangeText: (password: string) => void
  onSubmit: () => void
  /** Off for the catalog, whose pictures would otherwise depend on where the focus landed. */
  autoFocus?: boolean | undefined
}

/** The password prompt's body: legacy desktop's Enter Password, without its chrome. */
export function OwnerPasswordBody({
  password,
  error,
  checking,
  onChangeText,
  onSubmit,
  autoFocus = true,
}: OwnerPasswordBodyProps) {
  return (
    <YStack gap="$md">
      <Text size="$body" tone="secondary" textAlign="center">
        {tr('enterPasswordDescription')}
      </Text>
      <PasswordField
        value={password}
        onChangeText={onChangeText}
        onSubmit={onSubmit}
        placeholder={tr('passwordEnter')}
        error={error}
        disabled={checking}
        autoFocus={autoFocus}
        reserveErrorSpace={false}
        testID={ID.password}
        revealTestID={ID.reveal}
        errorTestID={ID.error}
      />
    </YStack>
  )
}

function DraftBody({
  store,
  onSubmit,
  onGone,
}: {
  store: DraftStore
  onSubmit: () => void
  /**
   * The modal closed by any route: the scrim, Escape, or a dismissal from elsewhere. The same
   * function on every render, or the effect would call it on a redraw.
   */
  onGone: () => void
}) {
  const draft = useDraft(store)
  useEffect(() => onGone, [onGone])
  return (
    <OwnerPasswordBody
      password={draft.password}
      error={draft.error}
      checking={draft.checking}
      onChangeText={(password) => {
        store.set({ password, error: null })
      }}
      onSubmit={onSubmit}
    />
  )
}

function DraftActions({
  store,
  onDone,
  onCancel,
}: {
  store: DraftStore
  onDone: () => void
  onCancel: () => void
}) {
  const draft = useDraft(store)
  return (
    <>
      <Button variant="ghost" fill borderRadius="$none" testID={ID.cancel} onPress={onCancel}>
        {tr('cancel')}
      </Button>
      <Button
        variant="ghost"
        fill
        borderRadius="$none"
        disabled={draft.checking || draft.password.length === 0}
        testID={ID.done}
        onPress={onDone}
      >
        {tr('done')}
      </Button>
    </>
  )
}

/**
 * Legacy desktop's Enter Password: asked until it is right or the prompt is closed, with no limit
 * on attempts, as legacy has none. Each attempt opens nothing: `check` only tries the key.
 */
function askAppPassword(modals: Modals, port: AppPasswordPort): Promise<boolean> {
  return new Promise((resolve) => {
    const store = draftStore()
    let settled = false
    let id = ''
    const settle = (ok: boolean) => {
      if (settled) return
      settled = true
      modals.dismiss(id)
      resolve(ok)
    }
    const cancel = () => {
      settle(false)
    }
    const submit = () => {
      const { password, checking } = store.get()
      if (checking || password.length === 0) return
      store.set({ checking: true, error: null })
      void port
        .check(password)
        .catch(() => false)
        .then((ok) => {
          if (ok) settle(true)
          else store.set({ checking: false, error: tr('passwordIncorrect') })
        })
    }
    id = modals.present({
      kind: 'alert',
      testID: ID.prompt,
      showClose: false,
      initial: {
        title: tr('passwordEnter'),
        render: () => <DraftBody store={store} onSubmit={submit} onGone={cancel} />,
        footer: () => <DraftActions store={store} onDone={submit} onCancel={cancel} />,
      },
    })
  })
}

/**
 * Asks whoever is at the device to show it is its owner, before a secret is shown or a protection
 * is weakened. Only where the owner set something up to ask with, as on legacy desktop:
 *
 * - **Desktop** asks for the app password, where one is set, as legacy desktop does before the
 *   recovery password.
 * - **The phones** ask for the device's own authentication, where app lock is on: what opens the
 *   app is what opens its secrets. Legacy mobile asks for nothing past the lock, which leaves the
 *   recovery password to anybody handed an unlocked app.
 *
 * Otherwise it goes ahead without asking.
 */
async function confirmOwner(
  { modals, toasts, appLockOn }: { modals: Modals; toasts: Toasts; appLockOn: boolean },
  reason: OwnerCheckReason,
): Promise<boolean> {
  const { appPassword, appLock } = requirePorts()
  if (appPassword !== null) {
    const { set } = await appPassword.status()
    return set ? askAppPassword(modals, appPassword) : true
  }
  if (appLock !== null && appLockOn) {
    const result = await appLock.authenticate(PROMPT_REASONS[reason]).catch(() => null)
    if (result?.outcome === 'unlocked') return true
    if (result?.outcome === 'cancelled') return false
    const failure = result === null ? 'failed' : result.failure
    appLog.warn('owner check', 'the prompt failed', { reason, failure })
    toasts.show(failureCopy(failure, appLock.unlockNames), { id: 'owner-check-failed' })
    return false
  }
  return true
}

/** `confirmOwner`, bound to this screen's modals and toasts and the app lock setting. */
export function useConfirmOwner(): ConfirmOwner {
  const modals = useModals()
  const toasts = useToast()
  const appLockOn = useAppLock().enabled
  return useCallback(
    (reason) => confirmOwner({ modals, toasts, appLockOn }, reason),
    [modals, toasts, appLockOn],
  )
}
