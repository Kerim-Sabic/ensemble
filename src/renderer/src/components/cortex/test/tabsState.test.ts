import { describe, expect, it } from 'vitest'
import { MAX_TABS, clearLine, closePane, closeTab, current, cycleTab, emptyLayout, focusPane, goBack, goToday, loadLayout, openNote, openNotes, paneOf, renameNote, saveLayout, selectTab, setEdit, setScroll, type Layout } from '../tabsState'

// Invented notes of an invented library.
const A = 'Northwind/Pricing.md'
const B = 'Northwind/Launch plan.md'
const C = 'Harbor Audio/Interview notes.md'
const D = 'People/Ada.md'

const notes = (l: Layout): (string | null)[][] => l.panes.map((p) => p.tabs.map((t) => t.note))
const fronts = (l: Layout): (string | null)[] => l.panes.map((_, i) => current(l, i).note)

describe('tabs', () => {
  it('starts with one empty tab: the Today page', () => {
    const l = emptyLayout()
    expect(notes(l)).toEqual([[null]])
    expect(l.focus).toBe(0)
  })

  it('opening a note replaces the tab in front and remembers where it came from', () => {
    let l = openNote(emptyLayout(), A)
    l = openNote(l, B)
    expect(notes(l)).toEqual([[B]])
    expect(current(l).trail).toEqual([A])
    // The same note again is not a step back.
    expect(current(openNote(l, B, { line: 12 })).trail).toEqual([A])
    expect(current(openNote(l, B, { line: 12 })).line).toBe(12)
  })

  it('a new tab opens beside the one in front and comes to the front', () => {
    let l = openNote(emptyLayout(), A)
    l = openNote(l, B, { where: 'tab' })
    l = selectTab(l, 0, 0)
    l = openNote(l, C, { where: 'tab' })
    expect(notes(l)).toEqual([[A, C, B]])
    expect(current(l).note).toBe(C)
    expect(current(l).trail).toEqual([])
    expect(new Set(paneOf(l).tabs.map((t) => t.id)).size).toBe(3)
  })

  it('each tab keeps its own Back', () => {
    let l = openNote(openNote(emptyLayout(), A), B)
    l = openNote(l, C, { where: 'tab' })
    l = openNote(l, D)
    expect(current(l).trail).toEqual([C])
    l = goBack(l)
    expect(current(l).note).toBe(C)
    expect(goBack(l)).toBe(l)
    l = selectTab(l, 0, 0)
    expect(current(l).trail).toEqual([A])
    expect(current(goBack(l)).note).toBe(A)
  })

  it('each tab keeps how far it was scrolled, and a different note starts at the top', () => {
    let l = openNote(emptyLayout(), A)
    l = openNote(l, B, { where: 'tab' })
    const [first, second] = paneOf(l).tabs
    l = setScroll(l, first.id, 640)
    l = setScroll(l, second.id, 120)
    expect(paneOf(l).tabs.map((t) => t.scroll)).toEqual([640, 120])
    expect(setScroll(l, 'nobody', 5)).toBe(l)
    expect(current(openNote(l, C)).scroll).toBe(0)
    expect(current(openNote(l, B, { line: 3 })).scroll).toBe(120)
  })

  it('Ctrl+Tab goes round the tabs of the pane in focus', () => {
    let l = openNote(emptyLayout(), A)
    l = openNote(l, B, { where: 'tab' })
    l = openNote(l, C, { where: 'tab' })
    expect(current(cycleTab(l, 1)).note).toBe(A)
    expect(current(cycleTab(l, -1)).note).toBe(B)
    expect(cycleTab(openNote(emptyLayout(), A), 1).panes[0].active).toBe(0)
  })

  it('closing a tab brings its neighbour to the front; closing the only tab leaves Today', () => {
    let l = openNote(emptyLayout(), A)
    l = openNote(l, B, { where: 'tab' })
    l = openNote(l, C, { where: 'tab' })
    expect(fronts(closeTab(l))).toEqual([B])
    expect(notes(closeTab(l, 0, 0))).toEqual([[B, C]])
    expect(current(closeTab(l, 0, 0)).note).toBe(C)
    expect(current(closeTab(selectTab(l, 0, 1), 0, 1)).note).toBe(C)
    const one = openNote(emptyLayout(), A)
    expect(notes(closeTab(one))).toEqual([[null]])
    expect(closeTab(one, 0, 7)).toBe(one)
  })

  it('never holds more tabs than the strip can show', () => {
    let l = openNote(emptyLayout(), 'n0.md')
    for (let i = 1; i < MAX_TABS + 5; i++) l = openNote(l, `n${i}.md`, { where: 'tab' })
    expect(paneOf(l).tabs.length).toBe(MAX_TABS)
    expect(current(l).note).toBe(`n${MAX_TABS + 4}.md`)
  })

  it('editing belongs to a tab, and a line to land on is used once', () => {
    let l = openNote(emptyLayout(), A, { edit: true, line: 4 })
    expect(current(l).edit).toBe(true)
    l = openNote(l, B, { where: 'tab' })
    expect(current(l).edit).toBe(false)
    expect(paneOf(l).tabs[0].edit).toBe(true)
    expect(setEdit(l, false)).toBe(l)
    expect(current(setEdit(l, true)).edit).toBe(true)
    expect(current(clearLine(selectTab(l, 0, 0))).line).toBeNull()
    expect(current(goBack(openNote(setEdit(l, true), C))).edit).toBe(false)
  })

  it('Today clears the tab in front and nothing else', () => {
    let l = openNote(emptyLayout(), A)
    l = openNote(l, B, { where: 'tab' })
    expect(notes(goToday(l))).toEqual([[A, null]])
  })
})

