// Where the whole-brain view puts the brain on the canvas. Pure arithmetic, so it can be tested.

/** The distance of the whole-brain view, times tan(fov/2): half the world height seen at the brain's depth. */
export function wholeBrainReach(ext: { x: number; y: number; z: number }, w: number, h: number, insets: number): number {
  const hor = Math.max(ext.x, ext.z)
  const usable = Math.max(0.5, 1 - insets / w)
  // The brain fills about 80% of the width left beside the panels, or 78% of the height.
  return Math.max(hor / (0.8 * usable * (w / h)), Math.max(ext.y, ext.z * 0.9) / 0.78)
}

/**
 * How far the picture is shifted sideways from the middle of the canvas, in CSS pixels (positive: right).
 * A panel on the right always pushes the brain left: it is centred in what remains. The legend on the left
 * is a small card in the corner, so it only pushes the brain right when the two would touch; on a wide
 * canvas the brain stays centred instead of leaving the left half empty.
 */
export function centreShift(w: number, h: number, left: number, right: number, ext: { x: number; y: number; z: number }): number {
  const middle = (w - right) / 2 // centred in the canvas the right panel leaves
  if (left <= 0) return middle - w / 2
  const between = (w + left - right) / 2 // centred between both panels
  const half = (Math.max(ext.x, ext.z) * h) / (2 * wholeBrainReach(ext, w, h, left + right)) // half the brain's width in pixels
  const clear = left + 16 + half // the centre at which the brain just clears the legend
  return Math.max(middle, Math.min(clear, between)) - w / 2
}
