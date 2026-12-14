/**
 * How the database key is kept while no app password is set, which decides what the app password
 * page says it adds:
 * - `unsealed`: in a file anything that reads this computer's files can read (Linux with no
 *   keyring);
 * - `keychain`: sealed by a keychain that asks before another app reads it (macOS);
 * - `filesOnly`: sealed by a keychain any program running as the user can read (Windows' DPAPI,
 *   Linux's secret service), which only stops a copy of the files.
 *
 * Here rather than beside the port because desktop main answers with it, and main cannot import
 * the app package.
 */
export type DatabaseKeyStorage = 'unsealed' | 'keychain' | 'filesOnly'

export interface AppPasswordStatus {
  set: boolean
  /** Read again after a removal, which seals a new key. */
  keyStorage: DatabaseKeyStorage
}
