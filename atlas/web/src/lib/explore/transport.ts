// The Explorer's transport, the part without a page: playback's clock and speeds, the scrubber's linear or log time,
// stepping between the measured times, and the engine's status in words. Times are in the run's unit, from t0 to t1.
import { ENGINE_LABEL } from '../engine/engine'

export const SPEEDS = [0.5, 1, 2, 4] as const
/** at 1× a play crosses the scrubber, the run's whole time course, in this long */
export const COURSE_MS = 8000
/** a play draws at most this many frames a second */
export const MAX_FPS = 30
const FRAME_MS = 1000 / MAX_FPS
/** how early a display's frame may come and still be drawn (a 60 Hz display's frames jitter about the due time) */
const SLACK_MS = 4
/** the most one frame moves on: after a stall (a hidden tab) the play goes on from where it was */
const STALL_MS = 250

/** A play's clock from `start`: at each display frame (its time `now`, ms), the ms since the last frame drawn, or null
 *  when this one is too soon to draw. */
export function frameClock(start: number): (now: number) => number | null {
  let last = start, due = start + FRAME_MS
  return (now) => {
    if (now < due - SLACK_MS) return null
    due = Math.max(due + FRAME_MS, now + FRAME_MS / 2)
    const elapsed = Math.min(now - last, STALL_MS)
    last = now
    return elapsed
  }
}

/** A play's place on the scrubber (0 to 1) after `elapsedMs` at `speed`: past the end it goes round with `loop`, and
 *  stops at 1 without. */
export function advance(p: number, elapsedMs: number, speed: number, loop: boolean): { p: number; done: boolean } {
  const next = p + (elapsedMs * speed) / COURSE_MS
  if (next < 1) return { p: next, done: false }
  return loop ? { p: next % 1, done: false } : { p: 1, done: true }
}

export interface TimeMap {
  /** a time's place on the scrubber, 0 to 1 */
  pos: (t: number) => number
  /** the time at a place; the ends are t0 and t1 exactly */
  time: (p: number) => number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/** Linear time (`unit` null), or log time: t goes to log(1 + (t − t0) / unit). */
export function timeMap(t0: number, t1: number, unit: number | null): TimeMap {
  const f = (t: number) => (unit === null ? t - t0 : Math.log1p((t - t0) / unit))
  const g = (v: number) => (unit === null ? t0 + v : t0 + unit * Math.expm1(v))
  const span = f(t1)
  return {
    pos: (t) => (span > 0 ? f(clamp(t, t0, t1)) / span : 0),
    time: (p) => (p <= 0 ? t0 : p >= 1 ? t1 : g(p * span)),
  }
}

/** Log time's unit t₁: the first positive measured time, else the first positive simulated time; null without one. */
export function firstPositive(measured: ArrayLike<number>, simulated: ArrayLike<number> | null): number | null {
  for (const times of [measured, simulated ?? []]) {
    let first = Infinity
    for (let i = 0; i < times.length; i++) if (times[i] > 0 && times[i] < first) first = times[i]
    if (first < Infinity) return first
  }
  return null
}

/** The next (`dir` 1) or previous (−1) of the measured times (ascending) from t; null where there is none. A time
 *  within a millionth of one is at it (the link keeps six digits). */
export function measuredStep(times: readonly number[], t: number, dir: 1 | -1): number | null {
  const eps = 1e-6 * Math.max(1, Math.abs(t))
  return (dir > 0 ? times.find((m) => m > t + eps) : times.findLast((m) => m < t - eps)) ?? null
}

/** The engine's state in words; `ms`: how long the last simulation took (null: none was timed). */
export function engineStatus(phase: 'opening' | 'runs' | 'unavailable', ms: number | null): string {
  if (phase === 'opening') return 'opening the model…'
  if (phase === 'unavailable') return 'stored trajectories'
  if (ms === null) return ENGINE_LABEL
  return `${ENGINE_LABEL} · ${ms < 1 ? '<1' : Math.round(ms)} ms`
}
