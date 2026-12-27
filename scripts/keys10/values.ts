// Made-up keys for the proof of the safe (scripts/keys10/proof.ts), made anew from a number at each start: nothing that
// looks like a key lies in this repository.
import { createHmac, generateKeyPairSync, type KeyObject } from 'node:crypto'

function dice(seed: number): () => number {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export interface Made { values: Record<string, string>; pub: KeyObject; user: string; dbPass: string; totp: string }
export function made(seed = 20261227): Made {
  const roll = dice(seed)
  const some = (n: number, from = LETTERS): string => Array.from({ length: n }, () => from[Math.floor(roll() * from.length)]).join('')
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const hook = Buffer.from(Array.from({ length: 32 }, () => Math.floor(roll() * 256)))
  const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwtHead = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'northwind-shop', role: 'editor', seat: some(9), iat: 1798300000, exp: 4102444800 })}`
  const dbPass = `${some(9)}%2F${some(8)}`
  return {
    pub: publicKey, user: 'northwind', dbPass: decodeURIComponent(dbPass), totp: some(32, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'),
    values: {
      NORTH_API_KEY: `nwk_live_${some(32)}`,
      NORTH_TOKEN: some(40, '0123456789abcdef'),
      NORTH_PASSWORD: 'Regen im Mai & 77 Schirme!',
      NORTH_DB_URL: `postgres://shop:${dbPass}@127.0.0.1:5432/north`,
      NORTH_SIGNING_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      NORTH_HOOK_SECRET: `nwsec_${hook.toString('base64')}`,
      NORTH_JWT: `${jwtHead}.${createHmac('sha256', 'the shop knows').update(jwtHead).digest('base64url')}`,
    },
  }
}
