// Editing commands: bold and italic toggles, Tab in lists, and the base keymap without the keys the app owns.
import { EditorSelection, type StateCommand } from '@codemirror/state'
import { defaultKeymap, historyKeymap, indentLess, indentMore, insertTab } from '@codemirror/commands'
import type { KeyBinding } from '@codemirror/view'
import { isListLine, toggleMark } from './helpers'

function toggle(mark: '**' | '*'): StateCommand {
  return ({ state, dispatch }) => {
    try {
      const tr = state.changeByRange((range) => {
        const startLine = state.doc.lineAt(range.from)
        const endLine = state.doc.lineAt(range.to)
        const text = state.sliceDoc(startLine.from, endLine.to)
        const t = toggleMark(text, range.from - startLine.from, range.to - startLine.from, mark)
        const base = startLine.from
        return {
          changes: { from: base + t.from, to: base + t.to, insert: t.insert },
          range: EditorSelection.range(base + t.selFrom, base + t.selTo),
        }
      })
      dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input.format' }))
      return true
    } catch {
      return false
    }
  }
}

export const toggleBold = toggle('**')
export const toggleItalic = toggle('*')

/** Tab indents a list item (or a selection); elsewhere it inserts a tab. */
export const tabKey: StateCommand = (target) => {
  const { state } = target
  const main = state.selection.main
  if (!main.empty) return indentMore(target)
  if (isListLine(state.doc.lineAt(main.head).text)) return indentMore(target)
  return insertTab(target)
}

export const shiftTabKey: StateCommand = (target) => indentLess(target)

const APP_KEYS = /(^|-)(Mod|Ctrl)-(Shift-)?[kni]$|^Shift-Mod-[kn]$/i

/** CodeMirror's default and history keymaps, minus Ctrl+K and Ctrl+N (the app's) and Ctrl+I (italic here). */
export const baseKeymap: readonly KeyBinding[] = [...defaultKeymap, ...historyKeymap].filter((b) => !APP_KEYS.test(b.key ?? '') && !APP_KEYS.test(b.win ?? ''))
