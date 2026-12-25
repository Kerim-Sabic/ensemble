// What a chat made, running beside the conversation: the engine's side (shapes in src/shared/preview.ts).
import type { ResultState } from '@shared/preview'

/** The window's calls. Until the engine is in place nothing is on show. */
export function previewHandlers(): Record<string, (...args: never[]) => unknown> {
  return {
    result: (chatId: string): ResultState => ({ chatId: String(chatId), shown: [], scripts: [] }),
    previewOpen: () => ({ error: 'There is nothing to show yet.' }),
    previewClose: () => undefined,
    previewOnline: () => undefined,
    previewPoint: () => null,
    previewScroll: () => undefined,
    previewTry: () => undefined,
    previewShot: () => null,
    devStart: () => undefined,
    devStop: () => undefined,
  }
}
