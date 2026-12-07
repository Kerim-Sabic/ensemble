// An MCP server on stdio, so any agent can search, read and write the vault.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { ConflictError } from './types'
import type { Vault } from './vault'

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] })
const fail = (e: unknown) => ({ content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }], isError: true })

export function buildMcp(vault: Vault): McpServer {
  const server = new McpServer({ name: 'cortex', version: '0.0.1' })

  server.registerTool(
    'search',
    {
      description:
        'Search the vault of Markdown notes. Returns the best-matching notes with the heading and line of the matching part and a short excerpt. Ask in plain words; a question or a few keywords both work.',
      inputSchema: {
        query: z.string().describe('What to look for'),
        limit: z.number().int().min(1).max(50).optional().describe('How many notes to return (default 8)'),
        folder: z.string().optional().describe('Only notes under this folder, e.g. "Projects"'),
        mode: z.enum(['auto', 'lexical', 'semantic']).optional().describe('auto (default) uses words and meaning together when vectors exist'),
      },
    },
    async ({ query, limit, folder, mode }) => {
      try {
        const hits = await vault.search(query, { limit, folder, mode })
        if (!hits.length) return text('No notes matched.')
        return text(
          hits
            .map((h, i) => {
              const where = [h.heading ? `# ${h.heading}` : '', h.line ? `line ${h.line}` : ''].filter(Boolean).join(', ')
              const tags = [h.type, h.status, h.updated].filter(Boolean).join(' · ')
              return `${i + 1}. ${h.path}${where ? `  (${where})` : ''}${tags ? `  [${tags}]` : ''}\n   ${h.snippet}`
            })
            .join('\n'),
        )
      } catch (e) {
        return fail(e)
      }
    },
  )

  server.registerTool(
    'read',
    {
      description:
        'Read one note by its path, title or [[link]]. Returns the text, the notes it links to, the notes that link to it, and a hash to pass to write as expected_hash.',
      inputSchema: {
        note: z.string().describe('A path such as "Projects/My app.md", or a note title'),
        from_line: z.number().int().min(1).optional().describe('Carry on reading a long note from this line'),
      },
    },
    async ({ note, from_line }) => {
      try {
        const paths = vault.resolve(note)
        if (!paths.length) return fail(new Error(`No note matches "${note}". Search for it first.`))
        if (paths.length > 1 && !paths.some((p) => p.toLowerCase() === note.toLowerCase())) {
          return text(`"${note}" could mean several notes. Read one by its path:\n${paths.map((p) => `- ${p}`).join('\n')}`)
        }
        const n = vault.read(paths[0], from_line)
        if (!n) return fail(new Error(`${paths[0]} could not be read.`))
        const foot = [
          `path: ${n.path}`,
          `hash: ${n.hash}`,
          `lines: ${n.lines}`,
          n.links.length ? `links to: ${n.links.join('; ')}` : '',
          n.backlinks.length ? `linked from: ${n.backlinks.join('; ')}` : '',
        ].filter(Boolean)
        return text(`${n.content}\n---\n${foot.join('\n')}`)
      } catch (e) {
        return fail(e)
      }
    },
  )

  server.registerTool(
    'backlinks',
    {
      description: 'List the notes that link to a note, with the line of each link.',
      inputSchema: { note: z.string().describe('A path, a title or a [[link]]') },
    },
    async ({ note }) => {
      try {
        const paths = vault.resolve(note)
        if (!paths.length) return fail(new Error(`No note matches "${note}".`))
        const links = vault.backlinks(paths[0])
        if (!links.length) return text(`Nothing links to ${paths[0]}.`)
        return text(`${links.length} link${links.length === 1 ? '' : 's'} to ${paths[0]}:\n${links.map((l) => `- ${l.path} (line ${l.line})`).join('\n')}`)
      } catch (e) {
        return fail(e)
      }
    },
  )

  server.registerTool(
    'write',
    {
      description:
        'Write to the vault: create a new note, add to the end of one, or add under one of its headings. When changing an existing note, pass the hash from read as expected_hash: the write is refused if someone else changed the note in between.',
      inputSchema: {
        path: z.string().describe('Where the note lives, e.g. "Decisions/2026-12-07 Use SQLite.md"'),
        content: z.string().describe('The Markdown to write'),
        mode: z.enum(['create', 'append', 'section']),
        heading: z.string().optional().describe('For mode "section": the heading to add under (made if missing)'),
        expected_hash: z.string().optional().describe('The hash read returned for this note'),
      },
    },
    async ({ path, content, mode, heading, expected_hash }) => {
      try {
        const r = vault.write(path, content, { mode, heading, expectedHash: expected_hash })
        return text(`${r.created ? 'Created' : 'Updated'} ${r.path}\nhash: ${r.hash}`)
      } catch (e) {
        if (e instanceof ConflictError) return fail(new Error(`${e.message}\ncurrent hash: ${e.currentHash}`))
        return fail(e)
      }
    },
  )

  return server
}

export async function serveMcp(vault: Vault): Promise<void> {
  const server = buildMcp(vault)
  const transport = new StdioServerTransport()
  let stopping = false
  const stop = async (): Promise<void> => {
    if (stopping) return
    stopping = true
    await server.close().catch(() => undefined)
    await vault.close()
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  process.stdin.on('close', stop)
  await server.connect(transport)
}
