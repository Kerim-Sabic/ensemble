// find_code, the team tool: where the code for something is, or the passage in a document, in one answer.
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { TeamTool } from '../providers/types'
import type { FolderDocs } from '../docs/folder'
import type { ProjectMap } from './map'

/** `folder` is the chat's own, or the work copy of the task at hand. `docs`: the documents in it (src/main/docs). `also`: what the app knows of the passages found. */
export function findCodeTool(map: ProjectMap, folder: () => string, docs?: Pick<FolderDocs, 'usable' | 'ask'>, also?: (root: string, answer: string) => Promise<string>): TeamTool {
  return {
    name: 'find_code',
    description:
      'Find the code for what you are about to do, or the passages in documents (PDF, Word, Excel, PowerPoint, mail, notes) that answer a question. Use it first, before grep, glob or listing folders: say in plain words what you are looking for, with any names, file names or words from the screen you know, and get the best passages of several files in one answer, with paths and line numbers, or with the page and a link to cite. ' +
      'With `about`, a file or the name of a function, class or component: where it is declared, who uses it, what it uses and which tests cover it. It reads the files as they are now and changes nothing.',
    schema: {
      question: z.string().optional().describe('What to find, for example "where the retry delay after a failed upload is set"'),
      about: z.string().optional().describe('A file or a name, for example src/api/client.ts or createChat, or a document and its place: Contracts/Lease.pdf#page=2'),
      folder: z.string().optional().describe("Only to look in another project inside this chat's folder: its path"),
    },
    run: async (a) => {
      const question = typeof a.question === 'string' ? a.question.trim() : '', about = typeof a.about === 'string' ? a.about.trim() : ''
      if (!question && !about) return 'Give a question, or a file or name in "about".'
      const base = path.resolve(folder())
      let root = base
      if (typeof a.folder === 'string' && a.folder.trim() && a.folder.trim() !== '.') {
        root = path.resolve(base, a.folder.trim())
        const way = path.relative(base, root)
        if (way.startsWith('..') || path.isAbsolute(way)) return "find_code only looks inside this chat's folder."
        // A link inside the folder can lead out of it: every step on the way has to be a plain folder.
        let at = base
        for (const step of way.split(path.sep).filter(Boolean)) {
          at = path.join(at, step)
          const st = await fs.promises.lstat(at).catch(() => null)
          if (!st?.isDirectory()) return 'There is no such folder here.'
        }
      }
      if (!map.usable(root) && root === base) return 'This chat works in a folder of many things. Say in `folder` which project inside it to look in, or use your own search.'
      const find = async (): Promise<string> => { const text = await map.find(root, question, about); return also ? also(root, text).catch(() => text) : text }
      if (!docs?.usable(root)) return find()
      // Both are asked at once: a folder of papers has no code to wait for, and code never waits for papers it does not have.
      const code = find()
      const said = await docs.ask(root, question, about, path.relative(base, root).split(path.sep).join('/'))
      if (!said?.text) return code
      return said.source && !(about && !question) ? `${await code}\n\n${said.text}` : said.text
    },
  }
}
