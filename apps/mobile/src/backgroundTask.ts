import { requireOptionalNativeModule } from 'expo'

/** `modules/background-task`, iOS only: the grace iOS gives an app that has left the screen. */
interface BackgroundTaskModule {
  begin(): void
  end(): void
  /** What is left of it in milliseconds, or null while iOS sets no limit, as in front. */
  remainingMs(): Promise<number | null>
}

export const BackgroundTask = requireOptionalNativeModule<BackgroundTaskModule>('BackgroundTask')
