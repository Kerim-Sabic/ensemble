// What Windows will make of a phone that knocks: read, never changed. Said before anything is opened, so that its
// question comes as no surprise, and so that a "no" of long ago is not taken for a fault of the phone.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { PhoneWall } from '@shared/phone'

const SYSTEM = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const POLICY = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy'

const said = (file: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> =>
  new Promise((done) => { execFile(file, args, { windowsHide: true, timeout: 6_000, maxBuffer: 24 * 1024 * 1024, env: env || process.env }, (_e, out) => done(String(out || ''))) })

export type NetKind = 'Public' | 'Private' | 'Domain'

/** What the rules Windows keeps say about a program in one kind of network. `text`: the rules as `reg query` prints them. */
export function wallOf(text: string, programs: string[], net: NetKind | null): PhoneWall {
  const mine = programs.map((p) => p.toLowerCase())
  let yes = false
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf('v2.')
    if (at < 0) continue
    const parts = line.slice(at).split('|').map((p) => { const i = p.indexOf('='); return [p.slice(0, i).toLowerCase(), p.slice(i + 1)] as const })
    const all = (k: string): string[] => parts.filter(([n]) => n === k).map(([, v]) => v)
    const app = (all('app')[0] || '').replace(/%([^%]+)%/g, (m, n: string) => process.env[n] || m).toLowerCase()
    if (!app || !mine.includes(app)) continue
    if (all('active')[0]?.toLowerCase() !== 'true' || all('dir')[0]?.toLowerCase() !== 'in') continue
    if (all('protocol').some((p) => p !== '6') || all('lport').length) continue
    const where = all('profile')
    if (net && where.length && !where.includes(net)) continue
    // A "no" wins over any "yes", as it does in Windows.
    if (all('action')[0]?.toLowerCase() === 'block') return 'blocked'
    yes = true
  }
  return yes ? 'open' : 'asks'
}

/** `card`: the network card's name, as the computer calls it. */
export async function wall(card: string): Promise<{ wall: PhoneWall; open: boolean }> {
  if (process.platform !== 'win32') return { wall: 'unknown', open: false }
  const reg = path.join(SYSTEM, 'reg.exe')
  const [kind, rules] = await Promise.all([
    // The name goes as a variable: it is the person's own word and never part of the command.
    said(path.join(SYSTEM, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', '(Get-NetConnectionProfile -InterfaceAlias ([WildcardPattern]::Escape($env:ENSEMBLE_CARD)) -ErrorAction SilentlyContinue | Select-Object -First 1).NetworkCategory'], { ...process.env, ENSEMBLE_CARD: card }),
    said(reg, ['query', `${POLICY}\\FirewallRules`]),
  ])
  const word = kind.trim()
  const net: NetKind | null = word === 'Public' || word === 'Private' ? word : /^Domain/.test(word) ? 'Domain' : null
  if (!rules) return { wall: 'unknown', open: net === 'Public' }
  const off = net && /0x0\s*$/m.test(await said(reg, ['query', `${POLICY}\\${net === 'Private' ? 'StandardProfile' : `${net}Profile`}`, '/v', 'EnableFirewall']))
  const exe = process.execPath
  const real = await fs.promises.realpath(exe).catch(() => exe)
  return { wall: off ? 'open' : wallOf(rules, [exe, real], net), open: net === 'Public' }
}
