import { describe, expect, it } from 'vitest'
import { centreShift } from '../brain/framing'
import { shellSolidFor } from '../brain/BrainMesh'

// The half extents of the real brain, in mm (about 70 wide, 55 high, 85 long).
const EXT = { x: 70, y: 55, z: 85 }
const LEGEND = 236
const SIDE = 316

describe('where the whole-brain view sits', () => {
  it('stays in the middle of a wide canvas: the legend is a corner card, not a wall', () => {
    expect(centreShift(1652, 1000, LEGEND, 0, EXT)).toBe(0)
    expect(centreShift(1652, 1000, 0, 0, EXT)).toBe(0)
  })

  it('leaves the legend clear on a narrow canvas, but never goes past the middle between the panels', () => {
    const narrow = centreShift(1000, 800, LEGEND, 0, EXT)
    expect(narrow).toBeGreaterThan(0)
    expect(narrow).toBeLessThanOrEqual(LEGEND / 2)
  })

  it('moves left to clear a side panel on the right', () => {
    expect(centreShift(1652, 1000, 0, SIDE, EXT)).toBe(-SIDE / 2)
    // With the legend too: between the two limits, never past the middle of what both panels leave.
    const both = centreShift(1652, 1000, LEGEND, SIDE, EXT)
    expect(both).toBeGreaterThanOrEqual(-SIDE / 2)
    expect(both).toBeLessThanOrEqual((LEGEND - SIDE) / 2)
  })

  it('never shifts by more than half the legend to the right', () => {
    for (const w of [900, 1000, 1172, 1400, 1920]) expect(centreShift(w, 800, LEGEND, 0, EXT)).toBeLessThanOrEqual(LEGEND / 2 + 1e-9)
  })
})

describe('how dense the shell is', () => {
  it('thins out for a small library so the notes read as the content', () => {
    expect(shellSolidFor(97)).toBeLessThan(0.5)
    expect(shellSolidFor(0)).toBe(shellSolidFor(100))
  })
  it('is back to full for a big one, and falls smoothly between', () => {
    expect(shellSolidFor(400)).toBe(1)
    expect(shellSolidFor(20000)).toBe(1)
    expect(shellSolidFor(250)).toBeGreaterThan(shellSolidFor(150))
    expect(shellSolidFor(250)).toBeLessThan(1)
  })
})
