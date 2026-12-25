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

function tick(): void {
  const now = performance.now()
  for (const [loop, since] of held) {
    // Its element went away or stopped being busy: the browser already dropped the animation.
    if (loop.playState === 'idle' || loop.playState === 'finished') held.delete(loop)
    else loop.currentTime = now - since
  }
  if (!held.size) stop()
}

function stop(): void {
  window.clearInterval(timer)
  timer = undefined
}

function run(): void {
  if (timer === undefined && held.size && !document.hidden) timer = window.setInterval(tick, BEAT_MS)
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

/** Called once, when the window starts. */
export function keepBeat(): void {
  document.addEventListener('animationstart', () => {
    if (looking) return
    looking = true
    queueMicrotask(look)
  })
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : run()))
}