describe('split view', () => {
  it('opening to the right makes a second pane and moves the focus there', () => {
    let l = openNote(emptyLayout(), A)
    l = openNote(l, B, { where: 'right' })
    expect(notes(l)).toEqual([[A], [B]])
    expect(l.focus).toBe(1)
    expect(current(l).note).toBe(B)
  })

  it('with a pane on the right already, the note joins it as a tab, or comes to the front if it is there', () => {
    let l = openNote(openNote(emptyLayout(), A), B, { where: 'right' })
    l = focusPane(l, 0)
    l = openNote(l, C, { where: 'right' })
    expect(notes(l)).toEqual([[A], [B, C]])
    expect(l.focus).toBe(1)
    l = openNote(focusPane(l, 0), B, { where: 'right' })
    expect(notes(l)).toEqual([[A], [B, C]])
    expect(current(l, 1).note).toBe(B)
  })

  it('each pane has its own tabs, and a note opens in the pane in focus', () => {
    let l = openNote(openNote(emptyLayout(), A), B, { where: 'right' })
    l = openNote(l, C, { where: 'tab' })
    expect(notes(l)).toEqual([[A], [B, C]])
    l = openNote(focusPane(l, 0), D)
    expect(notes(l)).toEqual([[D], [B, C]])
    expect(current(l, 0).trail).toEqual([A])
    // A pane can be named outright (a link clicked in the pane that is not in focus yet).
    expect(notes(openNote(l, A, { pane: 1 }))).toEqual([[D], [B, A]])
    expect(openNote(l, A, { pane: 1 }).focus).toBe(1)
  })

  it('closing the last tab of a pane closes the split', () => {
    let l = openNote(openNote(emptyLayout(), A), B, { where: 'right' })
    l = closeTab(l)
    expect(notes(l)).toEqual([[A]])
    expect(l.focus).toBe(0)
    l = openNote(l, B, { where: 'right' })
    expect(notes(closeTab(l, 0))).toEqual([[B]])
  })

  it('closing a pane closes all its tabs; with one pane there is nothing to close', () => {
    let l = openNote(openNote(emptyLayout(), A), B, { where: 'right' })
    l = openNote(l, C, { where: 'tab' })
    expect(notes(closePane(l, 1))).toEqual([[A]])
    expect(notes(closePane(l, 0))).toEqual([[B, C]])
    expect(closePane(closePane(l, 1), 0)).toEqual(closePane(l, 1))
    expect(focusPane(l, 5)).toBe(l)
  })

  it('a renamed note is followed in every tab and trail', () => {
    let l = openNote(openNote(emptyLayout(), A), B)
    l = openNote(l, A, { where: 'right' })
    l = renameNote(l, A, 'Northwind/Prices.md')
    expect(notes(l)).toEqual([[B], ['Northwind/Prices.md']])
    expect(current(l, 0).trail).toEqual(['Northwind/Prices.md'])
    expect(openNotes(l).sort()).toEqual([B, 'Northwind/Prices.md'].sort())
  })
})

describe('tabs kept between starts', () => {
  it('comes back as it was: panes, tabs, which is in front, Back and scroll, but never an edit', () => {
    let l = openNote(openNote(emptyLayout(), A), B)
    l = openNote(l, C, { where: 'tab', edit: true })
    l = setScroll(l, current(l).id, 310.4)
    l = openNote(l, D, { where: 'right' })
    const back = loadLayout(saveLayout(l))
    expect(notes(back)).toEqual([[B, C], [D]])
    expect(back.focus).toBe(1)
    expect(back.panes[0].active).toBe(1)
    expect(back.panes[0].tabs[0].trail).toEqual([A])
    expect(back.panes[0].tabs[1].scroll).toBe(310)
    expect(back.panes.flatMap((p) => p.tabs).some((t) => t.edit || t.line !== null)).toBe(false)
    // Ids are fresh and a new tab does not clash with them.
    const more = openNote(back, A, { where: 'tab' })
    expect(new Set(more.panes.flatMap((p) => p.tabs.map((t) => t.id))).size).toBe(4)
  })

  it('holds no text of a note', () => {
    const l = openNote(emptyLayout(), A, { edit: true })
    expect(Object.keys(JSON.parse(saveLayout(l)).panes[0].tabs[0]).sort()).toEqual(['note', 'scroll', 'trail'])
  })

  it('anything that is not a saved layout gives one empty tab', () => {
    for (const bad of [null, undefined, '', 'not json', '{}', '{"v":2,"panes":[]}', '{"v":1,"panes":[{"tabs":[]}]}', '{"v":1,"panes":[{"tabs":[{"note":42}]}]}', '[1,2]']) expect(notes(loadLayout(bad))).toEqual([[null]])
  })

  it('keeps what is sound in a damaged one', () => {
    const l = loadLayout(JSON.stringify({ v: 1, focus: 9, panes: [{ active: 9, tabs: [{ note: A, trail: [B, 7, ''], scroll: -4 }, { note: 5 }, { note: null }] }, { active: 0, tabs: [{ note: null }] }, { active: 0, tabs: [{ note: D }] }] }))
    expect(notes(l)).toEqual([[A, null]])
    expect(l.focus).toBe(0)
    expect(l.panes[0].active).toBe(0)
    expect(l.panes[0].tabs[0].trail).toEqual([B])
    expect(l.panes[0].tabs[0].scroll).toBe(0)
  })
})
