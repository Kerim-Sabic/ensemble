// What makes the space private and its writers known. One key per space (it changes when somebody is
// removed), and for every person a pair of keys of their own: what they write is signed, so nobody
// else with access to the remote, not even another member, can write in their name; and a new space
// key can be handed to exactly those who stay. A person's id is the fingerprint of their signing key.
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign, verify } from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

export interface Keys {
  /** Signing and receiving, each public (spki) and private (pkcs8), base64url. */
  sign: string
  signKey: string
  box: string
  boxKey: string
}
const b64 = (b: Buffer): string => b.toString('base64url')
const raw = (s: string): Buffer => Buffer.from(s, 'base64url')

export function newKeys(): Keys {
  const s = generateKeyPairSync('ed25519')
  const x = generateKeyPairSync('x25519')
  return {
    sign: b64(s.publicKey.export({ type: 'spki', format: 'der' })),
    signKey: b64(s.privateKey.export({ type: 'pkcs8', format: 'der' })),
    box: b64(x.publicKey.export({ type: 'spki', format: 'der' })),
    boxKey: b64(x.privateKey.export({ type: 'pkcs8', format: 'der' })),
  }
}
export const personId = (signPublic: string): string => createHash('sha256').update(raw(signPublic)).digest('hex').slice(0, 24)
export const newSpaceKey = (): string => b64(randomBytes(32))
export const sumOf = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

const derive = (secret: Buffer, space: string, what: string): Buffer => Buffer.from(hkdfSync('sha256', secret, Buffer.from(space, 'utf8'), `ensemble-space-v1:${what}`, 32))

function close(key: Buffer, data: Buffer, about: string): Buffer {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  c.setAAD(Buffer.from(about, 'utf8'))
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()])
}
function open(key: Buffer, box: Buffer, about: string): Buffer | null {
  try {
    if (box.length < 28) return null
    const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12))
    d.setAAD(Buffer.from(about, 'utf8'))
    d.setAuthTag(box.subarray(box.length - 16))
    return Buffer.concat([d.update(box.subarray(12, box.length - 16)), d.final()])
  } catch {
    return null
  }
}

/** A finished piece, sealed for everybody in the space. `about` ties it to its writer and its name. */
export const sealBytes = (spaceKey: string, space: string, about: string, data: Buffer): Buffer => close(derive(raw(spaceKey), space, 'piece'), data, about)
export const openBytes = (spaceKey: string, space: string, about: string, box: Buffer): Buffer | null => open(derive(raw(spaceKey), space, 'piece'), box, about)

/** The new key for one person who stays. */
export function boxFor(theirBox: string, space: string, secret: string): string {
  const once = generateKeyPairSync('x25519')
  const shared = diffieHellman({ privateKey: once.privateKey, publicKey: createPublicKey({ key: raw(theirBox), type: 'spki', format: 'der' }) })
  const pub = once.publicKey.export({ type: 'spki', format: 'der' })
  return `${b64(pub)}.${b64(close(derive(shared, space, 'hand'), Buffer.from(secret, 'utf8'), space))}`
}
export function unbox(myKey: string, space: string, box: string): string | null {
  try {
    const [pub, body] = box.split('.')
    const shared = diffieHellman({ privateKey: createPrivateKey({ key: raw(myKey), type: 'pkcs8', format: 'der' }), publicKey: createPublicKey({ key: raw(pub), type: 'spki', format: 'der' }) })
    const out = open(derive(shared, space, 'hand'), raw(body), space)
    return out && /^[A-Za-z0-9_-]{43}$/.test(out.toString('utf8')) ? out.toString('utf8') : null
  } catch {
    return null
  }
}

/** What stands readable on a record: which key, who, the count, and for the one who began it the key change. */
export interface Head {
  v: 1
  e: number
  k: string
  /** Rises with every record: an older one put back is seen as old. */
  n: number
  /** Written instead of a record: the person left, or the space is over. */
  gone?: 'left' | 'ended'
  /** After a removal: the new key for each who stays, by id, and the earlier keys sealed under the new one. */
  hand?: Record<string, string>
  prev?: string
}

export function writeRecord(keys: Keys, space: string, spaceKey: string, head: Omit<Head, 'v' | 'k'>, body: unknown): Buffer {
  const h = Buffer.from(`${JSON.stringify({ v: 1, k: keys.sign, ...head })}\n`, 'utf8')
  const box = body === null ? Buffer.alloc(0) : close(derive(raw(spaceKey), space, 'record'), gzipSync(Buffer.from(JSON.stringify(body), 'utf8')), `${personId(keys.sign)}:${head.n}`)
  const both = Buffer.concat([h, box])
  const mark = sign(null, Buffer.concat([Buffer.from(`${space}\n`, 'utf8'), both]), createPrivateKey({ key: raw(keys.signKey), type: 'pkcs8', format: 'der' }))
  return Buffer.concat([both, mark])
}

/** The readable part, once the signature holds and is really this person's. Null for anything else. */
export function readHead(space: string, person: string, record: Buffer): { head: Head; box: Buffer } | null {
  try {
    const cut = record.indexOf(10)
    if (cut < 2 || cut > 64 * 1024 || record.length < cut + 65) return null
    const head = JSON.parse(record.subarray(0, cut).toString('utf8')) as Head
    if (head?.v !== 1 || typeof head.k !== 'string' || !Number.isInteger(head.e) || !Number.isFinite(head.n) || personId(head.k) !== person) return null
    const both = record.subarray(0, record.length - 64)
    if (!verify(null, Buffer.concat([Buffer.from(`${space}\n`, 'utf8'), both]), createPublicKey({ key: raw(head.k), type: 'spki', format: 'der' }), record.subarray(record.length - 64))) return null
    return { head, box: both.subarray(cut + 1) }
  } catch {
    return null
  }
}

export function readBody<T>(spaceKey: string, space: string, person: string, n: number, box: Buffer, max: number): T | null {
  const got = open(derive(raw(spaceKey), space, 'record'), box, `${person}:${n}`)
  if (!got) return null
  try {
    const v: unknown = JSON.parse(gunzipSync(got, { maxOutputLength: max }).toString('utf8'))
    return v && typeof v === 'object' ? (v as T) : null
  } catch {
    return null
  }
}

export const sealText = (spaceKey: string, space: string, text: string): string => b64(close(derive(raw(spaceKey), space, 'earlier'), Buffer.from(text, 'utf8'), space))
export const openText = (spaceKey: string, space: string, text: string): string | null => open(derive(raw(spaceKey), space, 'earlier'), raw(text), space)?.toString('utf8') ?? null
