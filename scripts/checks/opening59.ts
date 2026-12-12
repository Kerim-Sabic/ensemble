import type { Chat } from '../../src/shared/types'
import { recentWork } from '../../src/renderer/src/components/chat/continue'
import type { Ctx } from './ctx'

export default async function opening59({ same }: Ctx) {
  const chat = (id: string, cwd: string, fields: Partial<Chat> = {}) =>
    ({ id, cwd, title: id, ...fields }) as Chat
  const data = [
    chat('Blank','D:/a',{title:'New chat'}), chat('Monitor','D:/a',{watchId:'w'}),
    chat('Brief','D:/one'), chat('Older','d:/One/'), chat('Code','D:/two'),
    chat('Music','D:/three'), chat('Launch','D:/four',{folderId:'films'}),
  ]
  const ids = (cwd: string | null, folder: string | null = null, windows = true) =>
    recentWork(data, cwd, folder, windows).map(c => c.id)
  same('recent project limit, skip empty and automatic chats, Windows path aliases', ids(null), ['Brief','Code','Music'])
  same('current project first even outside the top three', ids('d:\\FOUR'), ['Launch','Brief','Code'])
  same('selected folder takes priority over directory', ids('D:/one','films'), ['Launch'])
  same('empty folder stays empty', ids(null,'none'), [])
  same('case-sensitive paths remain distinct', ids(null,null,false), ['Brief','Older','Code'])
  same('recovered chat remains available without a title change', recentWork([chat('Recovered','/demo',{title:'New chat',recovery:{at:1,tasks:[],agents:[]}})], null,null,false).length, 1)
}
