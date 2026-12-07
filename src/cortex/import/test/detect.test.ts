import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { detectObsidianVaults, registryFiles } from '../detect'
import { put, rmrf, tmpDir } from './fixtures'

const dirs: string[] = []
const tmp = (l: string): string => {
  const d = tmpDir(l)
  dirs.push(d)
  return d
}
afterAll(() => dirs.forEach(rmrf))

describe('registryFiles', () => {
  it('Windows: %APPDATA%\\obsidian\\obsidian.json', () => {
    const f = registryFiles({ platform: 'win32', home: 'C:\\Users\\a', env: { APPDATA: 'C:\\Users\\a\\AppData\\Roaming' } })
    expect(f).toEqual([path.join('C:\\Users\\a\\AppData\\Roaming', 'obsidian', 'obsidian.json')])
  })
  it('macOS: ~/Library/Application Support/obsidian/obsidian.json', () => {
    const f = registryFiles({ platform: 'darwin', home: '/Users/a', env: {} })
    expect(f).toEqual([path.join('/Users/a', 'Library', 'Application Support', 'obsidian', 'obsidian.json')])
  })
  it('Linux: plain, XDG, Flatpak and Snap locations', () => {
    const f = registryFiles({ platform: 'linux', home: '/home/a', env: { XDG_CONFIG_HOME: '/home/a/xdg' } })
    expect(f).toContain(path.join('/home/a/xdg', 'obsidian', 'obsidian.json'))
    expect(f).toContain(path.join('/home/a', '.config', 'obsidian', 'obsidian.json'))
    expect(f).toContain(path.join('/home/a', '.var', 'app', 'md.obsidian.Obsidian', 'config', 'obsidian', 'obsidian.json'))
    expect(f).toContain(path.join('/home/a', 'snap', 'obsidian', 'current', '.config', 'obsidian', 'obsidian.json'))
  })
})

describe('detectObsidianVaults', () => {
  it('reads the registry: path, name, last opened, open, exists', () => {
    const home = tmp('detect')
    const vault = path.join(home, 'Notes')
    fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true })
    const ts = Date.UTC(2026, 9, 20, 12, 0, 0)
    put(home, 'AppData/Roaming/obsidian/obsidian.json', JSON.stringify({ vaults: { a1: { path: vault, ts, open: true }, b2: { path: path.join(home, 'Gone'), ts: 1000 } } }))
    const found = detectObsidianVaults({ platform: 'win32', home, env: { APPDATA: path.join(home, 'AppData', 'Roaming') }, scan: false })
    expect(found).toHaveLength(2)
    expect(found[0]).toMatchObject({ path: vault, name: 'Notes', exists: true, open: true, source: 'registry', lastOpened: new Date(ts).toISOString() })
    expect(found[1]).toMatchObject({ name: 'Gone', exists: false })
  })

  it('finds a vault the registry does not list by looking for .obsidian, not looking inside a vault', () => {
    const home = tmp('scan')
    fs.mkdirSync(path.join(home, 'Documents', 'Work', 'vault', '.obsidian'), { recursive: true })
    fs.mkdirSync(path.join(home, 'Documents', 'Work', 'vault', 'inner', '.obsidian'), { recursive: true })
    fs.mkdirSync(path.join(home, 'node_modules', 'x', '.obsidian'), { recursive: true })
    const found = detectObsidianVaults({ platform: 'linux', home, env: {} })
    expect(found.map((v) => v.name)).toEqual(['vault'])
    expect(found[0].source).toBe('scan')
  })

  it('survives a corrupt or missing registry', () => {
    const home = tmp('corrupt')
    put(home, '.config/obsidian/obsidian.json', '{not json')
    expect(detectObsidianVaults({ platform: 'linux', home, env: {}, scan: false })).toEqual([])
  })

  it('lists each vault once when registry and scan both find it', () => {
    const home = tmp('dupe')
    const vault = path.join(home, 'Documents', 'V')
    fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true })
    put(home, '.config/obsidian/obsidian.json', JSON.stringify({ vaults: { x: { path: vault, ts: 5 } } }))
    const found = detectObsidianVaults({ platform: 'linux', home, env: {} })
    expect(found).toHaveLength(1)
    expect(found[0].source).toBe('registry')
  })
})
