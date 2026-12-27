// What is done and left in a chat, and what it waits for, as the engine worked it out (src/main/standing.ts).
import type { Standing } from '@shared/standing'
import { useStore } from '@/store'

export const useStanding = (chatId: string): Standing | undefined => useStore((s) => s.chats.find((c) => c.id === chatId)?.standing)
