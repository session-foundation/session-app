import { Portal, YStack } from 'tamagui'

import { ModalStackHost } from './ModalStackHost'
import type { ModalStackRootProps } from './ModalStackRoot.types'
import { useModalCover } from './ModalsProvider'

export type { ModalStackRootProps }

/** Above the toasts, which are above react-native-web's modals at 9999. */
const COVER_LAYER = 10_001

/**
 * The app with whatever `ModalStackProvider` holds drawn over it, and a `ModalCover` over that.
 * See `ModalStackRoot.native.tsx` for why phones differ.
 */
export function ModalStackRoot({ children, ...host }: ModalStackRootProps) {
  const cover = useModalCover()
  return (
    <>
      {children}
      <ModalStackHost {...host} />
      {cover === null ? null : (
        <Portal>
          <YStack
            position="fixed"
            top={0}
            right={0}
            bottom={0}
            left={0}
            zIndex={COVER_LAYER}
            // The portal's host lets presses through; the cover takes them all.
            pointerEvents="auto"
          >
            {cover}
          </YStack>
        </Portal>
      )}
    </>
  )
}
