import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildMcp } from '../mcp'
import { fixture } from './helpers'

describe('MCP server', () => {
  const fx = fixture({
    'Projects/Northwind.md': '# Northwind\n\nA design studio. See [[Ensemble]].',
    'Projects/Ensemble.md': '# Ensemble\n\nA desktop app for a team of agents. Uses [[Northwind]] films.',
  })
  const v = fx.open()
  const client = new Client({ name: 'test', version: '0' })
  const call = async (name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text: string }[]; isError?: boolean }
    return { text: r.content.map((c) => c.text).join('\n'), isError: !!r.isError }
  }
  beforeAll(async () => {
    const [a, b] = InMemoryTransport.createLinkedPair()
    await buildMcp(v).connect(a)
    await client.connect(b)
  })
  afterAll(async () => {
    await client.close()
    await fx.cleanup()
  })

  it('offers context, search, read, links, related, recent and write', async () => {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort()
    expect(tools).toEqual(['context', 'links', 'read', 'recent', 'related', 'search', 'write'])
  })

  it('searches', async () => {
    const r = await call('search', { query: 'creator studio' })
    expect(r.isError).toBe(false)
    expect(r.text).toMatch(/^1\. Projects\/Northwind\.md/)
    expect((await call('search', { query: 'zzzz' })).text).toBe('No notes matched.')
  })

  it('reads by title and reports the hash and links', async () => {
    const r = await call('read', { note: 'Northwind' })
    expect(r.text).toContain('A design studio.')
    expect(r.text).toMatch(/hash: [0-9a-f]{32}/)
    expect(r.text).toContain('links to: Projects/Ensemble.md')
    expect(r.text).toContain('linked from: Projects/Ensemble.md')
    expect((await call('read', { note: 'No such note' })).isError).toBe(true)
  })

  it('lists the notes that link to a note', async () => {
    const r = await call('links', { note: 'Projects/Northwind.md', direction: 'in' })
    expect(r.isError).toBe(false)
    expect(r.text).toContain('Projects/Ensemble.md')
  })

  it('writes under the lock: a stale hash is refused', async () => {
    const hash = /hash: ([0-9a-f]{32})/.exec((await call('read', { note: 'Projects/Ensemble.md' })).text)![1]
    const ok = await call('write', { path: 'Projects/Ensemble.md', content: 'First writer.', mode: 'append', expected_hash: hash })
    expect(ok.isError).toBe(false)
    expect(ok.text).toMatch(/^Updated Projects\/Ensemble\.md\nhash: [0-9a-f]{32}$/)
    const stale = await call('write', { path: 'Projects/Ensemble.md', content: 'Second writer.', mode: 'append', expected_hash: hash })
    expect(stale.isError).toBe(true)
    expect(stale.text).toMatch(/changed since it was read/)
    expect(stale.text).toMatch(/current hash: [0-9a-f]{32}/)
    expect((await call('read', { note: 'Projects/Ensemble.md' })).text).not.toContain('Second writer.')
    const made = await call('write', { path: 'Decisions/New', content: '# New\n\nMade over MCP.', mode: 'create' })
    expect(made.text).toMatch(/^Created Decisions\/New\.md/)
    expect((await call('search', { query: 'made over MCP' })).text).toContain('Decisions/New.md')
  })
})
