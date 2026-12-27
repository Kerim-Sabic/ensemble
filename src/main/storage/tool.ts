import { z } from 'zod'
import type { TeamTool } from '../providers/types'
import type { Storage } from './storage'

/** new_folder, the one tool of storage: where something new goes. Temporary files need no tool: the environment says where. */
export function newFolderTool(storage: () => Storage, of: () => { chatId: string; taskId?: string; project?: string }): TeamTool {
  return {
    name: 'new_folder',
    description:
      'The right folder for something new, made for you, before you make one outside this project. project: beside the person\'s other projects under a tidy name, or the folder the project has already. big (a render, a dataset): on a drive with room, deleted by itself some days after the work. Small temporary files need no tool: use the temp folder of the environment.',
    schema: {
      kind: z.enum(['project', 'big', 'temporary']).describe('project: a new project that stays. big or temporary: work files that go once the work is over'),
      name: z.string().describe('What it is, in two to five words, for example "bakery website"'),
      mb: z.number().optional().describe('About how much will be written, in MB, when it is a lot'),
    },
    run: async (a) => {
      const name = typeof a.name === 'string' ? a.name.trim() : ''
      if (!name) return 'Say in `name` what it is, in a few words.'
      const bytes = typeof a.mb === 'number' && a.mb > 0 ? a.mb * 1024 * 1024 : 0
      if (a.kind === 'project') {
        const r = await storage().project({ name, bytes })
        if (!r.ok) return r.why
        return r.existed ? `This project has a folder already: ${r.dir}\nWork there. Look at what is in it before you change anything.` : `Made: ${r.dir}`
      }
      const r = await storage().place({ kind: a.kind === 'big' ? 'big' : 'temporary', name, bytes, ...of() })
      return r.ok ? `${r.said ? `${r.said}\n` : ''}Made: ${r.dir}\nIt is deleted by itself about ${r.days} days after this work is over. Put results into the project.` : r.why
    },
  }
}
