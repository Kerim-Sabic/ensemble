import { safeStorage } from 'electron'

/** True when this computer can seal something for this person alone. A Linux without a keyring would only pretend to. */
export function canSeal(): boolean {
  try {
    return safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  } catch {
    return false
  }
}
