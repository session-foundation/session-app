import type { Haptics } from '@session/ui'
import {
  AndroidHaptics,
  ImpactFeedbackStyle,
  impactAsync,
  performAndroidHapticsAsync,
} from 'expo-haptics'
import { Platform } from 'react-native'

export const mobileHaptics: Haptics = {
  /** A light impact, the weight both platforms' own swipe actions tap with. */
  threshold: () => {
    void impactAsync(ImpactFeedbackStyle.Light)
  },
  /** Android's own long-press feedback; on iOS the impact its context menus open with. */
  longPress: () => {
    if (Platform.OS === 'android') void performAndroidHapticsAsync(AndroidHaptics.Long_Press)
    else void impactAsync(ImpactFeedbackStyle.Medium)
  },
}
