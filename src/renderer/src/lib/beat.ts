// One slow, shared beat for everything that moves for as long as work goes on: the ring round
// an orb, the caret behind text being written, the shimmer on "working". Left to the browser,
// a single endless animation makes the window and the graphics process draw a new picture on
// every refresh of the screen (146 times a second on a fast one), for hours, to turn a ring
// nobody could tell apart at twelve. So an endless loop is held still and moved on by hand,
// all of them in the same instant, and between two beats nothing is drawn at all.
//
// Nothing has to opt in: a loop is found when it starts, through its `animationstart`.
// Animations that end by themselves are left to the browser, at full smoothness.

export const BEAT_MS = 1000 / 12

const held = new Map<Animation, number>()
let timer: number | undefined
let looking = false
let last = 0

function tick(): void {
  const now = performance.now()
  last = now
  for (const [loop, since] of held) {
    // Its element went away or stopped being busy: the browser already dropped the animation.
    if (loop.playState === 'idle' || loop.playState === 'finished') held.delete(loop)
    else loop.currentTime = now - since
  }
}

function stop(): void {
  window.clearTimeout(timer)
  timer = undefined
}

function run(wait = BEAT_MS): void {
  if (timer !== undefined || !held.size || document.hidden) return
  timer = window.setTimeout(() => {
    timer = undefined
    tick()
    run()
  }, wait)
}

function look(): void {
  looking = false
  for (const loop of document.getAnimations()) {
    if (held.has(loop) || loop.playState !== 'running') continue
    if (loop.effect?.getTiming().iterations !== Infinity) continue
    held.set(loop, performance.now() - Number(loop.currentTime ?? 0))
    loop.pause()
  }
  run()
}

/**
 * The window is about to draw anyway (more words arrived): the beat falls in with it, so that text and movement
 * share one picture instead of taking turns.
 */
export function beatNow(): void {
  if (timer === undefined || performance.now() - last < BEAT_MS * 0.6) return
  stop()
  tick()
  // Words come about as often as the beat: a little patience, and the next beat rides along with them too.
  run(BEAT_MS * 1.6)
}

/** Called once, when the window starts. */
export function keepBeat(): void {
  document.addEventListener('animationstart', () => {
    if (looking) return
    looking = true
    queueMicrotask(look)
  })
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : run()))
}
