import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CortexNote, CortexSaveResult } from '../../../../../shared/cortex-types'
import { saveProperty } from '../PropertiesFields'

const { read, save, bump } = vi.hoisted(() => ({
  read: vi.fn<(path: string) => Promise<CortexNote | null>>(),
  save: vi.fn<(path: string, text: string, hash: string) => Promise<CortexSaveResult>>(),
  bump: vi.fn(),
}))
vi.mock('@/lib/util', () => ({ api: { cortexRead: read, cortexSave: save }, cn: () => '' }))
vi.mock('../cortexStore', () => ({ useCortex: { getState: () => ({bump}) } }))

const path = 'Harbor Audio/Plan.md'
const content = '---\r\nstatus: draft # review\r\n---\r\n# Plan\r\n'
const note = {path, content, hash: 'original'} as CortexNote
const theirs = content.replace('draft', 'review').replace('# Plan\r\n', '# Plan\r\nA new paragraph.\r\n')
const conflict = { ok: false, conflict: true, theirsHash: 'changed', theirs } as const

beforeEach(() => {
  vi.resetAllMocks()
  read.mockResolvedValue({...note, hash: 'fresh'})
})

describe('saving a Cortex property', () => {
  it('compares the displayed hash before writing, then reopens the note', async () => {
    save.mockResolvedValue({ok: true, hash: 'fresh', mtime: 1})
    const choose = vi.fn()
    const updated = await saveProperty(note, 'status', 'ready', choose)
    expect(save).toHaveBeenCalledWith(path, content.replace('draft', 'ready'), 'original')
    expect(choose).not.toHaveBeenCalled()
    expect(updated.hash).toBe('fresh')
    expect(bump).toHaveBeenCalledOnce()
  })

  it('keeps the other writer’s body and comments when explicitly keeping our field', async () => {
    save.mockResolvedValueOnce(conflict).mockResolvedValueOnce({ok: true, hash: 'fresh', mtime: 1})
    await saveProperty(note, 'status', 'ready', async () => 'mine')
    expect(save).toHaveBeenNthCalledWith(2, path, theirs.replace('status: review', 'status: ready'), 'changed')
  })

  it('takes the other version without a second write', async () => {
    save.mockResolvedValueOnce(conflict)
    await saveProperty(note, 'status', 'ready', async () => 'theirs')
    expect(save).toHaveBeenCalledTimes(1)
    expect(bump).not.toHaveBeenCalled()
  })

  it('refuses to write a truncated note', async () => {
    await expect(saveProperty({...note, truncated: true}, 'status', 'ready', vi.fn())).rejects.toThrow(/too long/)
    expect(save).not.toHaveBeenCalled()
  })
})
