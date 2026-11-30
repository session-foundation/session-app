import type { NotificationsPort } from '@session/app'

/** What each platform's `notificationSettings` gives the notifications port. */
export type NotificationSettings = Pick<
  NotificationsPort,
  | 'soundWhenOpenDefault'
  | 'notificationsAllowed'
  | 'openSettings'
  | 'openChannelSettings'
  | 'backgroundActivity'
  | 'backgroundRefreshOn'
  | 'playSound'
  | 'preview'
  | 'onTap'
  | 'post'
  | 'remove'
  | 'setBadgeCount'
  | 'requestPermission'
>
