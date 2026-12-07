// The two long-lived secrets of the engine: the owner id it files everything under, and
// the vault key that seals saved logins and cards. Both are made once and kept in
// <dataDir>/identity.json. The vault key is sealed with Electron's safeStorage when the
// caller supplies it; losing the key means losing sealed vault entries, so it never rotates.
import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface SecretBox {
  seal(plain: string): string
  open(sealed: string): string
}

export interface Identity {
  ownerId: string
  /** 32 random bytes, base64 (the format the engine's credential store requires). */
  vaultKey: string
}

interface File {
  ownerId: string
  vaultKey: string
  sealed: boolean
}

export async function loadIdentity(dataDir: string, box?: SecretBox): Promise<Identity> {
  const file = path.join(dataDir, 'identity.json')
  let saved: File | undefined
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8')) as File
  } catch {
    saved = undefined
  }
  if (saved?.ownerId && saved.vaultKey) {
    if (saved.sealed && !box) throw new Error('The Operator’s vault key is sealed and this build cannot open it.')
    return { ownerId: saved.ownerId, vaultKey: saved.sealed ? box!.open(saved.vaultKey) : saved.vaultKey }
  }
  const identity: Identity = { ownerId: randomUUID(), vaultKey: randomBytes(32).toString('base64') }
  const next: File = { ownerId: identity.ownerId, vaultKey: box ? box.seal(identity.vaultKey) : identity.vaultKey, sealed: !!box }
  fs.mkdirSync(dataDir, { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600 })
  fs.renameSync(temporary, file)
  return identity
}
