import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { main } from '../cli'
import { makeVault, rmrf, tmpDir, vaultNotes } from './fixtures'

const made: string[] = []
afterAll(() => made.forEach(rmrf))

/** Runs the CLI in this process and returns what it printed and its exit code. */
async function cli(...args: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = []
  const err: string[] = []
  const l = vi.spyOn(console, 'log').mockImplementation((...a) => void out.push(a.join(' ')))
  const e = vi.spyOn(console, 'error').mockImplementation((...a) => void err.push(a.join(' ')))
  process.exitCode = 0
  try {
    await main(args)
  } finally {
    l.mockRestore()
    e.mockRestore()
  }
  const code = Number(process.exitCode ?? 0)
  process.exitCode = 0
  return { code, out: out.join('\n'), err: err.join('\n') }
}

describe('cortex-import CLI', () => {
  const src = tmpDir('cli-src')
  const dest = path.join(tmpDir('cli-dst'), 'Lib')
  made.push(src, path.dirname(dest))
  makeVault(src)

  it('prints usage', async () => {
    const r = await cli('help')
    expect(r.code).toBe(0)
    expect(r.out).toContain('cortex-import detect')
    expect((await cli('bogus')).code).toBe(2)
  })

  it('detect --json returns a list', async () => {
    const r = await cli('detect', '--json')
    expect(r.code).toBe(0)
    expect(Array.isArray(JSON.parse(r.out))).toBe(true)
  })

  it('preview, run, verify, update', async () => {
    const p = await cli('preview', src, '--json')
    expect(p.code).toBe(0)
    expect(JSON.parse(p.out).counts.notes).toBe(vaultNotes(src))

    const run = await cli('run', src, dest)
    expect(run.code, run.err + run.out).toBe(0)
    expect(run.out).toContain('Import complete')

    const v = await cli('verify', src, dest, '--json')
    expect(v.code).toBe(0)
    const vj = JSON.parse(v.out)
    expect(vj.ok).toBe(true)
    expect(vj.identical).toBe(vj.checked)

    fs.writeFileSync(path.join(src, 'Home.md'), '# changed\n')
    const bad = await cli('verify', src, dest)
    expect(bad.code).toBe(1)
    expect(bad.out).toContain('NOT VERIFIED')

    expect((await cli('run', src, dest, '--update')).code).toBe(0)
    expect((await cli('verify', src, dest)).code).toBe(0)
  })

  it('exits 2 with a message when the library is inside the vault', async () => {
    const r = await cli('run', src, path.join(src, 'inside'))
    expect(r.code).toBe(2)
    expect(r.err).toContain('DEST_INSIDE_SRC')
  })
})
