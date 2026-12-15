// How Ensemble and its browser extension talk (extension/background.js is the other side). Free of Electron.
//
// 1. The extension connects to ws://127.0.0.1:<port>. The bridge accepts only the Origin of the Ensemble
//    extension, whose ID is fixed by the key in extension/manifest.json.
// 2. The bridge says hello with a fresh nonce. The extension answers with a nonce of its own and a proof:
//    auth: HMAC(secret, "ext|<bridge nonce>|<extension nonce>"), with the secret made at pairing;
//    pair: the same HMAC keyed with the one-time pairing code the person typed into the extension's popup.
//    The code itself never travels.
// 3. The bridge proves itself back the same way ("srv|<extension nonce>|<bridge nonce>"). The extension obeys
//    nothing before that proof checks out, so a program that took the port first gets nowhere.
// 4. Then requests go one way ({t:"req"} -> {t:"res"}) and events the other ({t:"ev"}). The extension pings
//    every 20 seconds, which also keeps its service worker alive.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const PROTOCOL = 1
/** The extension tries these in order. */
export const PORTS = [47118, 47119, 47120, 47121]
/** Fixed by the public key in extension/manifest.json. */
export const EXTENSION_ID = 'djihclokmkgapikibgidbpaolllnpdic'
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`
/** A pairing code: 8 characters a person cannot misread (no 0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_MS = 10 * 60_000
/** Wrong codes before the code is thrown away. */
export const CODE_TRIES = 5

export function newCode(): string {
  const bytes = randomBytes(8)
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
}

export function nonce(): string {
  return randomBytes(18).toString('base64url')
}

/** The proof one side gives that it holds `key` (the pairing secret, or a pairing code). */
export function proof(key: string, label: 'ext' | 'srv', a: string, b: string): string {
  return createHmac('sha256', Buffer.from(key, 'utf8')).update(`${label}|${a}|${b}`).digest('hex')
}

export function sameProof(a: unknown, b: string): boolean {
  if (typeof a !== 'string' || a.length !== b.length || !/^[0-9a-f]+$/.test(a)) return false
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
}

/** Normalises what a person typed: spaces and dashes go, letters are upper case. */
export function cleanCode(typed: string): string {
  return typed.replace(/[\s-]+/g, '').toUpperCase()
}

/**
 * The DevTools commands the bridge may ask the extension to run on a tab. The extension keeps the same list
 * (extension/allow.js) and refuses anything else: no cookies, storage, network or file access through it.
 */
export const CDP_ALLOWED = [
  'Page.enable',
  'Page.navigate',
  'Page.reload',
  'Page.getNavigationHistory',
  'Page.navigateToHistoryEntry',
  'Page.captureScreenshot',
  'Page.getLayoutMetrics',
  'Page.handleJavaScriptDialog',
  'Page.addScriptToEvaluateOnNewDocument',
  'Page.bringToFront',
  'Runtime.evaluate',
  'Input.dispatchMouseEvent',
  'Input.dispatchKeyEvent',
  'Input.insertText',
] as const

// ───────────── messages ─────────────

export interface Hello {
  t: 'hello'
  v: number
  nonce: string
  app: string
}
export interface AuthMsg {
  t: 'auth' | 'pair'
  v: number
  nonce: string
  proof: string
  ext: string
  browser: string
}
export interface Req {
  t: 'req'
  id: number
  m: string
  p?: unknown
}
export interface Res {
  t: 'res'
  id: number
  ok: boolean
  r?: unknown
  e?: string
}
export interface Ev {
  t: 'ev'
  e: string
  [k: string]: unknown
}
